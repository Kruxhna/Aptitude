const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { scoreAnswer } = require('../src/utils/scorer');
const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(60_000);

describe('Scorer Utility & Numerical Tolerance', () => {
  describe('Exact match & missing/zero tolerance defaults', () => {
    test('matches exact answer with tolerance 0, undefined, null, negative, or non-numeric', () => {
      for (const tolerance of [0, undefined, null, -0.5, NaN, '0.01']) {
        const q = { type: 'numerical', correctAnswer: 42, tolerance };
        expect(scoreAnswer(q, 42)).toEqual({ correct: true, correctAnswer: 42 });
        expect(scoreAnswer(q, '42')).toEqual({ correct: true, correctAnswer: 42 });
        expect(scoreAnswer(q, 42.001).correct).toBe(false);
      }
    });

    test('handles stringified correctAnswer seamlessly', () => {
      const q = { type: 'numerical', correctAnswer: '3.14', tolerance: 0.01 };
      expect(scoreAnswer(q, 3.145).correct).toBe(true);
      expect(scoreAnswer(q, '3.135').correct).toBe(true);
      expect(scoreAnswer(q, 3.16).correct).toBe(false);
    });
  });

  describe('Tolerance range & IEEE-754 boundary cases', () => {
    test('accepts positive and negative deltas strictly within tolerance', () => {
      const q = { type: 'numerical', correctAnswer: 3.14, tolerance: 0.01 };
      expect(scoreAnswer(q, 3.14).correct).toBe(true);
      expect(scoreAnswer(q, 3.145).correct).toBe(true);
      expect(scoreAnswer(q, 3.135).correct).toBe(true);
      expect(scoreAnswer(q, '3.149').correct).toBe(true);
      expect(scoreAnswer(q, ' 3.145 ').correct).toBe(true);
    });

    test('accepts IEEE-754 sensitive boundary values (1.02 ± 0.01) while rejecting just outside', () => {
      const q = { type: 'numerical', correctAnswer: 1.02, tolerance: 0.01 };
      expect(scoreAnswer(q, 1.03).correct).toBe(true);
      expect(scoreAnswer(q, 1.01).correct).toBe(true);
      expect(scoreAnswer(q, 1.031).correct).toBe(false);
      expect(scoreAnswer(q, 1.009).correct).toBe(false);
    });

    test('rejects answers outside tolerance', () => {
      const q = { type: 'numerical', correctAnswer: 3.14, tolerance: 0.01 };
      expect(scoreAnswer(q, 3.16).correct).toBe(false);
      expect(scoreAnswer(q, 3.12).correct).toBe(false);
      expect(scoreAnswer(q, 3.151).correct).toBe(false);
    });

    test('evaluates negative numbers with tolerance accurately', () => {
      const q = { type: 'numerical', correctAnswer: -2.5, tolerance: 0.05 };
      expect(scoreAnswer(q, -2.54).correct).toBe(true);
      expect(scoreAnswer(q, -2.45).correct).toBe(true);
      expect(scoreAnswer(q, -2.56).correct).toBe(false);
      expect(scoreAnswer(q, -2.44).correct).toBe(false);
    });
  });

  describe('Blank, boolean, non-numeric & non-finite guards', () => {
    test('rejects blank, whitespace, null, undefined, boolean, NaN, and Infinity inputs even when correctAnswer is 0 or 1', () => {
      const zeroQ = { type: 'numerical', correctAnswer: 0, tolerance: 0 };
      const oneQ = { type: 'numerical', correctAnswer: 1, tolerance: 0 };

      for (const bad of ['', ' ', '   \t ', null, undefined, 'abc', NaN, Infinity, -Infinity, false, true, []]) {
        expect(scoreAnswer(zeroQ, bad).correct).toBe(false);
        expect(scoreAnswer(oneQ, bad).correct).toBe(false);
      }

      expect(scoreAnswer(zeroQ, 0).correct).toBe(true);
      expect(scoreAnswer(zeroQ, '0').correct).toBe(true);
      expect(scoreAnswer(oneQ, 1).correct).toBe(true);
    });
  });

  describe('Non-numerical question types remain unchanged', () => {
    test('scores MCQ and spatial questions by index', () => {
      expect(scoreAnswer({ type: 'mcq', correctOptionIndex: 2 }, 2)).toEqual({
        correct: true,
        correctAnswer: 2,
      });
      expect(scoreAnswer({ type: 'mcq', correctOptionIndex: 2 }, '2').correct).toBe(true);
      expect(scoreAnswer({ type: 'mcq', correctOptionIndex: 2 }, 1).correct).toBe(false);

      expect(scoreAnswer({ type: 'spatial', correctImageIndex: 3 }, 3)).toEqual({
        correct: true,
        correctAnswer: 3,
      });
      expect(scoreAnswer({ type: 'spatial', correctImageIndex: 3 }, '3').correct).toBe(true);
      expect(scoreAnswer({ type: 'spatial', correctImageIndex: 3 }, 0).correct).toBe(false);
    });

    test('rejects malformed or fractional indices for MCQ and spatial questions', () => {
      for (const bad of ['2abc', '2.5', 2.5, ' 2x', '', '   ', null, undefined, -1, 4, NaN, Infinity, true]) {
        expect(scoreAnswer({ type: 'mcq', correctOptionIndex: 2 }, bad).correct).toBe(false);
        expect(scoreAnswer({ type: 'spatial', correctImageIndex: 2 }, bad).correct).toBe(false);
      }
      expect(scoreAnswer({ type: 'mcq', correctOptionIndex: 2 }, ' 2 ').correct).toBe(true);
      expect(scoreAnswer({ type: 'spatial', correctImageIndex: 2 }, ' 2 ').correct).toBe(true);
    });

    test('numeric-looking choice labels are scored strictly as zero-based indexes', () => {
      const q = {
        type: 'mcq',
        options: ['2', '105', '110', '115'],
        correctOptionIndex: 0,
      };
      expect(scoreAnswer(q, 0).correct).toBe(true);
      expect(scoreAnswer(q, 2).correct).toBe(false);
      expect(scoreAnswer(q, '110').correct).toBe(false);
      expect(scoreAnswer({ ...q, correctOptionIndex: 2 }, '110').correct).toBe(false);
      expect(scoreAnswer({ ...q, correctOptionIndex: 2 }, 2).correct).toBe(true);
    });

    test('numerical tolerance handles zero, negative, decimal, and tight boundary values', () => {
      expect(scoreAnswer({ type: 'numerical', correctAnswer: 0, tolerance: 0.05 }, -0.05).correct).toBe(true);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: 0, tolerance: 0.05 }, 0.05).correct).toBe(true);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: 0, tolerance: 0.05 }, 0.0501).correct).toBe(false);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: -12.5, tolerance: 0.1 }, -12.6).correct).toBe(true);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: -12.5, tolerance: 0.1 }, -12.601).correct).toBe(false);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: 3.33, tolerance: 0.01 }, 3.34).correct).toBe(true);
      expect(scoreAnswer({ type: 'numerical', correctAnswer: 3.33, tolerance: 0.01 }, 3.3401).correct).toBe(false);
    });
  });

  describe('End-to-End POST /api/sprint/submit numerical tolerance integration', () => {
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

    test('grades numerical answer within tolerance (12.34 ± 0.01 with "12.35") as correct and persists to QuizSession', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_tol_user',
        displayName: 'Tolerance Tester',
        elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      });

      const qTol = await Question.create({
        text: 'Compute the compound ratio accurate to two decimal places.',
        type: 'numerical',
        skill: 'quantitative',
        difficulty: 1000,
        explanation: 'The exact calculated ratio equals 12.34.',
        correctAnswer: 12.34,
        tolerance: 0.01,
        active: true,
      });

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [qTol._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1000, quantitative: 1016, logical: 1000, spatial: 1000 },
        xpEarned: 20,
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
      });
      expect(startRes.status).toBe(200);

      const submitRes = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: startRes.data.sprintId,
          responses: [{ questionId: qTol._id.toString(), answer: '12.35', timeMs: 4500 }],
        },
        { headers: { 'Idempotency-Key': 'tol-submit-pass-001' } }
      );

      expect(submitRes.status).toBe(200);
      expect(submitRes.data.accuracy).toBe(1);
      expect(submitRes.data.totalCorrect).toBe(1);
      expect(submitRes.data.xpEarned).toBeGreaterThan(0);
      expect(submitRes.data.results[0]).toMatchObject({
        questionId: qTol._id.toString(),
        correct: true,
        correctAnswer: 12.34,
      });

      const savedSession = await QuizSession.findOne({ userId: MOCK_USER_ID }).lean();
      expect(savedSession).toBeTruthy();
      expect(savedSession.accuracy).toBe(1);
      expect(savedSession.responses[0]).toMatchObject({
        questionId: qTol._id,
        answer: '12.35',
        correct: true,
        timeMs: 4500,
      });
    });

    test('grades numerical answer outside tolerance ("12.36" for 12.34 ± 0.01) as incorrect', async () => {
      await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_tol_user_miss',
        displayName: 'Tolerance Miss Tester',
      });

      const qTol = await Question.create({
        text: 'Compute the compound ratio accurate to two decimal places.',
        type: 'numerical',
        skill: 'quantitative',
        difficulty: 1000,
        explanation: 'The exact calculated ratio equals 12.34.',
        correctAnswer: 12.34,
        tolerance: 0.01,
        active: true,
      });

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [qTol._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1000, quantitative: 984, logical: 1000, spatial: 1000 },
        xpEarned: 0,
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
      });

      const submitRes = await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: startRes.data.sprintId,
          responses: [{ questionId: qTol._id.toString(), answer: '12.36', timeMs: 4000 }],
        },
        { headers: { 'Idempotency-Key': 'tol-submit-fail-001' } }
      );

      expect(submitRes.status).toBe(200);
      expect(submitRes.data.accuracy).toBe(0);
      expect(submitRes.data.totalCorrect).toBe(0);
      expect(submitRes.data.results[0].correct).toBe(false);

      const savedSession = await QuizSession.findOne({ userId: MOCK_USER_ID }).lean();
      expect(savedSession.responses[0].correct).toBe(false);
    });
  });
});
