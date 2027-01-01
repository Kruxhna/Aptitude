const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { startReplica } = require('./helpers/startReplica');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(90_000);

describe('Sprint History & Immutable Solutions (T08)', () => {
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
        baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
    jest.restoreAllMocks();
    await redisClient.flushdb();
    for (const key of Object.keys(mongoose.connection.collections)) {
      await mongoose.connection.collections[key].deleteMany({});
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

  test('past review survives withdrawal and key edits; legacy sessions are labeled Unverified', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_hist_user',
      displayName: 'History Learner',
    });

    const originalExplanation = 'Original solution: 110 is correct.';
    const q = await Question.create({
      text: 'Choose 110',
      type: 'mcq',
      skill: 'quantitative',
      difficulty: 1000,
      options: ['2', '105', '110', '115'],
      correctOptionIndex: 2,
      explanation: originalExplanation,
      itemId: 'hist-q-1',
      revision: 1,
      active: true,
    });

    jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
      questionIds: [q._id.toString()],
    });
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
      newRatings: { verbal: 1000, quantitative: 1015, logical: 1000, spatial: 1000 },
      xpEarned: 20,
    });

    const startRes = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'test' },
    });
    const sprintId = startRes.data.sprintId;
    await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId,
      responses: [{ questionId: q._id.toString(), answer: 2, timeMs: 3500 }],
    });

    // Mutate and withdraw question after completion
    await Question.updateOne(
      { _id: q._id },
      { $set: { correctOptionIndex: 0, explanation: 'Withdrawn/changed.', active: false } }
    );

    // Insert a legacy session without sprintId or receipt
    await QuizSession.create({
      userId: MOCK_USER_ID,
      sprintType: 'quick',
      mode: 'test',
      responses: [{ questionId: q._id, answer: '110', correct: false, timeMs: 2000 }],
      accuracy: 0,
      totalTimeMs: 2000,
      xpEarned: 0,
      completedAt: new Date(Date.now() - 60_000),
    });

    const listRes = await axios.get(`${baseUrl}/api/sprint/history`);
    expect(listRes.status).toBe(200);
    expect(listRes.data.items).toHaveLength(2);
    expect(listRes.data.items[0].sprintId).toBe(sprintId);
    expect(listRes.data.items[0].verified).toBe(true);
    expect(listRes.data.items[1].verified).toBe(false);

    const detailRes = await axios.get(`${baseUrl}/api/sprint/history/${sprintId}`);
    expect(detailRes.status).toBe(200);
    const review = detailRes.data.results[0];
    expect(review.explanation).toBe(originalExplanation);
    expect(review.correctAnswer).toBe(2);
    expect(review.options).toEqual(['2', '105', '110', '115']);
  });
});
