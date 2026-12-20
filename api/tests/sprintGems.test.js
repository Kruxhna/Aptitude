/**
 * Ranked Sprint Gem Reward Integration Tests
 * Verifies test-mode sprint submissions credit Gems with GemTransaction audit
 * logging while learn-mode submissions award none, and XP is never reduced.
 */

const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, Question, GemTransaction } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const sprintRoutes = require('../src/routes/sprint');

jest.setTimeout(60_000);

describe('Sprint Gem Rewards (Ranked test vs Learn)', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const testApp = express();
    testApp.use(express.json());
    testApp.use((req, res, next) => {
      req.userId = req.headers['x-test-user-id'] || MOCK_USER_ID;
      next();
    });
    testApp.use(sprintRoutes);
    testApp.use((err, req, res, next) => {
      res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
    });

    httpServer = http.createServer(testApp);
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
    for (const key in collections) {
      await collections[key].deleteMany();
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

  async function seedQuestions() {
    return Question.insertMany([
      {
        text: 'What is 12 * 3?',
        type: 'numerical',
        skill: 'quantitative',
        difficulty: 1000,
        explanation: '12 * 3 = 36',
        correctAnswer: 36,
        active: true,
      },
      {
        text: 'Choose the antonym of Concise',
        type: 'mcq',
        skill: 'verbal',
        difficulty: 1000,
        explanation: 'Verbose means wordy.',
        options: ['Brief', 'Verbose', 'Short', 'Terse'],
        correctOptionIndex: 1,
        active: true,
      },
    ]);
  }

  test('ranked test mode awards Gems based on streak, logs GemTransaction, and preserves XP', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const user = await User.create({
      authId: 'auth_ranked_gems',
      displayName: 'Ranked Gem Tester',
      gems: 10,
      xpTotal: 5,
      streak: { current: 2, freezesAvailable: 1, lastCompletedUTCDate: yesterday },
      currentLeague: 'Bronze',
    });

    const [q1, q2] = await seedQuestions();
    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q1._id.toString(), q2._id.toString()],
    });
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1015, quantitative: 1020, logical: 1000, spatial: 1000 },
      xpEarned: 40,
    });

    const headers = {
      'x-test-user-id': user._id.toString(),
      'Idempotency-Key': 'ranked-gems-001',
    };

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test' },
      headers,
    });

    const submitRes = await axios.post(
      `${baseUrl}/api/sprint/submit`,
      {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: q1._id.toString(), answer: 36, timeMs: 3500 },
          { questionId: q2._id.toString(), answer: 1, timeMs: 4500 },
        ],
      },
      { headers }
    );

    expect(submitRes.status).toBe(200);
    // Streak 2 -> 3, reward 5 * 3 = 15
    expect(submitRes.data.streak.current).toBe(3);
    expect(submitRes.data.gemsEarned).toBe(15);
    expect(submitRes.data.gems).toBe(25);
    expect(submitRes.data.totalGems).toBe(25);
    // Existing response keys remain intact and XP increases (never decreases)
    expect(submitRes.data.xpEarned).toBe(40);
    expect(submitRes.data.xpTotal).toBe(45);
    expect(submitRes.data.mode).toBe('test');

    const updated = await User.findById(user._id);
    expect(updated.gems).toBe(25);
    expect(updated.xpTotal).toBe(45);

    const txns = await GemTransaction.find({
      userId: user._id,
      reason: 'SPRINT_REWARD',
    });
    expect(txns).toHaveLength(1);
    expect(txns[0].delta).toBe(15);
    expect(txns[0].balanceAfter).toBe(25);
    expect(txns[0].refId).toBeTruthy();
  });

  test('learn mode awards 0 Gems, creates no GemTransaction, and preserves existing response keys', async () => {
    const user = await User.create({
      authId: 'auth_learn_gems',
      displayName: 'Learn Gem Tester',
      gems: 10,
      xpTotal: 0,
      streak: { current: 4, freezesAvailable: 1, lastCompletedUTCDate: null },
      currentLeague: 'Bronze',
    });

    const [q1, q2] = await seedQuestions();
    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q1._id.toString(), q2._id.toString()],
    });
    const updateRatingSpy = jest.spyOn(engineClient, 'updateRating');

    const headers = {
      'x-test-user-id': user._id.toString(),
      'Idempotency-Key': 'learn-gems-001',
    };

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'learn' },
      headers,
    });

    const submitRes = await axios.post(
      `${baseUrl}/api/sprint/submit`,
      {
        sprintId: startRes.data.sprintId,
        responses: [
          { questionId: q1._id.toString(), answer: 36, timeMs: 3500 },
          { questionId: q2._id.toString(), answer: 1, timeMs: 4500 },
        ],
      },
      { headers }
    );

    expect(submitRes.status).toBe(200);
    expect(updateRatingSpy).not.toHaveBeenCalled();
    expect(submitRes.data.mode).toBe('learn');
    expect(submitRes.data.gemsEarned).toBe(0);
    expect(submitRes.data.gems).toBe(10);
    expect(submitRes.data.totalGems).toBe(10);
    expect(submitRes.data.xpTotal).toBeGreaterThan(0);

    const updated = await User.findById(user._id);
    expect(updated.gems).toBe(10);
    expect(updated.xpTotal).toBe(submitRes.data.xpTotal);
    expect(await GemTransaction.countDocuments({ userId: user._id })).toBe(0);
  });

  test('learn mode returns pre-question strategyTip/hintLevels but withholds wrongAnswerExplanations until submit', async () => {
    const user = await User.create({
      authId: 'auth_scaffolding',
      displayName: 'Scaffold Tester',
      gems: 10,
    });
    const q = await Question.create({
      text: 'Antonym of Lucid',
      type: 'mcq',
      skill: 'verbal',
      difficulty: 1000,
      explanation: 'Obscure is the opposite of lucid.',
      options: ['Clear', 'Obscure', 'Bright', 'Plain'],
      correctOptionIndex: 1,
      strategyTip: 'Lucid means clear.',
      hintLevels: {
        level1: 'Think of brightness vs confusion.',
        level2: 'Eliminate synonyms of clear.',
        level3: 'Pick the word meaning hard to understand.',
      },
      wrongAnswerExplanations: {
        A: 'Clear is a synonym, not an antonym.',
        C: 'Bright is a synonym.',
        D: 'Plain is a synonym.',
      },
      active: true,
    });

    const headers = { 'x-test-user-id': user._id.toString() };
    const learnStart = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'learn' },
      headers,
    });
    const learnQ = learnStart.data.questions.find((item) => String(item._id) === q._id.toString());
    expect(learnQ.strategyTip).toBe('Lucid means clear.');
    expect(learnQ.hintLevels.level1).toBe('Think of brightness vs confusion.');
    expect(learnQ.wrongAnswerExplanations).toBeUndefined();
    expect(learnQ.correctAnswer).toBeUndefined();
    expect(learnQ.correctOptionIndex).toBeUndefined();

    const wrongSubmit = await axios.post(
      `${baseUrl}/api/sprint/submit`,
      {
        sprintId: learnStart.data.sprintId,
        responses: [{ questionId: q._id.toString(), answer: 0, timeMs: 3000 }],
      },
      { headers: { ...headers, 'Idempotency-Key': 'scaffold-submit-1' } }
    );
    expect(wrongSubmit.data.results[0].wrongAnswerExplanations.A).toContain('synonym');

    const testStart = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test' },
      headers,
    });
    const testQ = testStart.data.questions.find((item) => String(item._id) === q._id.toString());
    expect(testQ.strategyTip).toBeUndefined();
    expect(testQ.hintLevels).toBeUndefined();
    expect(testQ.wrongAnswerExplanations).toBeUndefined();
  });
});
