const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(60_000);

describe('Verified Learn Feedback & Session Snapshots (T03)', () => {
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
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('unverified stays neutral: Learn check verifies against stored snapshot without mutating rewards, Ranked returns 403', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_learn_check',
      displayName: 'Learn Tester',
      xpTotal: 100,
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
    });

    const q = await Question.create({
      text: 'Choose 110',
      type: 'mcq',
      skill: 'quantitative',
      difficulty: 1000,
      options: ['2', '105', '110', '115'],
      correctOptionIndex: 2,
      explanation: 'Original explanation: 110 is right.',
      wrongAnswerExplanations: { '0': '2 is too small.' },
      parTimeSeconds: 45,
      active: true,
    });

    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q._id.toString()],
    });

    const rankedStart = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test' },
    });
    expect(rankedStart.data.timerEnabled).toBe(true);
    expect(Number.isNaN(Date.parse(rankedStart.data.expiresAt))).toBe(false);
    expect(rankedStart.data.questions[0].parTimeSeconds).toBe(45);

    const rankedCheck = await axios
      .post(`${baseUrl}/api/sprint/check`, {
        sprintId: rankedStart.data.sprintId,
        questionId: q._id.toString(),
        answer: 2,
      })
      .catch((err) => err.response);
    expect(rankedCheck.status).toBe(403);

    const learnStart = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'learn' },
    });
    expect(learnStart.data.timerEnabled).toBe(false);
    expect(Number.isNaN(Date.parse(learnStart.data.expiresAt))).toBe(false);
    expect(learnStart.data.questions[0].parTimeSeconds).toBe(45);
    expect(learnStart.data.questions[0].correctOptionIndex).toBeUndefined();
    expect(learnStart.data.questions[0].correctAnswer).toBeUndefined();

    // Mutate DB after sprint start: Learn check and final submit must still use the issued snapshot
    await Question.updateOne(
      { _id: q._id },
      { $set: { correctOptionIndex: 0, explanation: 'Modified explanation.' } }
    );

    const wrongCheck = await axios.post(`${baseUrl}/api/sprint/check`, {
      sprintId: learnStart.data.sprintId,
      questionId: q._id.toString(),
      answer: 0,
    });
    expect(wrongCheck.status).toBe(200);
    expect(wrongCheck.data).toMatchObject({
      correct: false,
      correctAnswer: 2,
      explanation: 'Original explanation: 110 is right.',
      wrongAnswerExplanation: '2 is too small.',
    });

    const userAfterCheck = await User.findById(MOCK_USER_ID).lean();
    const qAfterCheck = await Question.findById(q._id).lean();
    expect(userAfterCheck.xpTotal).toBe(100);
    expect(qAfterCheck.timesAnswered || 0).toBe(0);
    expect(await QuizSession.countDocuments({ userId: MOCK_USER_ID })).toBe(0);

    const rightCheck = await axios.post(`${baseUrl}/api/sprint/check`, {
      sprintId: learnStart.data.sprintId,
      questionId: q._id.toString(),
      answer: 2,
    });
    expect(rightCheck.data.correct).toBe(true);
    expect(rightCheck.data.correctAnswer).toBe(2);

    const submitRes = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: learnStart.data.sprintId,
      responses: [{ questionId: q._id.toString(), answer: 2, timeMs: 4000 }],
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.data.totalCorrect).toBe(1);
    expect(submitRes.data.results[0].explanation).toBe('Original explanation: 110 is right.');
  });

  test('check endpoint rejects foreign question IDs and unauthorized sprint owners', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_owner_check',
      displayName: 'Owner',
    });

    const q = await Question.create({
      text: 'Owner Q',
      type: 'mcq',
      skill: 'verbal',
      difficulty: 1000,
      options: ['a', 'b', 'c', 'd'],
      correctOptionIndex: 1,
      explanation: 'B is correct.',
      active: true,
    });

    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q._id.toString()],
    });

    const learnStart = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'learn' },
    });

    const foreignRes = await axios
      .post(`${baseUrl}/api/sprint/check`, {
        sprintId: learnStart.data.sprintId,
        questionId: new mongoose.Types.ObjectId().toString(),
        answer: 1,
      })
      .catch((err) => err.response);
    expect(foreignRes.status).toBe(400);

    await redisClient.set(
      'sprint:other_user_sprint',
      JSON.stringify({
        userId: new mongoose.Types.ObjectId().toString(),
        mode: 'learn',
        questionIds: [q._id.toString()],
        questionSnapshots: [],
      }),
      'EX',
      1800
    );
    const otherRes = await axios
      .post(`${baseUrl}/api/sprint/check`, {
        sprintId: 'other_user_sprint',
        questionId: q._id.toString(),
        answer: 1,
      })
      .catch((err) => err.response);
    expect(otherRes.status).toBe(403);
  });
});
