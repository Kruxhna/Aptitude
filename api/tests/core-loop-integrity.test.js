const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { getSeenQuestionIds } = require('../src/services/seenQuestions');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(60_000);

describe('Core Loop Integrity Contracts (M1)', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const { port } = httpServer.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
    jest.restoreAllMocks();
    await redisClient.flushdb();
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('GET /api/sprint rejects unknown nodeId with 400 and locked nodeId with 403', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_core_guards',
      displayName: 'Guard Tester',
      pathProgress: [],
    });

    const unknownRes = await axios
      .get(`${baseUrl}/api/sprint`, { params: { type: 'quick', nodeId: 'does-not-exist' } })
      .catch((err) => err.response);
    expect(unknownRes.status).toBe(400);
    expect(unknownRes.data.code).toBe('UNKNOWN_PATH_NODE');

    const lockedRes = await axios
      .get(`${baseUrl}/api/sprint`, { params: { type: 'quick', nodeId: 'node-2' } })
      .catch((err) => err.response);
    expect(lockedRes.status).toBe(403);
    expect(lockedRes.data.code).toBe('PATH_NODE_LOCKED');
  });

  test('end-to-end sprint preserves spatial fields, rejects foreign IDs, persists once, and updates analytics/leaderboard/path', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_core_e2e',
      displayName: 'Core Learner',
      currentLeague: 'Bronze',
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      pathProgress: [],
    });

    const qNum = await Question.create({
      text: 'Compute 12.34 accurate to 0.01',
      type: 'numerical',
      skill: 'quantitative',
      topic: 'Algebra & Ratios',
      difficulty: 1000,
      explanation: 'Answer is 12.34.',
      correctAnswer: 12.34,
      tolerance: 0.01,
      active: true,
    });
    const qSpatial = await Question.create({
      text: 'Select the rotated figure',
      type: 'spatial',
      skill: 'spatial',
      topic: 'Algebra & Ratios',
      difficulty: 1000,
      explanation: 'Option 2 matches 90 degree rotation.',
      imagePath: '/assets/spatial/core_q.png',
      imageOptions: [
        '/assets/spatial/core_opt0.png',
        '/assets/spatial/core_opt1.png',
        '/assets/spatial/core_opt2.png',
        '/assets/spatial/core_opt3.png',
      ],
      correctImageIndex: 2,
      active: true,
    });

    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [qNum._id.toString(), qSpatial._id.toString()],
    });
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 1018, logical: 1000, spatial: 1022 },
      xpEarned: 45,
    });

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
    });
    expect(startRes.status).toBe(200);
    const shapedSpatial = startRes.data.questions.find((q) => q.type === 'spatial');
    expect(shapedSpatial.imagePath).toBe('/assets/spatial/core_q.png');
    expect(shapedSpatial.imageOptions).toHaveLength(4);

    // Foreign question ID missing from Redis sprint session must fail with 400
    const foreignRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: qNum._id.toString(), answer: 12.35, timeMs: 3000 },
          { questionId: new mongoose.Types.ObjectId().toString(), answer: 2, timeMs: 3000 },
        ],
      })
      .catch((err) => err.response);
    expect(foreignRes.status).toBe(400);

    // Valid submit (with tolerance boundary 12.35 = 12.34 + 0.01)
    const submitRes = await axios.post(
      `${baseUrl}/api/sprint/submit`,
      {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: qNum._id.toString(), answer: 12.35, timeMs: 4000 },
          { questionId: qSpatial._id.toString(), answer: '2', timeMs: 5000 },
        ],
      },
      { headers: { 'Idempotency-Key': 'core-loop-001' } }
    );
    expect(submitRes.status).toBe(200);
    expect(submitRes.data.totalCorrect).toBe(2);
    expect(submitRes.data.accuracy).toBe(1);

    // Exactly one QuizSession, Redis sprint key cleared, seenQuestionIds recorded
    expect(await QuizSession.countDocuments({ userId: MOCK_USER_ID })).toBe(1);
    expect(await redisClient.get(`sprint:${startRes.data.sprintId}`)).toBeNull();
    const seen = await getSeenQuestionIds(MOCK_USER_ID);
    expect(seen).toEqual(expect.arrayContaining([qNum._id.toString(), qSpatial._id.toString()]));

    // Analytics, leaderboard, and path tree reflect persisted data
    const [progressRes, historyRes, leaderboardRes, treeRes] = await Promise.all([
      axios.get(`${baseUrl}/api/analytics/progress`),
      axios.get(`${baseUrl}/api/analytics/history`),
      axios.get(`${baseUrl}/api/leaderboard`),
      axios.get(`${baseUrl}/api/path/tree`),
    ]);

    expect(progressRes.data.skills.quantitative.elo).toBe(1018);
    expect(progressRes.data.skills.spatial.elo).toBe(1022);
    expect(historyRes.data.history.quantitative.length).toBeGreaterThanOrEqual(1);
    expect(historyRes.data.history.quantitative[0].avgSpeed).toBeGreaterThan(0);

    const meEntry = leaderboardRes.data.leaderboard.find((e) => e.isYou);
    expect(meEntry).toBeDefined();
    expect(meEntry.weeklyXP).toBe(submitRes.data.xpEarned);
    expect(leaderboardRes.data.userRank).toBe(1);

    const node1 = treeRes.data.nodes.find((n) => n.id === 'node-1');
    const node2 = treeRes.data.nodes.find((n) => n.id === 'node-2');
    expect(node1.state).toBe('PERFECT');
    expect(node2.state).toBe('CURRENT');
  });

  test('free sprint rejects missing or duplicate entries and keeps skipped distinct from timed-out', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_free_completeness',
      displayName: 'Free Learner',
      currentLeague: 'Bronze',
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      pathProgress: [],
    });

    const q1 = await Question.create({
      text: 'Free Q1',
      type: 'mcq',
      skill: 'quantitative',
      difficulty: 1000,
      options: ['1', '2', '3', '4'],
      correctOptionIndex: 0,
      explanation: '0 is correct.',
      active: true,
    });
    const q2 = await Question.create({
      text: 'Free Q2',
      type: 'mcq',
      skill: 'quantitative',
      difficulty: 1000,
      options: ['1', '2', '3', '4'],
      correctOptionIndex: 1,
      explanation: '1 is correct.',
      active: true,
    });

    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q1._id.toString(), q2._id.toString()],
    });
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 980, logical: 1000, spatial: 1000 },
      xpEarned: 0,
    });

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test' },
    });

    const missingRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId: startRes.data.sprintId,
        responses: [{ questionId: q1._id.toString(), answer: 0, timeMs: 2000 }],
      })
      .catch((err) => err.response);
    expect(missingRes.status).toBe(400);
    expect(missingRes.data.code).toBe('INCOMPLETE_SPRINT_SUBMISSION');

    const dupRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: q1._id.toString(), answer: 0, timeMs: 2000 },
          { questionId: q1._id.toString(), answer: 0, timeMs: 2000 },
        ],
      })
      .catch((err) => err.response);
    expect(dupRes.status).toBe(400);

    const validRes = await axios.post(
      `${baseUrl}/api/sprint/submit`,
      {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: q1._id.toString(), answer: 'SKIPPED', timeMs: 1500 },
          { questionId: q2._id.toString(), answer: null, timeMs: 30000 },
        ],
      },
      { headers: { 'Idempotency-Key': 'free-complete-001' } }
    );
    expect(validRes.status).toBe(200);
    expect(validRes.data.results[0].userAnswer).toBe('SKIPPED');
    expect(validRes.data.results[1].userAnswer).toBeNull();
  });
});
