const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const redisClient = require('../src/config/redis');
const engineClient = require('../src/services/engineClient');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const {
  SEEN_WINDOW,
  recordSeenQuestions,
  getSeenQuestionIds,
} = require('../src/services/seenQuestions');

jest.setTimeout(60_000);

describe('Per-User seenQuestionIds Tracker & Anti-Repeat Sprint Selection', () => {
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

  describe('seenQuestions service (Redis ZSET + QuizSession hydration)', () => {
    test('trims strictly to the latest SEEN_WINDOW (100) IDs and preserves newest-first ordering', async () => {
      expect(SEEN_WINDOW).toBe(100);
      const userId = MOCK_USER_ID;
      const ids = Array.from({ length: 125 }, (_, i) =>
        new mongoose.Types.ObjectId().toString()
      );

      await recordSeenQuestions(userId, ids);
      const storedCount = await redisClient.zcard(`seen_questions:${userId}`);
      expect(storedCount).toBe(100);

      const recent = await getSeenQuestionIds(userId);
      expect(recent).toHaveLength(100);
      // Last recorded ID is newest (index 0); oldest 25 (0..24) were trimmed out
      expect(recent[0]).toBe(ids[124]);
      expect(recent[99]).toBe(ids[25]);
      expect(recent).not.toContain(ids[0]);
      expect(recent).not.toContain(ids[24]);
    });

    test('hydrates seenQuestionIds newest-first from QuizSession on cold Redis cache and warms Redis', async () => {
      const userObjectId = new mongoose.Types.ObjectId(MOCK_USER_ID);
      const qOld1 = new mongoose.Types.ObjectId();
      const qOld2 = new mongoose.Types.ObjectId();
      const qNew1 = new mongoose.Types.ObjectId();
      const qNew2 = new mongoose.Types.ObjectId();

      await QuizSession.create([
        {
          userId: userObjectId,
          sprintType: 'quick',
          completedAt: new Date(Date.now() - 60_000),
          responses: [
            { questionId: qOld1, answer: 0, correct: true, timeMs: 5000 },
            { questionId: qOld2, answer: 1, correct: false, timeMs: 6000 },
          ],
        },
        {
          userId: userObjectId,
          sprintType: 'quick',
          completedAt: new Date(),
          responses: [
            { questionId: qNew1, answer: 0, correct: true, timeMs: 4000 },
            { questionId: qNew2, answer: 2, correct: true, timeMs: 3000 },
          ],
        },
      ]);

      expect(await redisClient.zcard(`seen_questions:${MOCK_USER_ID}`)).toBe(0);

      const hydrated = await getSeenQuestionIds(MOCK_USER_ID);
      expect(hydrated).toEqual([
        qNew2.toString(),
        qNew1.toString(),
        qOld2.toString(),
        qOld1.toString(),
      ]);

      // Redis ZSET is warmed after hydration
      expect(await redisClient.zcard(`seen_questions:${MOCK_USER_ID}`)).toBe(4);
      const cached = await redisClient.zrevrange(`seen_questions:${MOCK_USER_ID}`, 0, 10);
      expect(cached[0]).toBe(qNew2.toString());
    });

    test('falls back cleanly to QuizSession when Redis raises an error without writing back to Redis', async () => {
      const userObjectId = new mongoose.Types.ObjectId(MOCK_USER_ID);
      const q1 = new mongoose.Types.ObjectId();
      await QuizSession.create({
        userId: userObjectId,
        sprintType: 'quick',
        completedAt: new Date(),
        responses: [{ questionId: q1, answer: 0, correct: true, timeMs: 4000 }],
      });

      const failingPipeline = { exec: jest.fn(), zadd: jest.fn(), zremrangebyrank: jest.fn(), expire: jest.fn() };
      const failingRedis = {
        zrevrange: jest.fn().mockRejectedValue(new Error('Redis down')),
        pipeline: jest.fn(() => failingPipeline),
      };
      const seen = await getSeenQuestionIds(MOCK_USER_ID, { redis: failingRedis });
      expect(seen).toEqual([q1.toString()]);
      expect(failingRedis.pipeline).not.toHaveBeenCalled();
      expect(await redisClient.zcard(`seen_questions:${MOCK_USER_ID}`)).toBe(0);
    });

    test('hydrates into injected custom redis client on cold cache without leaking to global redis', async () => {
      const userObjectId = new mongoose.Types.ObjectId(MOCK_USER_ID);
      const q1 = new mongoose.Types.ObjectId();
      await QuizSession.create({
        userId: userObjectId,
        sprintType: 'quick',
        completedAt: new Date(),
        responses: [{ questionId: q1, answer: 0, correct: true, timeMs: 4000 }],
      });

      const pipeCalls = [];
      const customRedis = {
        zrevrange: jest.fn().mockResolvedValue([]),
        pipeline: () => ({
          zadd(...a) { pipeCalls.push(['zadd', ...a]); return this; },
          zremrangebyrank(...a) { pipeCalls.push(['zremrangebyrank', ...a]); return this; },
          expire(...a) { pipeCalls.push(['expire', ...a]); return this; },
          async exec() { return []; },
        }),
      };

      const seen = await getSeenQuestionIds(MOCK_USER_ID, { redis: customRedis });
      expect(seen).toEqual([q1.toString()]);
      expect(pipeCalls.some((c) => c[0] === 'zadd')).toBe(true);
      expect(await redisClient.zcard(`seen_questions:${MOCK_USER_ID}`)).toBe(0);
    });

    test('MockRedis.zremrangebyrank returns 0 safely on NaN arguments without deleting entries', async () => {
      await redisClient.zadd('z_nan_test', 10, 'a', 20, 'b');
      expect(await redisClient.zremrangebyrank('z_nan_test', 'bad', 0)).toBe(0);
      expect(await redisClient.zcard('z_nan_test')).toBe(2);
    });
  });

  describe('Sprint end-to-end exclusion & graceful exhaustion', () => {
    async function seedNode1Questions(count) {
      const docs = [];
      for (let i = 0; i < count; i++) {
        docs.push({
          text: `Algebra Ratios Bank Question ${i + 1}: solve 2x = ${2 * (i + 2)}.`,
          type: 'mcq',
          skill: 'quantitative',
          conceptId: 'algebra-ratios',
          topic: 'Algebra & Ratios',
          difficulty: 950 + (i % 5) * 40,
          explanation: `Dividing both sides by 2 gives x = ${i + 2}.`,
          options: ['1', `${i + 2}`, '99', '100'],
          correctOptionIndex: 1,
          active: true,
        });
      }
      return Question.insertMany(docs);
    }

    test('Sprint 2 after Sprint 1 submission excludes Sprint 1 IDs and passes seenQuestionIds to engineClient', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_no_repeat',
        displayName: 'No Repeat Learner',
      });
      await seedNode1Questions(25);

      const calcSpy = jest
        .spyOn(engineClient, 'calculateNext')
        .mockResolvedValue({ questionIds: [], fallback: true });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1000, quantitative: 1020, logical: 1000, spatial: 1000 },
        xpEarned: 50,
      });

      // Sprint 1
      const sprint1Res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
      });
      expect(sprint1Res.status).toBe(200);
      expect(sprint1Res.data.questions).toHaveLength(5);

      const sprint1Ids = sprint1Res.data.questions.map((q) => String(q._id));

      // Submit Sprint 1
      const submitRes = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: sprint1Res.data.sprintId,
          responses: sprint1Ids.map((questionId) => ({
            questionId,
            answer: 1,
            timeMs: 4000,
          })),
        },
        { headers: { 'x-idempotency-key': `idem_${Date.now()}` } }
      );
      expect(submitRes.status).toBe(200);

      // Verify Redis recorded Sprint 1 IDs
      const recorded = await getSeenQuestionIds(MOCK_USER_ID);
      expect(recorded).toHaveLength(5);
      expect(new Set(recorded)).toEqual(new Set(sprint1Ids));

      // Sprint 2 immediately after
      calcSpy.mockClear();
      const sprint2Res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
      });
      expect(sprint2Res.status).toBe(200);
      expect(sprint2Res.data.questions).toHaveLength(5);

      // engineClient.calculateNext received the Sprint 1 seenQuestionIds
      expect(calcSpy).toHaveBeenCalledTimes(1);
      const passedOptions = calcSpy.mock.calls[0][3];
      expect(new Set(passedOptions.seenQuestionIds)).toEqual(new Set(sprint1Ids));

      // Assert ZERO overlap between Sprint 1 and Sprint 2
      const sprint2Ids = sprint2Res.data.questions.map((q) => String(q._id));
      const overlap = sprint2Ids.filter((id) => sprint1Ids.includes(id));
      expect(overlap).toEqual([]);
    });

    test('gracefully recycles oldest-seen questions when all 6 questions in a narrow node are seen', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_exhausted_node',
        displayName: 'Exhausted Node User',
      });
      const seeded = await seedNode1Questions(6);
      // Oldest-seen first in recordSeenQuestions -> seeded[5] is newest, seeded[0] is oldest
      await recordSeenQuestions(
        MOCK_USER_ID,
        seeded.map((q) => q._id.toString())
      );

      jest
        .spyOn(engineClient, 'calculateNext')
        .mockResolvedValue({ questionIds: [], fallback: true });

      const res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
      });
      expect(res.status).toBe(200);
      expect(res.data.questions).toHaveLength(5);

      const returnedIds = res.data.questions.map((q) => String(q._id));
      // Most recently seen question (seeded[5]) is avoided when recycling oldest 5
      expect(returnedIds).not.toContain(seeded[5]._id.toString());
    });

    test('Tier 4 recycles exact-topic questions before pulling off-topic same-skill items', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_tier4_topic_priority',
        displayName: 'Tier4 Priority User',
      });
      // Seed 5 exact node-1 questions and 15 other quantitative questions
      const exactDocs = await seedNode1Questions(5);
      const otherDocs = [];
      for (let i = 0; i < 15; i++) {
        otherDocs.push({
          text: `Percentages Profit Question ${i + 1}: compute 10% of ${100 + i * 10}.`,
          type: 'mcq',
          skill: 'quantitative',
          conceptId: 'percentages-profit',
          topic: 'Percentages & Profit',
          difficulty: 1000,
          explanation: 'Ten percent is one tenth of the base value.',
          options: ['10', '20', '30', '40'],
          correctOptionIndex: 0,
          active: true,
        });
      }
      const insertedOther = await Question.insertMany(otherDocs);

      // Record all 5 other questions oldest first, then 15 mixed where ALL 5 exact items sit inside recent 15!
      // Specifically: record 10 other items, then 5 exact items, then 5 more other items (20 total seen, >15 protect window)
      const chronologicalSeen = [
        ...insertedOther.slice(0, 5).map((q) => q._id.toString()), // oldest 5 = off-topic!
        ...exactDocs.map((q) => q._id.toString()), // inside recent 15 = exact topic!
        ...insertedOther.slice(5, 15).map((q) => q._id.toString()), // newest 10 = off-topic!
      ];
      await recordSeenQuestions(MOCK_USER_ID, chronologicalSeen);

      jest
        .spyOn(engineClient, 'calculateNext')
        .mockResolvedValue({ questionIds: [], fallback: true });

      const res = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'learn', nodeId: 'node-1' },
      });
      expect(res.status).toBe(200);
      expect(res.data.questions).toHaveLength(5);
      // Must keep exact-topic algebra-ratios first rather than leaking oldest-seen percentages-profit
      expect(res.data.questions.every((q) => q.conceptId === 'algebra-ratios')).toBe(true);
    });
  });
});
