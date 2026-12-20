const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, Question, GemTransaction } = require('../src/models');
const redisClient = require('../src/config/redis');
const { BADGES, awardAchievements } = require('../src/services/achievementEngine');
const { initWorkerHandlers } = require('../src/services/workerHandlers');
const { processJob, JOB_TYPES } = require('../src/config/queue');
const sprintRoutes = require('../src/routes/sprint');

jest.setTimeout(60_000);

describe('Economy, Hint Contract & Achievement Idempotency', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    initWorkerHandlers();

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.userId = req.headers['x-test-user-id'];
      next();
    });
    app.use(sprintRoutes);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message, code: err.code });
    });

    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
    await redisClient.flushdb();
    for (const key in mongoose.connection.collections) {
      await mongoose.connection.collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('awardAchievements unlocks each badge and credits gems exactly once under concurrent calls', async () => {
    const user = await User.create({
      authId: 'ach_concurrent',
      displayName: 'Ach Concurrent',
      gems: 100,
      achievements: [],
    });

    const staleCopyA = await User.findById(user._id);
    const staleCopyB = await User.findById(user._id);

    const [resA, resB] = await Promise.all([
      awardAchievements(staleCopyA, [BADGES.STREAK_7]),
      awardAchievements(staleCopyB, [BADGES.STREAK_7]),
    ]);

    expect(resA.length + resB.length).toBe(1);

    const refreshed = await User.findById(user._id);
    expect(refreshed.achievements.filter((a) => a.id === 'STREAK_7')).toHaveLength(1);
    expect(refreshed.gems).toBe(100 + BADGES.STREAK_7.gemReward);

    const txns = await GemTransaction.find({ userId: user._id, reason: 'ACHIEVEMENT' });
    expect(txns).toHaveLength(1);
    expect(txns[0].delta).toBe(BADGES.STREAK_7.gemReward);
  });

  test('ACHIEVEMENT_EVAL worker retry never duplicates badges or gem rewards', async () => {
    const user = await User.create({
      authId: 'ach_worker_retry',
      displayName: 'Worker Retry',
      gems: 50,
      streak: { current: 7, freezesAvailable: 1 },
      achievements: [],
    });

    const job = {
      id: 'job_ach_retry_1',
      name: JOB_TYPES.ACHIEVEMENT_EVAL,
      data: {
        type: JOB_TYPES.ACHIEVEMENT_EVAL,
        payload: {
          userId: user._id.toString(),
          sessionResult: { accuracy: 0.8, totalQuestions: 5, totalCorrect: 4, results: [] },
          context: { timestamp: '2026-08-27T12:00:00Z', sprintId: 'sprint_retry_1' },
        },
      },
    };

    await processJob(job);
    await processJob(job);

    const refreshed = await User.findById(user._id);
    expect(refreshed.achievements.filter((a) => a.id === 'STREAK_7')).toHaveLength(1);
    expect(refreshed.gems).toBe(50 + BADGES.STREAK_7.gemReward);
    expect(await GemTransaction.countDocuments({ userId: user._id, reason: 'ACHIEVEMENT' })).toBe(1);
  });

  async function seedHintSession(mode, hintPackQty) {
    const user = await User.create({
      authId: `hint_user_${mode}_${Math.random()}`,
      displayName: 'Hint Tester',
      gems: 100,
      inventory: hintPackQty > 0 ? [{ itemId: 'hint_pack_5', quantity: hintPackQty }] : [],
    });
    const question = await Question.create({
      text: 'Choose the antonym of Ephemeral',
      type: 'mcq',
      skill: 'verbal',
      difficulty: 1000,
      explanation: 'Ephemeral means short-lived.',
      options: ['Transient', 'Permanent', 'Fleeting', 'Momentary'],
      correctOptionIndex: 1,
      hintLevels: {
        level1: 'Look at the Greek root for day.',
        level2: 'Eliminate synonyms meaning brief.',
        level3: 'Only one option describes something lasting forever.',
      },
      active: true,
    });
    const sprintId = `sprint_hint_${Date.now()}_${Math.random()}`;
    await redisClient.set(
      `sprint:${sprintId}`,
      JSON.stringify({
        userId: user._id.toString(),
        questionIds: [question._id.toString()],
        sprintType: 'quick',
        mode,
        createdAt: Date.now(),
      }),
      'EX',
      1800
    );
    return { user, question, sprintId };
  }

  test('POST /api/sprint/hint consumes 1 hint pack atomically in Ranked mode and hides correctAnswer', async () => {
    const { user, question, sprintId } = await seedHintSession('test', 1);
    const headers = {
      'x-test-user-id': user._id.toString(),
      'Idempotency-Key': 'hint-req-1',
    };

    const res = await axios.post(
      `${baseUrl}/api/sprint/hint`,
      { sprintId, questionId: question._id.toString(), level: 3 },
      { headers }
    );

    expect(res.status).toBe(200);
    expect(res.data.charged).toBe(true);
    expect(res.data.hintsRemaining).toBe(0);
    expect(res.data.level).toBe(3);
    expect(res.data.hint).toBe('Only one option describes something lasting forever.');
    expect(res.data.eliminatedOptionIndexes).toHaveLength(2);
    expect(res.data.eliminatedOptionIndexes).not.toContain(1);
    expect(res.data.eliminatedOptions).not.toContain('Permanent');
    expect(res.data.correctAnswer).toBeUndefined();
    expect(res.data.correctOptionIndex).toBeUndefined();

    // Idempotent replay with same key returns cached response without error or double charge
    const replay = await axios.post(
      `${baseUrl}/api/sprint/hint`,
      { sprintId, questionId: question._id.toString(), level: 3 },
      { headers }
    );
    expect(replay.status).toBe(200);
    expect(replay.data.hint).toBe(res.data.hint);

    // Next distinct request with 0 hint packs fails cleanly without going negative
    await expect(
      axios.post(
        `${baseUrl}/api/sprint/hint`,
        { sprintId, questionId: question._id.toString(), level: 1 },
        {
          headers: {
            'x-test-user-id': user._id.toString(),
            'Idempotency-Key': 'hint-req-2',
          },
        }
      )
    ).rejects.toMatchObject({
      response: { status: 400, data: { code: 'NO_HINT_PACKS' } },
    });

    const refreshed = await User.findById(user._id);
    expect(refreshed.inventory.find((i) => i.itemId === 'hint_pack_5').quantity).toBe(0);
  });

  test('concurrent Ranked hint requests with 1 pack succeed exactly once', async () => {
    const { user, question, sprintId } = await seedHintSession('test', 1);
    const body = { sprintId, questionId: question._id.toString(), level: 1 };

    const results = await Promise.allSettled([
      axios.post(`${baseUrl}/api/sprint/hint`, body, {
        headers: { 'x-test-user-id': user._id.toString(), 'Idempotency-Key': 'race-1' },
      }),
      axios.post(`${baseUrl}/api/sprint/hint`, body, {
        headers: { 'x-test-user-id': user._id.toString(), 'Idempotency-Key': 'race-2' },
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const refreshed = await User.findById(user._id);
    expect(refreshed.inventory.find((i) => i.itemId === 'hint_pack_5').quantity).toBe(0);
  });

  test('POST /api/sprint/hint is free in Learn mode and never charges gems or hint packs', async () => {
    const { user, question, sprintId } = await seedHintSession('learn', 0);

    const res = await axios.post(
      `${baseUrl}/api/sprint/hint`,
      { sprintId, questionId: question._id.toString(), level: 2 },
      { headers: { 'x-test-user-id': user._id.toString() } }
    );

    expect(res.status).toBe(200);
    expect(res.data.charged).toBe(false);
    expect(res.data.hint).toBe('Eliminate synonyms meaning brief.');
    expect(res.data.correctAnswer).toBeUndefined();

    const refreshed = await User.findById(user._id);
    expect(refreshed.gems).toBe(100);
    expect(refreshed.inventory).toHaveLength(0);
  });

  test('POST /api/sprint/hint rejects questions not belonging to the sprint session', async () => {
    const { user, sprintId } = await seedHintSession('learn', 0);
    const otherQuestion = await Question.create({
      text: 'Other Q',
      type: 'numerical',
      skill: 'quantitative',
      difficulty: 1000,
      explanation: 'Other',
      correctAnswer: 4,
      active: true,
    });

    await expect(
      axios.post(
        `${baseUrl}/api/sprint/hint`,
        { sprintId, questionId: otherQuestion._id.toString(), level: 1 },
        { headers: { 'x-test-user-id': user._id.toString() } }
      )
    ).rejects.toMatchObject({ response: { status: 400 } });
  });
});
