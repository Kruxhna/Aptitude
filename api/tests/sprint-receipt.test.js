const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { startReplica } = require('./helpers/startReplica');

const app = require('../src/index');
const { User, Question, QuizSession, GemTransaction } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(90_000);

describe('Durable Sprint Receipts & Transactional Commits (T06)', () => {
  let replSet;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    replSet = await startReplica();
    await mongoose.connect(replSet.getUri());
    await QuizSession.syncIndexes();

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
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  async function seedUserAndQuestion() {
    const user = await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_receipt_user',
      displayName: 'Receipt Tester',
      xpTotal: 100,
      weeklyXP: 10,
      gems: 50,
      currentLeague: 'Bronze',
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      pathProgress: [],
    });
    const question = await Question.create({
      text: 'Pick 110',
      type: 'mcq',
      skill: 'quantitative',
      conceptId: 'algebra-ratios',
      topic: 'Algebra & Ratios',
      difficulty: 1000,
      options: ['2', '105', '110', '115'],
      correctOptionIndex: 2,
      explanation: '110 is correct.',
      itemId: 'receipt-q-1',
      revision: 1,
      active: true,
    });
    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [question._id.toString()],
    });
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 1018, logical: 1000, spatial: 1000 },
      xpEarned: 20,
    });
    return { user, question };
  }

  test('replay survives Redis expiry: concurrent submit, expired cache, replay returns identical receipt once; changed payload returns 409', async () => {
    const { question } = await seedUserAndQuestion();
    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
    });
    const sprintId = startRes.data.sprintId;
    const payload = {
      sprintId,
      responses: [{ questionId: question._id.toString(), answer: 2, timeMs: 4200 }],
    };

    const [resA, resB] = await Promise.all([
      axios.post(`${baseUrl}/api/sprint/submit`, payload),
      axios.post(`${baseUrl}/api/sprint/submit`, payload),
    ]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const original = resA.data;
    expect(resB.data).toEqual(original);
    expect(original.sprintId).toBe(sprintId);
    expect(original.completedAt).toBeTruthy();
    expect(original.rated).toBe(true);
    expect(original.results[0]).toMatchObject({
      questionId: question._id.toString(),
      prompt: 'Pick 110',
      options: ['2', '105', '110', '115'],
      correctAnswer: 2,
      explanation: '110 is correct.',
      itemId: 'receipt-q-1',
      revision: 1,
      activeMs: 4200,
    });

    // Simulate lost reply + Redis expiry
    await redisClient.flushdb();

    const replayRes = await axios.post(`${baseUrl}/api/sprint/submit`, payload);
    expect(replayRes.status).toBe(200);
    expect(replayRes.data).toEqual(original);

    const receipts = await QuizSession.find({ userId: MOCK_USER_ID }).lean();
    expect(receipts).toHaveLength(1);

    const userAfter = await User.findById(MOCK_USER_ID).lean();
    const qAfter = await Question.findById(question._id).lean();
    const gemTx = await GemTransaction.find({ userId: MOCK_USER_ID }).lean();
    expect(userAfter.xpTotal).toBe(100 + original.xpEarned);
    expect(userAfter.gems).toBe(50 + original.gemsEarned);
    expect(gemTx).toHaveLength(original.gemsEarned > 0 ? 1 : 0);
    expect(userAfter.pathProgress).toHaveLength(1);
    expect(qAfter.timesAnswered).toBe(1);

    // Changed answers with same sprintId must return 409 SUBMISSION_CONFLICT
    const conflictRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: [{ questionId: question._id.toString(), answer: 0, timeMs: 4200 }],
      })
      .catch((err) => err.response);
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.data.code).toBe('SUBMISSION_CONFLICT');

    // Missing session with no receipt must return 410 SPRINT_EXPIRED
    const expiredRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId: 'sprint_never_existed',
        responses: [{ questionId: question._id.toString(), answer: 2, timeMs: 4200 }],
      })
      .catch((err) => err.response);
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.data.code).toBe('SPRINT_EXPIRED');
  });

  test('injected failure after user save rolls back the entire transaction', async () => {
    const { question } = await seedUserAndQuestion();
    const beforeXp = 100;

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
    });

    jest.spyOn(QuizSession, 'create').mockRejectedValueOnce(new Error('Injected receipt write failure'));

    const failRes = await axios
      .post(`${baseUrl}/api/sprint/submit`, {
        sprintId: startRes.data.sprintId,
        responses: [{ questionId: question._id.toString(), answer: 2, timeMs: 4200 }],
      })
      .catch((err) => err.response);
    expect(failRes.status).toBe(500);

    const userAfter = await User.findById(MOCK_USER_ID).lean();
    const qAfter = await Question.findById(question._id).lean();
    expect(userAfter.xpTotal).toBe(beforeXp);
    expect(userAfter.gems).toBe(50);
    expect(userAfter.pathProgress).toHaveLength(0);
    expect(qAfter.timesAnswered || 0).toBe(0);
    expect(await GemTransaction.countDocuments({ userId: MOCK_USER_ID })).toBe(0);
    expect(await QuizSession.countDocuments({ userId: MOCK_USER_ID })).toBe(0);
  });

  test('sanitizeSprintTiming rounds scaled response times to integers for FastAPI Pydantic', () => {
    const { sanitizeSprintTiming } = require('../src/routes/sprint');
    const result = sanitizeSprintTiming(
      [
        { questionId: 'q1', timeMs: 3100 },
        { questionId: 'q2', timeMs: 2900 },
      ],
      10001,
      6000,
      true
    );
    for (const r of result.responses) {
      expect(Number.isInteger(r.timeMs)).toBe(true);
    }
  });
});
