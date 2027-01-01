const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, LeagueHistory } = require('../src/models');
const redisClient = require('../src/config/redis');
const leagueService = require('../src/services/leagueService');
const notificationService = require('../src/services/notificationService');
const workerHandlers = require('../src/services/workerHandlers');
const { JOB_TYPES, processJob } = require('../src/config/queue');
const leaderboardRoutes = require('../src/routes/leaderboard');
const leagueRoutes = require('../src/routes/leagues');
const userRoutes = require('../src/routes/users');

jest.setTimeout(60_000);

describe('Worker Handlers — Scheduled Jobs', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await redisClient.flushdb();
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  describe('getNextWeeklyResetUtc', () => {
    test('Sunday -> next Monday 00:00 UTC', () => {
      expect(
        leagueService.getNextWeeklyResetUtc(new Date('2026-07-19T12:34:56.000Z')).toISOString()
      ).toBe('2026-07-20T00:00:00.000Z');
    });

    test('Monday at exactly 00:00 UTC -> following Monday', () => {
      expect(
        leagueService.getNextWeeklyResetUtc(new Date('2026-07-20T00:00:00.000Z')).toISOString()
      ).toBe('2026-07-27T00:00:00.000Z');
    });

    test('Monday after midnight -> following Monday', () => {
      expect(
        leagueService.getNextWeeklyResetUtc(new Date('2026-07-20T00:00:01.000Z')).toISOString()
      ).toBe('2026-07-27T00:00:00.000Z');
    });

    test('Saturday -> next Monday 00:00 UTC', () => {
      expect(
        leagueService.getNextWeeklyResetUtc(new Date('2026-07-25T23:59:59.999Z')).toISOString()
      ).toBe('2026-07-27T00:00:00.000Z');
    });

    test('Wednesday -> next Monday 00:00 UTC', () => {
      expect(
        leagueService.getNextWeeklyResetUtc(new Date('2026-07-22T08:00:00.000Z')).toISOString()
      ).toBe('2026-07-27T00:00:00.000Z');
    });
  });

  describe('handleLeagueRelegationCheck', () => {
    test('warns only at-risk users in Silver..Titan with tier/rank details', async () => {
      const bronze = await User.create({
        authId: 'rel_bronze',
        displayName: 'Bronze User',
        currentLeague: 'Bronze',
        pushTokens: ['ExponentPushToken[bronze]'],
      });
      const safe = await User.create({
        authId: 'rel_safe',
        displayName: 'Safe Silver',
        currentLeague: 'Silver',
        pushTokens: ['ExponentPushToken[safe]'],
      });
      const atRiskTop = await User.create({
        authId: 'rel_risk_top',
        displayName: 'Risk Top',
        currentLeague: 'Silver',
        pushTokens: ['ExponentPushToken[risk-top]'],
      });
      const atRiskBottom = await User.create({
        authId: 'rel_risk_bottom',
        displayName: 'Risk Bottom',
        currentLeague: 'Silver',
        pushTokens: ['ExponentPushToken[risk-bottom]'],
      });

      // Silver tier ZSET (descending rank): safe (120), riskTop (40), riskBottom (10)
      await redisClient.zadd('league:Bronze', 0, bronze._id.toString());
      await redisClient.zadd('league:Silver', 120, safe._id.toString());
      await redisClient.zadd('league:Silver', 40, atRiskTop._id.toString());
      await redisClient.zadd('league:Silver', 10, atRiskBottom._id.toString());

      const warningSpy = jest
        .spyOn(notificationService, 'sendLeagueRelegationWarning')
        .mockResolvedValue({ success: true, count: 1 });

      const result = await workerHandlers.handleLeagueRelegationCheck();

      expect(result.tiersChecked).toBe(5); // Silver, Gold, Platinum, Diamond, Titan
      expect(result.atRiskFound).toBe(2);
      expect(result.notificationsSent).toBe(2);
      expect(result.errors).toBe(0);

      expect(warningSpy).toHaveBeenCalledTimes(2);
      const warnedIds = warningSpy.mock.calls.map(([user]) => String(user._id));
      expect(warnedIds).toEqual(
        expect.arrayContaining([atRiskTop._id.toString(), atRiskBottom._id.toString()])
      );
      expect(warnedIds).not.toContain(safe._id.toString());
      expect(warnedIds).not.toContain(bronze._id.toString());

      const bottomCall = warningSpy.mock.calls.find(
        ([user]) => String(user._id) === atRiskBottom._id.toString()
      );
      expect(bottomCall[1]).toEqual(
        expect.objectContaining({
          tier: 'Silver',
          rank: 3,
          score: 10,
          relegationZoneSize: 2,
        })
      );
    });

    test('isolates per-user notification failures and counts errors', async () => {
      const u1 = await User.create({
        authId: 'rel_err_1',
        displayName: 'Err One',
        currentLeague: 'Gold',
        pushTokens: ['ExponentPushToken[err1]'],
      });
      const u2 = await User.create({
        authId: 'rel_err_2',
        displayName: 'Err Two',
        currentLeague: 'Gold',
        pushTokens: ['ExponentPushToken[err2]'],
      });

      await redisClient.zadd('league:Gold', 100, u1._id.toString());
      await redisClient.zadd('league:Gold', 20, u2._id.toString());

      const warningSpy = jest
        .spyOn(notificationService, 'sendLeagueRelegationWarning')
        .mockRejectedValueOnce(new Error('push service down'))
        .mockResolvedValueOnce({ success: true, count: 1 });

      const result = await workerHandlers.handleLeagueRelegationCheck();

      expect(result.atRiskFound).toBe(2);
      expect(result.notificationsSent).toBe(1);
      expect(result.errors).toBe(1);
      expect(warningSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('handleWeeklyLeagueReset', () => {
    test('runs reset, returns summary, and is idempotent on duplicate retry', async () => {
      const climber = await User.create({
        authId: 'reset_climber',
        displayName: 'Climber',
        currentLeague: 'Bronze',
        weeklyXP: 75,
      });
      const demoted = await User.create({
        authId: 'reset_demoted',
        displayName: 'Demoted',
        currentLeague: 'Gold',
        weeklyXP: 100,
      });
      await redisClient.zadd('league:Bronze', 75, climber._id.toString());
      await redisClient.zadd('league:Gold', 100, demoted._id.toString());

      const now = new Date('2026-07-20T00:00:00.000Z');
      const first = await workerHandlers.handleWeeklyLeagueReset({ now });

      expect(first).toEqual(
        expect.objectContaining({
          weekKey: leagueService.getCurrentWeekKeyUtc(now),
          tiersProcessed: 3,
          promoted: 1,
          relegated: 1,
          skipped: false,
        })
      );

      const updatedClimber = await User.findById(climber._id).lean();
      expect(updatedClimber.currentLeague).toBe('Silver');
      expect(updatedClimber.weeklyXP).toBe(0);
      const updatedDemoted = await User.findById(demoted._id).lean();
      expect(updatedDemoted.currentLeague).toBe('Silver');
      expect(updatedDemoted.weeklyXP).toBe(0);

      const historyCountAfterFirst = await LeagueHistory.countDocuments();
      expect(historyCountAfterFirst).toBe(2);

      const second = await workerHandlers.handleWeeklyLeagueReset({ now });
      expect(second.skipped).toBe(true);
      expect(second.promoted).toBe(0);
      expect(second.relegated).toBe(0);
      expect(second.tiersProcessed).toBe(0);

      expect(await LeagueHistory.countDocuments()).toBe(2);
      const reloadedClimber = await User.findById(climber._id).lean();
      expect(reloadedClimber.leagueHistory).toHaveLength(1);
      expect(reloadedClimber.currentLeague).toBe('Silver');
    });

    test('routes report matching Monday 00:00 UTC resetDate', async () => {
      const user = await User.create({
        authId: 'reset_routes_user',
        displayName: 'Route User',
        currentLeague: 'Silver',
        weeklyXP: 80,
      });
      await redisClient.zadd('league:Silver', 80, user._id.toString());

      const app = express();
      app.use(express.json());
      app.use((req, res, next) => {
        req.userId = user._id.toString();
        next();
      });
      app.use(leaderboardRoutes);
      app.use(leagueRoutes);
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        const [unified, current, leagueBoard] = await Promise.all([
          axios.get(`${baseUrl}/api/leaderboard`),
          axios.get(`${baseUrl}/api/leagues/current`),
          axios.get(`${baseUrl}/api/leagues/leaderboard`, { params: { league: 'Silver' } }),
        ]);

        const resetDates = [
          unified.data.resetDate,
          current.data.resetDate,
          leagueBoard.data.resetDate,
        ];
        resetDates.forEach((iso) => {
          const date = new Date(iso);
          expect(date.getUTCDay()).toBe(1);
          expect(date.getUTCHours()).toBe(0);
          expect(date.getUTCMinutes()).toBe(0);
          expect(date.getUTCSeconds()).toBe(0);
          expect(date.getUTCMilliseconds()).toBe(0);
        });
        expect(new Set(resetDates).size).toBe(1);
        expect(resetDates[0]).toBe(leagueService.getNextWeeklyResetUtc().toISOString());
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  describe('handleDailyStreakSweep', () => {
    test('handles active, freeze, no-freeze, and multi-day gap users idempotently', async () => {
      const now = new Date('2026-07-23T00:05:00.000Z');

      const yesterdayActive = await User.create({
        authId: 'streak_yesterday',
        displayName: 'Yesterday Active',
        streak: { current: 5, freezesAvailable: 1, lastCompletedUTCDate: '2026-07-22' },
      });
      const todayActive = await User.create({
        authId: 'streak_today',
        displayName: 'Today Active',
        streak: { current: 2, freezesAvailable: 1, lastCompletedUTCDate: '2026-07-23' },
      });
      const missWithFreeze = await User.create({
        authId: 'streak_freeze',
        displayName: 'Miss With Freeze',
        streak: { current: 4, freezesAvailable: 2, lastCompletedUTCDate: '2026-07-21' },
      });
      const missNoFreeze = await User.create({
        authId: 'streak_no_freeze',
        displayName: 'Miss No Freeze',
        streak: { current: 3, freezesAvailable: 0, lastCompletedUTCDate: '2026-07-21' },
      });
      const fourDayGap = await User.create({
        authId: 'streak_gap',
        displayName: 'Four Day Gap',
        streak: { current: 6, freezesAvailable: 1, lastCompletedUTCDate: '2026-07-19' },
      });

      const first = await workerHandlers.handleDailyStreakSweep({ now });

      expect(first).toEqual({
        scanned: 3,
        freezesConsumed: 1,
        streaksReset: 2,
        unchanged: 0,
        errors: 0,
      });

      const activeAfter = await User.findById(yesterdayActive._id).lean();
      expect(activeAfter.streak).toEqual(
        expect.objectContaining({
          current: 5,
          freezesAvailable: 1,
          lastCompletedUTCDate: '2026-07-22',
        })
      );
      const todayAfter = await User.findById(todayActive._id).lean();
      expect(todayAfter.streak.current).toBe(2);

      const freezeAfter = await User.findById(missWithFreeze._id).lean();
      expect(freezeAfter.streak.current).toBe(4);
      expect(freezeAfter.streak.freezesAvailable).toBe(1);
      expect(freezeAfter.streak.lastCompletedUTCDate).toBe('2026-07-22');

      const noFreezeAfter = await User.findById(missNoFreeze._id).lean();
      expect(noFreezeAfter.streak.current).toBe(0);
      expect(noFreezeAfter.streak.freezesAvailable).toBe(0);

      const gapAfter = await User.findById(fourDayGap._id).lean();
      expect(gapAfter.streak.current).toBe(0);
      // Freeze is NOT consumed on a multi-day gap
      expect(gapAfter.streak.freezesAvailable).toBe(1);

      // Rerun is idempotent: no further freezes consumed or resets.
      const second = await workerHandlers.handleDailyStreakSweep({ now });
      expect(second).toEqual({
        scanned: 0,
        freezesConsumed: 0,
        streaksReset: 0,
        unchanged: 0,
        errors: 0,
      });
      const freezeAfterRerun = await User.findById(missWithFreeze._id).lean();
      expect(freezeAfterRerun.streak.freezesAvailable).toBe(1);
      expect(freezeAfterRerun.streak.lastCompletedUTCDate).toBe('2026-07-22');

      // GET /api/users/me reflects persisted streak + freeze immediately.
      const app = express();
      app.use(express.json());
      app.use((req, res, next) => {
        req.userId = missWithFreeze._id.toString();
        next();
      });
      app.use(userRoutes);
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      try {
        const meRes = await axios.get(`http://127.0.0.1:${port}/api/users/me`);
        expect(meRes.status).toBe(200);
        expect(meRes.data.streak).toEqual({
          current: 4,
          freezesAvailable: 1,
          lastCompletedUTCDate: '2026-07-22',
          lastStudyDay: '2026-07-22',
        });
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  describe('Dispatcher wiring', () => {
    test('routes all scheduled job types and warns on unknown job types', async () => {
      workerHandlers.initWorkerHandlers();

      const relegationSpy = jest
        .spyOn(workerHandlers, 'handleLeagueRelegationCheck')
        .mockResolvedValue({ tiersChecked: 5 });
      const resetSpy = jest
        .spyOn(workerHandlers, 'handleWeeklyLeagueReset')
        .mockResolvedValue({ skipped: false });
      const streakSpy = jest
        .spyOn(workerHandlers, 'handleDailyStreakSweep')
        .mockResolvedValue({ scanned: 0 });

      await processJob({
        id: 'job-1',
        name: JOB_TYPES.LEAGUE_RELEGATION_CHECK,
        data: { type: JOB_TYPES.LEAGUE_RELEGATION_CHECK, payload: {} },
      });
      await processJob({
        id: 'job-2',
        name: JOB_TYPES.WEEKLY_LEAGUE_RESET,
        data: { type: JOB_TYPES.WEEKLY_LEAGUE_RESET, payload: { now: '2026-07-20T00:00:00.000Z' } },
      });
      await processJob({
        id: 'job-3',
        name: JOB_TYPES.DAILY_STREAK_SWEEP,
        data: { type: JOB_TYPES.DAILY_STREAK_SWEEP, payload: {} },
      });

      expect(relegationSpy).toHaveBeenCalledTimes(1);
      expect(resetSpy).toHaveBeenCalledWith(
        { now: '2026-07-20T00:00:00.000Z' },
        expect.objectContaining({ type: JOB_TYPES.WEEKLY_LEAGUE_RESET })
      );
      expect(streakSpy).toHaveBeenCalledTimes(1);

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const unknownResult = await processJob({
        id: 'job-4',
        name: 'UNKNOWN_JOB',
        data: { type: 'UNKNOWN_JOB', payload: {} },
      });
      expect(unknownResult).toEqual(
        expect.objectContaining({ skipped: true, reason: 'UNKNOWN_JOB_TYPE' })
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('UNKNOWN_JOB')
      );
    });
  });
});
