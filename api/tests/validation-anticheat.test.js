const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { z } = require('zod');

const { validateBody, formatZodErrors } = require('../src/middleware/validate');
const schemas = require('../src/validation/schemas');
const { User, Question, QuizSession, PlacementQuestion } = require('../src/models');
const redisClient = require('../src/config/redis');
const engineClient = require('../src/services/engineClient');
const app = require('../src/index');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(60_000);

describe('Zod validation and server anti-cheat', () => {
  let mongoServer;
  let server;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await redisClient.flushdb();
    for (const key in mongoose.connection.collections) {
      await mongoose.connection.collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  test('validateBody returns structured 400 errors and strips unknown fields', async () => {
    const testApp = express();
    testApp.use(express.json());
    testApp.post(
      '/validated',
      validateBody(z.object({ name: z.string().trim().min(2) })),
      (req, res) => res.json(req.body)
    );
    const testServer = http.createServer(testApp);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${testServer.address().port}/validated`;

    try {
      const valid = await axios.post(url, { name: '  Arjun  ', gems: 999999 });
      expect(valid.data).toEqual({ name: 'Arjun' });

      await expect(axios.post(url, { name: '' })).rejects.toMatchObject({
        response: {
          status: 400,
          data: {
            error: 'Validation failed',
            details: [expect.objectContaining({ path: 'name', code: expect.any(String) })],
          },
        },
      });
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  test('formatZodErrors identifies nested paths', () => {
    const result = z.object({ nested: z.object({ value: z.number() }) }).safeParse({ nested: {} });
    expect(result.success).toBe(false);
    expect(formatZodErrors(result.error)).toEqual([
      expect.objectContaining({ path: 'nested.value', code: 'invalid_type' }),
    ]);
  });

  test('mutating routes reject malformed sprint, shop, onboarding, profile, friend, mascot, and token bodies', async () => {
    const cases = [
      ['/api/sprint/submit', { sprintId: 'x', responses: [] }],
      ['/api/shop/buy-item', { itemId: 123 }],
      ['/api/shop/activate-boost', { itemId: '' }],
      ['/api/onboarding/goals', { dailyGoal: 99 }],
      ['/api/onboarding/placement/submit', { sessionId: 'x', answers: [{ questionId: '' }] }],
      ['/api/users/preferences', { soundVolume: 101 }],
      ['/api/users/profile', { gems: 999999 }],
      ['/api/friends/add', { identifier: '' }],
      ['/api/friends/accept', {}],
      ['/api/friends/accept', { friendRequestId: 'abc' }],
      ['/api/mascot/costumes/equip', { costumeId: '' }],
      ['/api/notifications/register-token', { pushToken: 123 }],
    ];

    for (const [path, body] of cases) {
      const request = path === '/api/users/profile'
        ? axios.patch(`${baseUrl}${path}`, body)
        : axios.post(`${baseUrl}${path}`, body);
      await expect(request).rejects.toMatchObject({
        response: { status: 400, data: { error: 'Validation failed' } },
      });
    }
  });

  test('GET /api/users/me exposes complete player and economy state', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'validation_me_user',
      displayName: 'Profile User',
      gems: 321,
      inventory: [{ itemId: 'double_xp_15m', quantity: 2 }],
      activeBoosts: [
        { boostType: 'DOUBLE_XP', expiresAt: new Date(Date.now() + 60_000), multiplier: 2 },
        { boostType: 'DOUBLE_XP', expiresAt: new Date(Date.now() - 60_000), multiplier: 2 },
      ],
      achievements: [{ id: 'SPEED_DEMON', title: 'Speed Demon' }],
      timezone: 'Asia/Kolkata',
      dailyGoal: 30,
      dailyXPTarget: 75,
      battleStats: { wins: 4, losses: 2, totalBattles: 6 },
      socialOptOut: { friendLeaderboard: true },
    });

    const response = await axios.get(`${baseUrl}/api/users/me`);
    expect(response.data).toEqual(
      expect.objectContaining({
        gems: 321,
        inventory: [expect.objectContaining({ itemId: 'double_xp_15m', quantity: 2 })],
        achievements: [expect.objectContaining({ id: 'SPEED_DEMON' })],
        timezone: 'Asia/Kolkata',
        dailyGoal: 30,
        dailyXPTarget: 75,
        battleStats: expect.objectContaining({ wins: 4 }),
        socialOptOut: expect.objectContaining({ friendLeaderboard: true }),
      })
    );
    expect(response.data.activeBoosts).toHaveLength(1);
  });

  test('PATCH /api/users/profile updates allowed fields and rejects mass assignment', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'validation_profile_user',
      displayName: 'Before',
      gems: 100,
      xpTotal: 50,
    });

    const updated = await axios.patch(`${baseUrl}/api/users/profile`, {
      displayName: '  Arjun  ',
      timezone: 'Asia/Kolkata',
      dailyGoal: 30,
      socialOptOut: { friendLeaderboard: true },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.displayName).toBe('Arjun');
    expect(updated.data.dailyXPTarget).toBe(75);

    await expect(
      axios.patch(`${baseUrl}/api/users/profile`, { gems: 999999, xpTotal: 999999 })
    ).rejects.toMatchObject({ response: { status: 400, data: { error: 'Validation failed' } } });
    await expect(
      axios.patch(`${baseUrl}/api/users/profile`, { timezone: 'Mars/Olympus' })
    ).rejects.toMatchObject({ response: { status: 400, data: { error: 'Validation failed' } } });
    await expect(
      axios.patch(`${baseUrl}/api/users/profile`, {})
    ).rejects.toMatchObject({ response: { status: 400, data: { error: 'Validation failed' } } });

    const persisted = await User.findById(MOCK_USER_ID).lean();
    expect(persisted.gems).toBe(100);
    expect(persisted.xpTotal).toBe(50);
  });

  async function createSprintFixture({ questionCount = 5, createdAt, mode = 'test', nodeId = null }) {
    const user = await User.create({
      _id: MOCK_USER_ID,
      authId: `anticheat_${Date.now()}_${Math.random()}`,
      displayName: 'Anti Cheat User',
    });
    const questions = await Question.insertMany(
      Array.from({ length: questionCount }, (_, i) => ({
        text: `Question ${i}`,
        type: 'numerical',
        skill: 'quantitative',
        topic: 'Algebra & Ratios',
        difficulty: 1000,
        explanation: 'Explanation',
        correctAnswer: i + 1,
        active: true,
      }))
    );
    const sprintId = `sprint_anticheat_${Date.now()}`;
    await redisClient.set(
      `sprint:${sprintId}`,
      JSON.stringify({
        userId: user._id.toString(),
        questionIds: questions.map((q) => q._id.toString()),
        sprintType: 'standard',
        mode,
        nodeId,
        createdAt,
      }),
      'EX',
      1800
    );
    return { questions, sprintId };
  }

  test('sub-500ms spoofing is clamped and cannot earn speed bonus or SPEED_DEMON', async () => {
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      xpEarned: 75,
    });
    const { questions, sprintId } = await createSprintFixture({
      createdAt: Date.now() - 20_000,
    });
    try {
      const response = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId,
          responses: questions.map((q, i) => ({ questionId: q._id.toString(), answer: i + 1, timeMs: 50 })),
        },
        { headers: { 'Idempotency-Key': `anticheat-${Date.now()}` } }
      );

      expect(response.status).toBe(200);
      expect(response.data.timingFlagged).toBe(true);
      expect(response.data.speedBonusXp || 0).toBe(0);
      const session = await QuizSession.findOne({ userId: MOCK_USER_ID }).lean();
      expect(session.responses.every((r) => r.timeMs >= 500)).toBe(true);
      expect(session.totalTimeMs).toBeGreaterThanOrEqual(20_000);
      expect((await User.findById(MOCK_USER_ID).lean()).achievements || []).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'SPEED_DEMON' })])
      );
    } catch (error) {
      expect(error.response.status).toBe(400);
      expect(error.response.data).toEqual(
        expect.objectContaining({ error: 'Invalid sprint timing detected' })
      );
    }
  });

  test('foreign and duplicate question IDs are rejected before scoring', async () => {
    const { questions, sprintId } = await createSprintFixture({ createdAt: Date.now() - 10_000 });
    await expect(
      axios.post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: [
          { questionId: questions[0]._id.toString(), answer: 1, timeMs: 1000 },
          { questionId: new mongoose.Types.ObjectId().toString(), answer: 1, timeMs: 1000 },
        ],
      })
    ).rejects.toMatchObject({ response: { status: 400 } });
  });

  test('placement submission rejects foreign answers without deleting the owned session', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'placement_validation_user',
      displayName: 'Placement User',
    });
    const placementQuestion = await PlacementQuestion.create({
      prompt: 'Placement prompt',
      skill: 'quantitative',
      options: ['A', 'B'],
      correctIndex: 0,
      difficulty: 5,
      isPlacement: true,
    });
    const sessionId = 'placement_validation_session';
    await redisClient.set(
      `placement:${sessionId}`,
      JSON.stringify({
        userId: MOCK_USER_ID,
        questionIds: [placementQuestion._id.toString()],
        createdAt: Date.now(),
      }),
      'EX',
      1800
    );

    const response = await axios.post(`${baseUrl}/api/onboarding/placement/submit`, {
      sessionId,
      answers: [{ questionId: new mongoose.Types.ObjectId().toString(), selectedIndex: 0 }],
    }).catch((error) => error.response);

    expect(response.status).toBe(400);
    expect(await redisClient.get(`placement:${sessionId}`)).not.toBeNull();
    expect((await User.findById(MOCK_USER_ID).lean()).placementCompleted).toBe(false);
  });

  test('failed QuizSession persistence leaves the sprint session available for retry', async () => {
    const { questions, sprintId } = await createSprintFixture({ createdAt: Date.now() - 1000 });
    jest.spyOn(QuizSession, 'create').mockRejectedValueOnce(new Error('temporary persistence failure'));

    const response = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId,
      responses: questions.map((q, i) => ({ questionId: q._id.toString(), answer: i + 1, timeMs: 1000 })),
    }).catch((error) => error.response);

    expect(response.status).toBe(500);
    expect(await redisClient.get(`sprint:${sprintId}`)).not.toBeNull();
  });

  test('missing Mongo question documents reject the sprint before awarding state', async () => {
    const { questions, sprintId } = await createSprintFixture({ createdAt: Date.now() - 1000 });
    await Question.deleteOne({ _id: questions[0]._id });

    const response = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId,
      responses: [{ questionId: questions[0]._id.toString(), answer: 1, timeMs: 1000 }],
    }).catch((error) => error.response);

    expect(response.status).toBe(400);
    expect((await User.findById(MOCK_USER_ID).lean()).xpTotal).toBe(0);
  });

  test('duplicate question IDs are rejected even when every ID belongs to the session', async () => {
    const { questions, sprintId } = await createSprintFixture({ createdAt: Date.now() - 10_000 });
    await expect(
      axios.post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: [
          { questionId: questions[0]._id.toString(), answer: 1, timeMs: 1000 },
          { questionId: questions[0]._id.toString(), answer: 1, timeMs: 1000 },
        ],
      })
    ).rejects.toMatchObject({ response: { status: 400 } });
  });

  test('wall-clock discrepancy returns the anti-cheat error code', async () => {
    const { questions, sprintId } = await createSprintFixture({
      createdAt: Date.now() - 60_000,
    });
    try {
      await axios.post(`${baseUrl}/api/sprint/submit`, {
        sprintId,
        responses: questions.map((q, i) => ({ questionId: q._id.toString(), answer: i + 1, timeMs: 600 })),
      });
      throw new Error('Expected anti-cheat rejection');
    } catch (error) {
      expect(error.response.status).toBe(400);
      expect(error.response.data).toEqual({
        error: 'Invalid sprint timing detected',
        code: 'ANTICHEAT_TIMING',
      });
    }
  });

  test('legitimate fast sprint succeeds with reconciled timing and eligible speed bonus', async () => {
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      xpEarned: 75,
    });
    const { questions, sprintId } = await createSprintFixture({
      createdAt: Date.now() - 12_000,
    });
    const response = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId,
      responses: questions.map((q, i) => ({
        questionId: q._id.toString(),
        answer: i + 1,
        timeMs: [2200, 2300, 2400, 2400, 2500][i],
      })),
    });

    expect(response.status).toBe(200);
    expect(response.data.timingFlagged).toBe(false);
    expect(response.data.speedBonusXp).toBeGreaterThan(0);
    const session = await QuizSession.findOne({ userId: MOCK_USER_ID }).lean();
    expect(session.totalTimeMs).toBeGreaterThanOrEqual(11_800);
    expect(session.totalTimeMs).toBeGreaterThanOrEqual(12_000 - 2_000);
  });
});
