/**
 * League Service & Unified Leaderboard Integration Tests
 * Tests league promotion/demotion cron logic + Sprint → League & Friend Leaderboard sync.
 */

const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const {
  computeTierForXP,
  LEAGUE_THRESHOLDS,
  TIER_ORDER,
  tierIndex,
  weeklyLeagueReset,
} = require('../src/services/leagueService');
const { User, Question, Friend, LeagueHistory } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const redisClient = require('../src/config/redis');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const sprintRoutes = require('../src/routes/sprint');
const leagueRoutes = require('../src/routes/leagues');
const friendRoutes = require('../src/routes/friends');
const leaderboardRoutes = require('../src/routes/leaderboard');

jest.setTimeout(60_000);

describe('League Service', () => {
  describe('computeTierForXP', () => {
    // Boundary tests from the spec
    test('XP 0 → Bronze', () => {
      expect(computeTierForXP(0)).toBe('Bronze');
    });

    test('XP 50 → Bronze (upper boundary)', () => {
      expect(computeTierForXP(50)).toBe('Bronze');
    });

    test('XP 51 → Silver (lower boundary)', () => {
      expect(computeTierForXP(51)).toBe('Silver');
    });

    test('XP 150 → Silver (upper boundary)', () => {
      expect(computeTierForXP(150)).toBe('Silver');
    });

    test('XP 151 → Gold (lower boundary)', () => {
      expect(computeTierForXP(151)).toBe('Gold');
    });

    test('XP 300 → Gold (upper boundary)', () => {
      expect(computeTierForXP(300)).toBe('Gold');
    });

    test('XP 301 → Platinum (lower boundary)', () => {
      expect(computeTierForXP(301)).toBe('Platinum');
    });

    test('XP 500 → Platinum (upper boundary)', () => {
      expect(computeTierForXP(500)).toBe('Platinum');
    });

    test('XP 501 → Diamond (lower boundary)', () => {
      expect(computeTierForXP(501)).toBe('Diamond');
    });

    test('XP 800 → Diamond (upper boundary)', () => {
      expect(computeTierForXP(800)).toBe('Diamond');
    });

    test('XP 801 → Titan (lower boundary)', () => {
      expect(computeTierForXP(801)).toBe('Titan');
    });

    test('XP 5000 → Titan (far above)', () => {
      expect(computeTierForXP(5000)).toBe('Titan');
    });

    // Mid-range tests
    test('XP 100 → Silver (mid-range)', () => {
      expect(computeTierForXP(100)).toBe('Silver');
    });

    test('XP 225 → Gold (mid-range)', () => {
      expect(computeTierForXP(225)).toBe('Gold');
    });

    test('XP 400 → Platinum (mid-range)', () => {
      expect(computeTierForXP(400)).toBe('Platinum');
    });

    test('XP 650 → Diamond (mid-range)', () => {
      expect(computeTierForXP(650)).toBe('Diamond');
    });
  });

  describe('LEAGUE_THRESHOLDS', () => {
    test('all 6 tiers have min and max', () => {
      TIER_ORDER.forEach(tier => {
        expect(LEAGUE_THRESHOLDS[tier]).toBeDefined();
        expect(typeof LEAGUE_THRESHOLDS[tier].min).toBe('number');
        expect(typeof LEAGUE_THRESHOLDS[tier].max).toBe('number');
      });
    });

    test('tiers are contiguous (no gaps)', () => {
      for (let i = 1; i < TIER_ORDER.length; i++) {
        const prevMax = LEAGUE_THRESHOLDS[TIER_ORDER[i - 1]].max;
        const currMin = LEAGUE_THRESHOLDS[TIER_ORDER[i]].min;
        expect(currMin).toBe(prevMax + 1);
      }
    });
  });

  describe('tierIndex', () => {
    test('Bronze = 0', () => expect(tierIndex('Bronze')).toBe(0));
    test('Silver = 1', () => expect(tierIndex('Silver')).toBe(1));
    test('Gold = 2', () => expect(tierIndex('Gold')).toBe(2));
    test('Platinum = 3', () => expect(tierIndex('Platinum')).toBe(3));
    test('Diamond = 4', () => expect(tierIndex('Diamond')).toBe(4));
    test('Titan = 5', () => expect(tierIndex('Titan')).toBe(5));
    test('unknown = -1', () => expect(tierIndex('Unknown')).toBe(-1));
  });

  describe('promotion/demotion scenarios', () => {
    test('Bronze user with 51 XP is promoted to Silver', () => {
      const oldTier = 'Bronze';
      const newTier = computeTierForXP(51);
      expect(newTier).toBe('Silver');
      expect(tierIndex(newTier)).toBeGreaterThan(tierIndex(oldTier));
    });

    test('Silver user with 30 XP is demoted to Bronze', () => {
      const oldTier = 'Silver';
      const newTier = computeTierForXP(30);
      expect(newTier).toBe('Bronze');
      expect(tierIndex(newTier)).toBeLessThan(tierIndex(oldTier));
    });

    test('Gold user with 250 XP stays in Gold (no change)', () => {
      const oldTier = 'Gold';
      const newTier = computeTierForXP(250);
      expect(newTier).toBe('Gold');
      expect(tierIndex(newTier)).toBe(tierIndex(oldTier));
    });

    test('Diamond user with 801 XP promotes to Titan', () => {
      const oldTier = 'Diamond';
      const newTier = computeTierForXP(801);
      expect(newTier).toBe('Titan');
      expect(tierIndex(newTier)).toBeGreaterThan(tierIndex(oldTier));
    });

    test('Titan user with 800 XP demotes to Diamond', () => {
      const oldTier = 'Titan';
      const newTier = computeTierForXP(800);
      expect(newTier).toBe('Diamond');
      expect(tierIndex(newTier)).toBeLessThan(tierIndex(oldTier));
    });

    test('multi-tier demotion: Platinum → Bronze (0 XP)', () => {
      const oldTier = 'Platinum';
      const newTier = computeTierForXP(0);
      expect(newTier).toBe('Bronze');
      expect(tierIndex(newTier)).toBeLessThan(tierIndex(oldTier));
    });
  });

  describe('Sprint → League & Friend Leaderboard Integration (MockRedis + MongoDB)', () => {
    let mongoServer;
    let httpServer;
    let baseUrl;

    beforeAll(async () => {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());

      const testApp = express();
      testApp.use(express.json());
      // Allow switching active user per request via x-test-user-id while defaulting to MOCK_USER_ID
      testApp.use((req, res, next) => {
        req.userId = req.headers['x-test-user-id'] || MOCK_USER_ID;
        next();
      });
      testApp.use(sprintRoutes);
      testApp.use(leagueRoutes);
      testApp.use(friendRoutes);
      testApp.use(leaderboardRoutes);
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

    test('POST /api/sprint/submit updates league:{tier}, both friends friend_leaderboard ZSETs, and /api/leaderboard', async () => {
      const userA = await User.create({
        _id: MOCK_USER_ID,
        authId: 'auth_user_a',
        displayName: 'Alice',
        currentLeague: 'Bronze',
        weeklyXP: 0,
      });
      const userB = await User.create({
        authId: 'auth_user_b',
        displayName: 'Bob',
        currentLeague: 'Bronze',
        weeklyXP: 0,
      });

      await Friend.create({
        userId: userA._id,
        friendId: userB._id,
        status: 'accepted',
      });

      const [q1, q2] = await seedQuestions();

      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [q1._id.toString(), q2._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1015, quantitative: 1020, logical: 1000, spatial: 1000 },
        xpEarned: 40,
      });

      const startRes = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
        headers: { 'x-test-user-id': userA._id.toString() },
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
        {
          headers: {
            'x-test-user-id': userA._id.toString(),
            'Idempotency-Key': 'league-sync-001',
          },
        }
      );

      expect(submitRes.status).toBe(200);
      expect(submitRes.data.xpEarned).toBe(40);
      expect(submitRes.data.leagueId).toBe('Bronze');

      // 1. Check GET /api/leagues/leaderboard?league=Bronze
      const leagueBoardRes = await axios.get(`${baseUrl}/api/leagues/leaderboard`, {
        params: { league: 'Bronze' },
        headers: { 'x-test-user-id': userA._id.toString() },
      });
      expect(leagueBoardRes.status).toBe(200);
      expect(leagueBoardRes.data.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          userId: userA._id.toString(),
          displayName: 'Alice',
          weeklyXP: 40,
          currentLeague: 'Bronze',
          isYou: true,
        }),
      ]);

      // 2. Check GET /api/leagues/current rank & weeklyXP
      const currentLeagueRes = await axios.get(`${baseUrl}/api/leagues/current`, {
        headers: { 'x-test-user-id': userA._id.toString() },
      });
      expect(currentLeagueRes.status).toBe(200);
      expect(currentLeagueRes.data.currentLeague).toBe('Bronze');
      expect(currentLeagueRes.data.weeklyXP).toBe(40);
      expect(currentLeagueRes.data.rank).toBe(1);

      // 3. Check GET /api/friends/leaderboard as userA
      const friendBoardARes = await axios.get(`${baseUrl}/api/friends/leaderboard`, {
        headers: { 'x-test-user-id': userA._id.toString() },
      });
      expect(friendBoardARes.status).toBe(200);
      expect(friendBoardARes.data.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          userId: userA._id.toString(),
          displayName: 'Alice',
          weeklyXP: 40,
          isYou: true,
        }),
      ]);

      // 4. Check GET /api/friends/leaderboard as userB
      const friendBoardBRes = await axios.get(`${baseUrl}/api/friends/leaderboard`, {
        headers: { 'x-test-user-id': userB._id.toString() },
      });
      expect(friendBoardBRes.status).toBe(200);
      expect(friendBoardBRes.data.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          userId: userA._id.toString(),
          displayName: 'Alice',
          weeklyXP: 40,
          isYou: false,
        }),
      ]);

      // 5. Check unified backward-compatible GET /api/leaderboard
      const unifiedRes = await axios.get(`${baseUrl}/api/leaderboard`, {
        headers: { 'x-test-user-id': userA._id.toString() },
      });
      expect(unifiedRes.status).toBe(200);
      expect(unifiedRes.data.leagueId).toBe('Bronze');
      expect(unifiedRes.data.userRank).toBe(1);
      expect(unifiedRes.data.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          userId: userA._id.toString(),
          name: 'Alice',
          displayName: 'Alice',
          xp: 40,
          weeklyXP: 40,
          isYou: true,
        }),
      ]);

      // 6. Confirm zero legacy leaderboard:{weekKey}:{leagueId} or active_league: keys exist
      const allKeys = [
        ...Array.from(redisClient.store.keys()),
        ...Array.from(redisClient.zsets.keys()),
      ];
      expect(allKeys.some((k) => k.startsWith('leaderboard:') || k.startsWith('active_league:'))).toBe(false);
    });

    test('updates own friend_leaderboard ZSET even when user has 0 accepted friends and respects opt-out', async () => {
      const soloUser = await User.create({
        authId: 'auth_solo',
        displayName: 'Solo',
        currentLeague: 'Bronze',
      });
      const optedOutFriend = await User.create({
        authId: 'auth_optout',
        displayName: 'PrivateUser',
        currentLeague: 'Bronze',
        socialOptOut: { friendLeaderboard: true },
      });
      await Friend.create({
        userId: soloUser._id,
        friendId: optedOutFriend._id,
        status: 'accepted',
      });

      const [q1, q2] = await seedQuestions();
      jest.spyOn(engineClient, 'calculateNext').mockResolvedValue({
        questionIds: [q1._id.toString(), q2._id.toString()],
      });
      jest.spyOn(engineClient, 'updateRating').mockResolvedValue({
        newRatings: { verbal: 1010, quantitative: 1010, logical: 1000, spatial: 1000 },
        xpEarned: 30,
      });

      // Solo user earns 30 XP; optedOutFriend also earns 25 XP -> optedOutFriend must stay hidden
      const s1 = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
        headers: { 'x-test-user-id': soloUser._id.toString() },
      });
      await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: s1.data.sprintId,
          responses: [
            { questionId: q1._id.toString(), answer: 36, timeMs: 3000 },
            { questionId: q2._id.toString(), answer: 1, timeMs: 3000 },
          ],
        },
        { headers: { 'x-test-user-id': soloUser._id.toString(), 'Idempotency-Key': 'solo-1' } }
      );

      const s2 = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
        headers: { 'x-test-user-id': optedOutFriend._id.toString() },
      });
      await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: s2.data.sprintId,
          responses: [
            { questionId: q1._id.toString(), answer: 36, timeMs: 3000 },
            { questionId: q2._id.toString(), answer: 1, timeMs: 3000 },
          ],
        },
        { headers: { 'x-test-user-id': optedOutFriend._id.toString(), 'Idempotency-Key': 'optout-1' } }
      );

      // Even a truly zero-friend user gets their own friend_leaderboard ZSET updated
      const zeroFriendUser = await User.create({
        authId: 'auth_nofriends',
        displayName: 'Newcomer',
        currentLeague: 'Silver',
      });
      const s3 = await axios.get(`${baseUrl}/api/sprint`, {
        params: { type: 'quick', mode: 'test' },
        headers: { 'x-test-user-id': zeroFriendUser._id.toString() },
      });
      await axios.post(
        `${baseUrl}/api/sprint/submit`,
        {
          sprintId: s3.data.sprintId,
          responses: [
            { questionId: q1._id.toString(), answer: 36, timeMs: 2500 },
            { questionId: q2._id.toString(), answer: 1, timeMs: 2500 },
          ],
        },
        { headers: { 'x-test-user-id': zeroFriendUser._id.toString(), 'Idempotency-Key': 'nofriends-1' } }
      );

      const soloFriendRes = await axios.get(`${baseUrl}/api/friends/leaderboard`, {
        headers: { 'x-test-user-id': soloUser._id.toString() },
      });
      expect(soloFriendRes.data.leaderboard.map((e) => e.userId)).toEqual([soloUser._id.toString()]);

      const zeroFriendRes = await axios.get(`${baseUrl}/api/friends/leaderboard`, {
        headers: { 'x-test-user-id': zeroFriendUser._id.toString() },
      });
      expect(zeroFriendRes.data.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          userId: zeroFriendUser._id.toString(),
          displayName: 'Newcomer',
          weeklyXP: 30,
          isYou: true,
        }),
      ]);
    });

    test('weeklyLeagueReset migrates MockRedis league ZSETs cleanly via pipeline', async () => {
      const user = await User.create({
        authId: 'auth_promote',
        displayName: 'Climber',
        currentLeague: 'Bronze',
        weeklyXP: 75,
      });
      await redisClient.zadd('league:Bronze', 75, user._id.toString());

      await weeklyLeagueReset();

      const updated = await User.findById(user._id).lean();
      expect(updated.currentLeague).toBe('Silver');
      expect(updated.weeklyXP).toBe(0);
      expect(updated.leagueHistory).toHaveLength(1);

      const histories = await LeagueHistory.find({ userId: user._id }).lean();
      expect(histories).toHaveLength(1);
      expect(histories[0].league).toBe('Silver');
      expect(histories[0].promoted).toBe(true);

      expect(await redisClient.zrevrank('league:Bronze', user._id.toString())).toBeNull();
      expect(await redisClient.zscore('league:Silver', user._id.toString())).toBe('0');
    });
  });
});
