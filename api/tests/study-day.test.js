const http = require('http');
const mongoose = require('mongoose');
const axios = require('axios');
const { startReplica } = require('./helpers/startReplica');

const app = require('../src/index');
const { User, Question, QuizSession } = require('../src/models');
const gamification = require('../src/services/gamification');
const { handleDailyStreakSweep } = require('../src/services/workerHandlers');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');

jest.setTimeout(90_000);

describe('Local Study Days & Explicit Daily Goals (T09)', () => {
  let replSet;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    replSet = await startReplica();
    await mongoose.connect(replSet.getUri());
    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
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

  test('default is a real goal: saving 20 minutes sets goalsSet to true', async () => {
    await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_goal_default',
      displayName: 'Goal Tester',
      placementCompleted: true,
    });

    const before = await axios.get(`${baseUrl}/api/onboarding/status`);
    expect(before.data.goalsSet).toBe(false);

    const saveRes = await axios.post(`${baseUrl}/api/onboarding/goals`, { dailyGoal: 20 });
    expect(saveRes.status).toBe(200);

    const after = await axios.get(`${baseUrl}/api/onboarding/status`);
    expect(after.data.goalsSet).toBe(true);
  });

  test('Asia/Kolkata 18:29 and 18:30 UTC straddle midnight; same-day finishes count once and freeze is consumed once', async () => {
    const { studyDay } = require('../src/utils/studyDay');
    expect(studyDay(new Date('2027-01-01T18:29:59Z'), 'Asia/Kolkata')).toBe('2027-01-01');
    expect(studyDay(new Date('2027-01-01T18:30:00Z'), 'Asia/Kolkata')).toBe('2027-01-02');

    // Two finishes on the same local day (2027-01-01 IST) credit one streak increment
    const user = await User.create({
      _id: MOCK_USER_ID,
      authId: 'auth_ist_streak',
      displayName: 'IST Learner',
      timezone: 'Asia/Kolkata',
      streak: { current: 1, freezesAvailable: 1, lastCompletedUTCDate: '2027-01-01' },
    });

    const u1 = gamification.calculateStreakUpdates(user, new Date('2027-01-01T18:20:00Z'));
    expect(u1['streak.current']).toBe(1);
    const u2 = gamification.calculateStreakUpdates(
      { ...user.toObject(), streak: { current: u1['streak.current'], freezesAvailable: u1['streak.freezesAvailable'], lastStudyDay: u1['streak.lastStudyDay'], lastCompletedUTCDate: u1['streak.lastCompletedUTCDate'] } },
      new Date('2027-01-01T18:31:00Z')
    );
    expect(u2['streak.current']).toBe(2);

    // Missed 1 local day: sweep consumes the freeze once, subsequent submit does NOT consume a second freeze
    await User.updateOne(
      { _id: MOCK_USER_ID },
      {
        $set: {
          timezone: 'Asia/Kolkata',
          'streak.current': 4,
          'streak.freezesAvailable': 1,
          'streak.lastStudyDay': '2027-01-01',
          'streak.lastCompletedUTCDate': '2027-01-01',
        },
      }
    );
    const sweepRes = await handleDailyStreakSweep({ now: new Date('2027-01-02T19:00:00Z') }); // 2027-01-03 00:30 IST
    expect(sweepRes.freezesConsumed).toBe(1);

    const afterSweep = await User.findById(MOCK_USER_ID).lean();
    expect(afterSweep.streak.freezesAvailable).toBe(0);
    expect(afterSweep.streak.lastStudyDay).toBe('2027-01-02');

    const submitAfterSweep = gamification.calculateStreakUpdates(afterSweep, new Date('2027-01-02T20:00:00Z')); // still 2027-01-03 IST
    expect(submitAfterSweep.freezeUsed).toBe(false);
    expect(submitAfterSweep['streak.current']).toBe(5);
    expect(submitAfterSweep['streak.freezesAvailable']).toBe(0);
  });
});
