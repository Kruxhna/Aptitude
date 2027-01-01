const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { startReplica } = require('./helpers/startReplica');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const { studyDay, shiftStudyDay } = require('../src/utils/studyDay');

jest.setTimeout(60_000);

describe('Personal Mistake Notebook & Spaced Review Queue (T12)', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await startReplica();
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
      if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  async function seedSprint(sprintId, questions, { mode = 'learn', nodeId = null } = {}) {
    await redisClient.set(
      `sprint:${sprintId}`,
      JSON.stringify({
        userId: MOCK_USER_ID,
        questionIds: questions.map((q) => q._id.toString()),
        questionSnapshots: questions.map((q) => ({
          _id: q._id.toString(),
          id: q._id.toString(),
          itemId: q.itemId || q._id.toString(),
          revision: q.revision ?? 1,
          text: q.text,
          type: q.type,
          skill: q.skill,
          conceptId: q.conceptId || null,
          difficulty: q.difficulty,
          options: q.options || [],
          imageOptions: q.imageOptions || [],
          imagePath: q.imagePath || null,
          correctOptionIndex: q.correctOptionIndex,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          parTimeSeconds: 30,
        })),
        sprintType: 'quick',
        mode,
        nodeId,
        createdAt: Date.now() - 5000,
      }),
      'EX',
      1800
    );
  }

  test('a repeat miss is one item; duplicate submits and same-day repeats do not advance; retired/withdrawn excluded from due; saved correct stays accessible', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_review_user',
      displayName: 'Review Learner',
      timezone: 'UTC',
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
    });

    const [qMiss, qCorrect, qWithdrawn] = await Question.insertMany([
      {
        itemId: 'rev_q1',
        revision: 1,
        text: 'What is 15% of 200?',
        type: 'numerical',
        skill: 'quantitative',
        conceptId: 'algebra-ratios',
        difficulty: 1000,
        correctAnswer: 30,
        explanation: '0.15 * 200 = 30.',
        active: true,
      },
      {
        itemId: 'rev_q2',
        revision: 1,
        text: 'Pick synonym of Candid',
        type: 'mcq',
        skill: 'verbal',
        conceptId: 'vocabulary-synonyms',
        difficulty: 1000,
        options: ['Shy', 'Frank', 'Rude', 'Dim'],
        correctOptionIndex: 1,
        explanation: 'Candid means frank.',
        active: true,
      },
      {
        itemId: 'rev_q3',
        revision: 1,
        text: 'Withdrawn item',
        type: 'numerical',
        skill: 'quantitative',
        conceptId: 'algebra-ratios',
        difficulty: 1000,
        correctAnswer: 9,
        explanation: 'Withdrawn.',
        active: false,
      },
    ]);

    // First miss on rev_q1 + correct on rev_q2 + miss on withdrawn rev_q3
    await seedSprint('s_rev_1', [qMiss, qCorrect, qWithdrawn]);
    await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: 's_rev_1',
      responses: [
        { questionId: qMiss._id.toString(), answer: 25, timeMs: 3000 },
        { questionId: qCorrect._id.toString(), answer: 1, timeMs: 2500 },
        { questionId: qWithdrawn._id.toString(), answer: 1, timeMs: 2000 },
      ],
    });

    // Repeat miss on rev_q1 in a second sprint
    await seedSprint('s_rev_2', [qMiss]);
    const repeatRes = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: 's_rev_2',
      responses: [{ questionId: qMiss._id.toString(), answer: 'SKIPPED', timeMs: 1500 }],
    });
    expect(repeatRes.status).toBe(200);

    // Missed queue deduplicates rev_q1 + rev_q3 (withdrawn still visible in missed history)
    const missedRes = await axios.get(`${baseUrl}/api/review`, { params: { filter: 'missed' } });
    expect(missedRes.status).toBe(200);
    const missedQ1 = missedRes.data.items.filter((i) => i.itemId === 'rev_q1');
    expect(missedQ1).toHaveLength(1);
    expect(missedQ1[0].lastSprintId).toBe('s_rev_2');

    // Save the CORRECT answer (rev_q2) for later and tag rev_q1
    const saveRes = await axios.put(`${baseUrl}/api/review/s_rev_1/${qCorrect._id.toString()}`, {
      saved: true,
    });
    expect(saveRes.status).toBe(200);
    const savedRes = await axios.get(`${baseUrl}/api/review`, { params: { filter: 'saved' } });
    expect(savedRes.data.items.map((i) => i.itemId)).toContain('rev_q2');

    await axios.put(`${baseUrl}/api/review/s_rev_2/${qMiss._id.toString()}`, {
      reason: 'calculation',
    });

    // Verify due excludes withdrawn item even when dueDay <= today
    const { ReviewItem } = require('../src/models');
    const today = studyDay(new Date(), 'UTC');
    await ReviewItem.updateMany(
      { userId: MOCK_USER_ID, itemId: { $in: ['rev_q1', 'rev_q3'] } },
      { $set: { dueDay: shiftStudyDay(today, -1) } }
    );
    const dueRes = await axios.get(`${baseUrl}/api/review`, { params: { filter: 'due' } });
    expect(dueRes.data.items.map((i) => i.itemId)).toEqual(['rev_q1']);

    // Start a Learn review session (no XP / no Elo / no path unlock)
    const beforeUser = await User.findById(MOCK_USER_ID).lean();
    const startReview = await axios.post(`${baseUrl}/api/review/start`, {
      itemIds: [missedQ1[0]._id],
    });
    expect(startReview.status).toBe(200);
    expect(startReview.data.mode).toBe('learn');
    expect(startReview.data.timerEnabled).toBe(false);
    expect(startReview.data.questions).toHaveLength(1);

    // Submit correct retry today (day 1 -> +3 days)
    const retryRes = await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: startReview.data.sprintId,
      responses: [{ questionId: qMiss._id.toString(), answer: 30, timeMs: 3000 }],
    });
    expect(retryRes.status).toBe(200);
    expect(retryRes.data.xpEarned).toBe(0);
    expect(retryRes.data.rated).toBe(false);
    const afterUser = await User.findById(MOCK_USER_ID).lean();
    expect(afterUser.xpTotal).toBe(beforeUser.xpTotal);

    // Duplicate submit does not advance twice
    await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: startReview.data.sprintId,
      responses: [{ questionId: qMiss._id.toString(), answer: 30, timeMs: 3000 }],
    });

    // Same-day repeat correct retry must NOT retire the item
    const startSameDay = await axios.post(`${baseUrl}/api/review/start`, {
      itemIds: [missedQ1[0]._id],
    });
    await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: startSameDay.data.sprintId,
      responses: [{ questionId: qMiss._id.toString(), answer: 30, timeMs: 2500 }],
    });
    const afterSameDay = await ReviewItem.findById(missedQ1[0]._id).lean();
    expect(afterSameDay.correctDays).toHaveLength(1);
    expect(afterSameDay.retired).toBe(false);
    expect(afterSameDay.dueDay).toBe(shiftStudyDay(today, 3));

    // Simulate previous correct happened yesterday, then retry today -> retires & leaves Due
    await ReviewItem.updateOne(
      { _id: missedQ1[0]._id },
      { $set: { correctDays: [shiftStudyDay(today, -3)], dueDay: today } }
    );
    const startDay2 = await axios.post(`${baseUrl}/api/review/start`, {
      itemIds: [missedQ1[0]._id],
    });
    await axios.post(`${baseUrl}/api/sprint/submit`, {
      sprintId: startDay2.data.sprintId,
      responses: [{ questionId: qMiss._id.toString(), answer: 30, timeMs: 2000 }],
    });
    const retiredDoc = await ReviewItem.findById(missedQ1[0]._id).lean();
    expect(retiredDoc.retired).toBe(true);
    const dueAfterRetire = await axios.get(`${baseUrl}/api/review`, { params: { filter: 'due' } });
    expect(dueAfterRetire.data.items).toEqual([]);

    // Reporting a revision suppresses it from new sprints while keeping review accessible
    await axios.put(`${baseUrl}/api/review/s_rev_1/${qCorrect._id.toString()}`, {
      reported: true,
    });
    const newSprint = await axios.get(`${baseUrl}/api/sprint`, {
      params: { type: 'quick', mode: 'learn' },
    });
    expect(newSprint.data.questions.map((q) => q._id.toString())).not.toContain(
      qCorrect._id.toString()
    );
    expect((await QuizSession.countDocuments({ userId: MOCK_USER_ID }))).toBeGreaterThanOrEqual(4);
  });
});
