const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { normalizeElo } = require('../src/routes/analytics');
const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(60_000);

describe('Analytics Service', () => {
  describe('normalizeElo (D-43: Linear 800–1400 → 0–100)', () => {
    test('ELO 800 normalizes to 0', () => {
      expect(normalizeElo(800)).toBe(0);
    });

    test('ELO 1100 normalizes to 50', () => {
      expect(normalizeElo(1100)).toBe(50);
    });

    test('ELO 1400 normalizes to 100', () => {
      expect(normalizeElo(1400)).toBe(100);
    });

    test('ELO below 800 clamps to 0', () => {
      expect(normalizeElo(600)).toBe(0);
      expect(normalizeElo(0)).toBe(0);
    });

    test('ELO above 1400 clamps to 100', () => {
      expect(normalizeElo(1600)).toBe(100);
      expect(normalizeElo(2000)).toBe(100);
    });

    test('ELO 950 normalizes to 25', () => {
      expect(normalizeElo(950)).toBe(25);
    });

    test('ELO 1250 normalizes to 75', () => {
      expect(normalizeElo(1250)).toBe(75);
    });
  });

  describe('POST /api/sprint/submit → GET /api/analytics/history integration', () => {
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
      if (redisClient.store) redisClient.store.clear();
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

    async function seedUserAndQuestions() {
      const user = await User.create({
        _id: MOCK_USER_ID,
        authId: `auth_${Date.now()}`,
        displayName: 'Analytics Integration User',
        elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
        xpTotal: 0,
      });

      const [qQuant, qVerbal] = await Question.insertMany([
        {
          text: 'What is 7 + 8?',
          type: 'numerical',
          skill: 'quantitative',
          difficulty: 1000,
          explanation: '7 + 8 = 15',
          correctAnswer: 15,
          active: true,
        },
        {
          text: 'Pick the synonym of Lucid',
          type: 'mcq',
          skill: 'verbal',
          difficulty: 1000,
          explanation: 'Clear means lucid.',
          options: ['Opaque', 'Dark', 'Clear', 'Vague'],
          correctOptionIndex: 2,
          active: true,
        },
      ]);

      return { user, qQuant, qVerbal };
    }

    test('persists full QuizSession fields and returns non-zero avgSpeed and updated ratings in history', async () => {
      const { qQuant, qVerbal } = await seedUserAndQuestions();

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [qQuant._id.toString(), qVerbal._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: {
          verbal: 1024,
          quantitative: 1018,
          logical: 1000,
          spatial: 1000,
        },
        xpEarned: 35,
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test', nodeId: 'node-1' },
      });
      expect(startRes.status).toBe(200);
      const { sprintId } = startRes.data;

      const submitRes = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId,
          mode: 'test',
          nodeId: 'node-1',
          timeTotalMs: 10000,
          responses: [
            { questionId: qQuant._id.toString(), answer: 15, timeMs: 4000 },
            { questionId: qVerbal._id.toString(), answer: 2, timeMs: 6000 },
          ],
        },
        { headers: { 'Idempotency-Key': 'test-sprint-analytics-001' } }
      );

      expect(submitRes.status).toBe(200);
      expect(submitRes.data.accuracy).toBe(1);
      expect(submitRes.data.totalCorrect).toBe(2);
      expect(submitRes.data.totalQuestions).toBe(2);
      expect(submitRes.data.eloAfter.quantitative).toBe(1018);

      // Verify persisted QuizSession document in MongoDB directly
      const saved = await QuizSession.findOne({ userId: MOCK_USER_ID }).lean();
      expect(saved).toBeTruthy();
      expect(saved.sprintType).toBe('quick');
      expect(saved.mode).toBe('test');
      expect(saved.nodeId).toBe('node-1');
      expect(saved.totalTimeMs).toBe(10000);
      expect(saved.accuracy).toBe(1);
      expect(saved.xpEarned).toBeGreaterThan(0);
      expect(saved.completedAt).toBeInstanceOf(Date);
      expect(saved.responses).toHaveLength(2);
      expect(saved.responses[0]).toMatchObject({
        questionId: qQuant._id,
        answer: 15,
        correct: true,
        timeMs: 4000,
      });
      expect(saved.responses[1]).toMatchObject({
        questionId: qVerbal._id,
        answer: 2,
        correct: true,
        timeMs: 6000,
      });
      expect(saved.ratingsAfter).toEqual({
        verbal: 1024,
        quantitative: 1018,
        logical: 1000,
        spatial: 1000,
      });

      // Verify GET /api/analytics/history aggregates non-zero avgSpeed and updated ratings
      const historyRes = await axios.get(`${baseUrl}/api/analytics/history`);
      expect(historyRes.status).toBe(200);
      const { history } = historyRes.data;

      expect(history.quantitative).toHaveLength(1);
      expect(history.verbal).toHaveLength(1);
      expect(history.quantitative[0].avgSpeed).toBe(5000);
      expect(history.quantitative[0].rating).toBe(1018);
      expect(history.quantitative[0].accuracy).toBe(1);
      expect(history.verbal[0].avgSpeed).toBe(5000);
      expect(history.verbal[0].rating).toBe(1024);
    });

    test('computes totalTimeMs fallback when omitted and handles legacy partial QuizSession docs safely', async () => {
      const { qQuant, qVerbal } = await seedUserAndQuestions();

      // Pre-existing partial/legacy doc without responses, totalTimeMs, or ratingsAfter
      await QuizSession.create({
        userId: MOCK_USER_ID,
        sprintType: 'standard',
        accuracy: 0.5,
        xpEarned: 10,
        completedAt: new Date(),
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'learn' },
      });
      const { sprintId } = startRes.data;

      // Omit timeTotalMs to verify fallback sum across responses in learn mode
      const submitRes = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId,
          responses: [
            { questionId: qQuant._id.toString(), answer: 15, timeMs: 3000 },
            { questionId: qVerbal._id.toString(), answer: 2, timeMs: 5000 },
          ],
        },
        { headers: { 'Idempotency-Key': 'test-sprint-analytics-002' } }
      );
      expect(submitRes.status).toBe(200);

      const sessions = await QuizSession.find({ userId: MOCK_USER_ID }).sort({ createdAt: 1 }).lean();
      expect(sessions).toHaveLength(2);
      const learnSession = sessions[1];
      expect(learnSession.mode).toBe('learn');
      expect(learnSession.nodeId).toBeNull();
      expect(learnSession.totalTimeMs).toBe(8000);
      expect(learnSession.ratingsAfter).toEqual({
        verbal: 1000,
        quantitative: 1000,
        logical: 1000,
        spatial: 1000,
      });

      // Legacy partial doc (0 avgSpeed) + new learn session (4000 avgSpeed) -> avg 2000, no NaN
      const historyRes = await axios.get(`${baseUrl}/api/analytics/history`);
      expect(historyRes.status).toBe(200);
      const dayEntry = historyRes.data.history.quantitative[0];
      expect(dayEntry.avgSpeed).toBe(2000);
      expect(Number.isNaN(dayEntry.avgSpeed)).toBe(false);
      expect(dayEntry.rating).toBe(1000);
    });
  });
});
