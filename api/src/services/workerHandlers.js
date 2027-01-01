const { JOB_TYPES, registerJobHandler } = require('../config/queue');
const redisClient = require('../config/redis');
const { User } = require('../models');
const { evaluateAchievements, awardAchievements } = require('./achievementEngine');
const { scanUsersForDecayedSkills } = require('./decayEngine');
const leagueService = require('./leagueService');
const notificationService = require('./notificationService');
const {
  sendExpoPushNotifications,
  sendDecayedSkillPrompt,
  sendLeagueRelegationWarning,
} = notificationService;
const {
  getUtcDayBounds,
  getUtcDayDiff,
  getUtcDateKey,
} = require('../utils/utcDate');
const { studyDay, studyDayDiff, shiftStudyDay } = require('../utils/studyDay');

/**
 * LEAGUE_RELEGATION_CHECK
 * Warn users in relegatable tiers (Silver..Titan) whose weekly XP would
 * demote them at the next Monday 00:00 UTC reset.
 *
 * Uses the exact same threshold logic as leagueService.weeklyLeagueReset()
 * (computeTierForXP / tierIndex). Bronze is the floor tier and is skipped.
 */
async function handleLeagueRelegationCheck() {
  const relegatableTiers = leagueService.TIER_ORDER.filter((tier) => tier !== 'Bronze');
  let tiersChecked = 0;
  let atRiskFound = 0;
  let notificationsSent = 0;
  let errors = 0;

  for (const tier of relegatableTiers) {
    tiersChecked += 1;
    const key = `league:${tier}`;
    const raw = await redisClient.zrevrange(key, 0, -1, 'WITHSCORES');
    if (!raw || raw.length === 0) continue;

    const standings = [];
    for (let i = 0; i < raw.length; i += 2) {
      standings.push({
        userId: String(raw[i]),
        score: parseFloat(raw[i + 1]),
        rank: standings.length + 1,
      });
    }

    const tierIdx = leagueService.tierIndex(tier);
    const atRisk = standings.filter((entry) => {
      if (!Number.isFinite(entry.score)) return false;
      const projectedTier = leagueService.computeTierForXP(entry.score);
      return leagueService.tierIndex(projectedTier) < tierIdx;
    });

    if (atRisk.length === 0) continue;
    atRiskFound += atRisk.length;

    // Batch fetch at-risk user documents to avoid N+1 queries.
    const users = await User.find(
      { _id: { $in: atRisk.map((entry) => entry.userId) } },
      '_id displayName pushTokens currentLeague'
    ).lean();
    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const relegationZoneSize = atRisk.length;

    for (const entry of atRisk) {
      const userDoc = userMap.get(entry.userId);
      if (!userDoc) continue;

      try {
        const result = await notificationService.sendLeagueRelegationWarning(userDoc, {
          tier,
          rank: entry.rank,
          score: entry.score,
          relegationZoneSize,
        });
        if (result && result.success === false) {
          errors += 1;
          console.warn(
            `[Worker] Relegation warning failed for user ${entry.userId} (${tier}):`,
            result.error || 'unknown error'
          );
        } else {
          notificationsSent += 1;
        }
      } catch (err) {
        errors += 1;
        console.error(
          `[Worker] Relegation warning threw for user ${entry.userId} (${tier}):`,
          err.message
        );
      }
    }
  }

  console.log(
    `✓ [Worker] League relegation check complete: ${tiersChecked} tiers, ` +
      `${atRiskFound} at risk, ${notificationsSent} warnings sent, ${errors} errors`
  );
  return { tiersChecked, atRiskFound, notificationsSent, errors };
}

/**
 * WEEKLY_LEAGUE_RESET
 * Idempotently run the Monday 00:00 UTC league recomputation.
 */
async function handleWeeklyLeagueReset(payload = {}) {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const result = await leagueService.weeklyLeagueReset(now);
  console.log(
    `✓ [Worker] Weekly league reset (${result.weekKey}): ` +
      `skipped=${result.skipped}, promoted=${result.promoted}, relegated=${result.relegated}`
  );
  return result;
}

/**
 * DAILY_STREAK_SWEEP
 * Runs at 00:05 UTC. Only touches users with an active streak whose last
 * completed UTC day is older than yesterday.
 *
 * - Missed exactly 1 day + owns a freeze: atomically consume 1 freeze and
 *   advance lastCompletedUTCDate to yesterday so reruns are no-ops and the
 *   user's streak stays intact.
 * - Missed 1 day with no freeze, or missed 2+ days: atomically reset current
 *   streak to 0 (never consuming freezes on multi-day gaps).
 * - Users active yesterday or today are untouched.
 */
async function handleDailyStreakSweep(payload = {}) {
  const now = payload?.now ? new Date(payload.now) : new Date();
  const { yesterdayUtcStart, yesterdayKey } = getUtcDayBounds(now);

  let scanned = 0;
  let freezesConsumed = 0;
  let streaksReset = 0;
  let unchanged = 0;
  let errors = 0;

  const query = {
    'streak.current': { $gt: 0 },
    $or: [
      { 'streak.lastStudyDay': { $ne: null } },
      { 'streak.lastCompletedUTCDate': { $ne: null } },
    ],
  };

  const cursor = User.find(query)
    .select('_id timezone streak')
    .batchSize(100)
    .cursor();

  try {
    let user;
    while ((user = await cursor.next())) {
      try {
        const tz = user.timezone || 'UTC';
        const todayLocal = studyDay(now, tz);
        const yesterdayLocal = shiftStudyDay(todayLocal, -1);
        const lastKey = user.streak?.lastStudyDay || user.streak?.lastCompletedUTCDate;
        if (!lastKey || lastKey >= yesterdayLocal) {
          continue;
        }
        scanned += 1;

        const missedDays = studyDayDiff(lastKey, yesterdayLocal);
        if (!Number.isFinite(missedDays) || missedDays < 1) {
          unchanged += 1;
          continue;
        }

        const freezesAvailable = Number(user.streak?.freezesAvailable) || 0;
        const matchKeyField = user.streak?.lastStudyDay
          ? { 'streak.lastStudyDay': lastKey }
          : { 'streak.lastCompletedUTCDate': lastKey };

        if (missedDays === 1 && freezesAvailable >= 1) {
          const updated = await User.findOneAndUpdate(
            {
              _id: user._id,
              'streak.current': { $gt: 0 },
              ...matchKeyField,
              'streak.freezesAvailable': { $gte: 1 },
            },
            {
              $inc: { 'streak.freezesAvailable': -1 },
              $set: {
                'streak.lastStudyDay': yesterdayLocal,
                'streak.lastCompletedUTCDate': yesterdayLocal,
              },
            },
            { new: true }
          );
          if (updated) freezesConsumed += 1;
          else unchanged += 1;
        } else {
          const updated = await User.findOneAndUpdate(
            {
              _id: user._id,
              'streak.current': { $gt: 0 },
              ...matchKeyField,
            },
            { $set: { 'streak.current': 0 } },
            { new: true }
          );
          if (updated) streaksReset += 1;
          else unchanged += 1;
        }
      } catch (err) {
        errors += 1;
        console.error(`[Worker] Streak sweep failed for user ${user._id}:`, err.message);
      }
    }
  } finally {
    if (typeof cursor.close === 'function') {
      await cursor.close().catch(() => {});
    }
  }

  console.log(
    `✓ [Worker] Daily streak sweep complete (${getUtcDateKey(now)}): ` +
      `${scanned} scanned, ${freezesConsumed} freezes consumed, ` +
      `${streaksReset} streaks reset, ${unchanged} unchanged, ${errors} errors`
  );
  return { scanned, freezesConsumed, streaksReset, unchanged, errors };
}

/**
 * Register all async worker handlers for BullMQ
 */
function initWorkerHandlers() {
  // 1. Achievement Evaluation Worker
  registerJobHandler(JOB_TYPES.ACHIEVEMENT_EVAL, async (payload, meta) => {
    const { userId, sessionResult, context } = payload;
    if (!userId) return;

    const user = await User.findById(userId);
    if (!user) return;

    const newBadges = evaluateAchievements(user, sessionResult || {}, context || {});
    if (newBadges.length > 0) {
      const unlocked = await awardAchievements(user, newBadges, {
        ...(context || {}),
        jobId: meta?.jobId,
      });
      if (unlocked.length > 0) {
        console.log(`✓ [Worker] Awarded ${unlocked.length} achievements to user ${user.displayName}:`, unlocked.map((b) => b.title));
      }
      return { awarded: unlocked.map((b) => b.id) };
    }
    return { awarded: [] };
  });

  // 2. Scheduled Decay Scan Worker
  registerJobHandler(JOB_TYPES.DECAY_SCAN, async (payload) => {
    console.log('[Worker] Running scheduled skill decay scan...');
    const candidates = await scanUsersForDecayedSkills(User);

    for (const candidate of candidates) {
      await sendDecayedSkillPrompt(candidate.pushTokens, { topicName: candidate.mostDecayedNode });
    }

    console.log(`✓ [Worker] Decay scan completed. Notified ${candidates.length} users.`);
    return { notifiedCount: candidates.length };
  });

  // 3. Notification Dispatch Worker
  registerJobHandler(JOB_TYPES.NOTIFICATION_DISPATCH, async (payload) => {
    const { messages, type, pushTokens, data } = payload;

    if (type === 'LEAGUE_RELEGATION') {
      return await sendLeagueRelegationWarning(pushTokens, data);
    } else if (type === 'DECAYED_SKILL') {
      return await sendDecayedSkillPrompt(pushTokens, data);
    } else if (messages) {
      return await sendExpoPushNotifications(messages);
    }
  });

  // 4. League Relegation Check Worker (Sunday 18:00 UTC)
  registerJobHandler(JOB_TYPES.LEAGUE_RELEGATION_CHECK, (payload, meta) =>
    module.exports.handleLeagueRelegationCheck(payload, meta)
  );

  // 5. Weekly League Reset Worker (Monday 00:00 UTC)
  registerJobHandler(JOB_TYPES.WEEKLY_LEAGUE_RESET, (payload, meta) =>
    module.exports.handleWeeklyLeagueReset(payload, meta)
  );

  // 6. Daily Streak Sweep Worker (00:05 UTC)
  registerJobHandler(JOB_TYPES.DAILY_STREAK_SWEEP, (payload, meta) =>
    module.exports.handleDailyStreakSweep(payload, meta)
  );

  console.log('✓ WorkerHandlers: All BullMQ job handlers registered');
}

module.exports = {
  initWorkerHandlers,
  handleLeagueRelegationCheck,
  handleWeeklyLeagueReset,
  handleDailyStreakSweep,
};
