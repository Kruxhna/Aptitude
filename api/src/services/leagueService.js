const redisClient = require('../config/redis');
const User = require('../models/User');
const LeagueHistory = require('../models/LeagueHistory');
const { DAY_MS } = require('../utils/utcDate');

/**
 * League tier thresholds — weekly XP required to be IN that tier.
 * Promotion happens when weeklyXP > current tier max.
 * Demotion happens when weeklyXP < current tier min.
 */
const LEAGUE_THRESHOLDS = {
  Bronze:   { min: 0,   max: 50 },
  Silver:   { min: 51,  max: 150 },
  Gold:     { min: 151, max: 300 },
  Platinum: { min: 301, max: 500 },
  Diamond:  { min: 501, max: 800 },
  Titan:    { min: 801, max: Infinity },
};

const TIER_ORDER = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Titan'];

/**
 * Determine the correct league tier for a given weeklyXP value.
 */
function computeTierForXP(weeklyXP) {
  for (let i = TIER_ORDER.length - 1; i >= 0; i--) {
    const tier = TIER_ORDER[i];
    if (weeklyXP >= LEAGUE_THRESHOLDS[tier].min) {
      return tier;
    }
  }
  return 'Bronze';
}

/**
 * Get tier index (0 = Bronze, 5 = Titan)
 */
function tierIndex(tier) {
  return TIER_ORDER.indexOf(tier);
}

/**
 * Next weekly reset boundary: upcoming Monday 00:00:00.000 UTC.
 * Matches the BullMQ cron schedule `0 0 * * 1` (tz: UTC).
 */
function getNextWeeklyResetUtc(now = new Date()) {
  const d = new Date(now.getTime());
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  return new Date(
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate() + daysUntilMonday,
      0,
      0,
      0,
      0
    )
  );
}

/**
 * Most recent Monday 00:00:00.000 UTC at or before `now`.
 * This is the boundary that started the current league week.
 */
function getMostRecentWeeklyResetBoundaryUtc(now = new Date()) {
  const d = new Date(now.getTime());
  const day = d.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const daysSinceMonday = (day + 6) % 7;
  return new Date(
    Date.UTC(
      d.getUTCFullYear(),
      d.getUTCMonth(),
      d.getUTCDate() - daysSinceMonday,
      0,
      0,
      0,
      0
    )
  );
}

/**
 * ISO week key (e.g. "2026_30") in UTC for a given date.
 */
function getIsoWeekKeyUtc(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}_${weekNo}`;
}

/**
 * Identifier for the closing week handled by the current reset boundary.
 * Stable for the whole week after a Monday 00:00 UTC reset.
 */
function getCurrentWeekKeyUtc(now = new Date()) {
  const boundary = getMostRecentWeeklyResetBoundaryUtc(now);
  const closingDate = new Date(boundary.getTime() - 1);
  return getIsoWeekKeyUtc(closingDate);
}

/**
 * Update the league-tier ZSET when a user earns XP.
 * Called after every XP award (sprint submit, battle win, etc).
 *
 * Redis key: `league:{tierName}` — ZSET of userId → weeklyXP
 */
async function updateLeagueZSET(userId, currentLeague, xpEarned) {
  try {
    const redisKey = `league:${currentLeague}`;
    if (redisClient.zincrby) {
      await redisClient.zincrby(redisKey, xpEarned, userId.toString());
    }
  } catch (err) {
    console.warn('[LeagueService] updateLeagueZSET failed:', err.message);
  }
}

/**
 * Update all of a user's friends' friend_leaderboard ZSETs.
 * Called after every XP award.
 *
 * Redis key: `friend_leaderboard:{friendUserId}` — ZSET of friendId → weeklyXP
 */
async function updateFriendLeaderboards(userId, friendIds, xpEarned) {
  try {
    if (!redisClient.zincrby) return;

    const selfId = userId.toString();
    const targetIds = [
      ...new Set(
        (friendIds || [])
          .map((id) => id.toString())
          .filter((id) => id !== selfId)
      ),
      selfId,
    ];

    const pipeline = redisClient.pipeline ? redisClient.pipeline() : null;
    for (const targetId of targetIds) {
      const key = `friend_leaderboard:${targetId}`;
      if (pipeline) {
        pipeline.zincrby(key, xpEarned, selfId);
      } else {
        await redisClient.zincrby(key, xpEarned, selfId);
      }
    }
    if (pipeline) {
      await pipeline.exec();
    }
  } catch (err) {
    console.warn('[LeagueService] updateFriendLeaderboards failed:', err.message);
  }
}

/**
 * Get friend leaderboard from Redis.
 * Returns sorted array of { userId, weeklyXP }.
 */
async function getFriendLeaderboard(userId) {
  try {
    const key = `friend_leaderboard:${userId.toString()}`;
    if (!redisClient.zrevrange) return [];

    const raw = await redisClient.zrevrange(key, 0, 49, 'WITHSCORES');
    const results = [];
    for (let i = 0; i < raw.length; i += 2) {
      results.push({ userId: raw[i], weeklyXP: parseFloat(raw[i + 1]) });
    }
    return results;
  } catch (err) {
    console.warn('[LeagueService] getFriendLeaderboard failed:', err.message);
    return [];
  }
}

/**
 * Get league tier leaderboard — top 50 in a specific tier.
 */
async function getLeagueTierLeaderboard(tierName) {
  try {
    const key = `league:${tierName}`;
    if (!redisClient.zrevrange) return [];

    const raw = await redisClient.zrevrange(key, 0, 49, 'WITHSCORES');
    const results = [];
    for (let i = 0; i < raw.length; i += 2) {
      results.push({ userId: raw[i], weeklyXP: parseFloat(raw[i + 1]) });
    }
    return results;
  } catch (err) {
    console.warn('[LeagueService] getLeagueTierLeaderboard failed:', err.message);
    return [];
  }
}

/**
 * Get a user's rank within their league tier ZSET (0-indexed).
 * Returns null if not found.
 */
async function getUserRankInLeague(userId, tierName) {
  try {
    const key = `league:${tierName}`;
    if (!redisClient.zrevrank) return null;
    const rank = await redisClient.zrevrank(key, userId.toString());
    return rank !== null && rank !== undefined ? rank + 1 : null; // 1-indexed
  } catch {
    return null;
  }
}

/**
 * Weekly league recomputation — called by cron (Monday 00:00 UTC).
 *
 * For each user:
 *   1. Determine new tier from weeklyXP
 *   2. Write LeagueHistory document
 *   3. Update User.currentLeague and push to User.leagueHistory
 *   4. Reset weeklyXP to 0
 *   5. Move user between league:{tier} ZSETs
 *
 * Idempotent per closing week: guarded by a Redis NX lock plus a
 * LeagueHistory check so duplicate retries cannot double-apply a reset.
 */
async function weeklyLeagueReset(now = new Date()) {
  const boundary = getMostRecentWeeklyResetBoundaryUtc(now);
  const weekEnd = boundary;
  const weekStart = new Date(boundary.getTime() - 7 * DAY_MS);
  const weekKey = getCurrentWeekKeyUtc(now);
  const lockKey = `league_reset_lock:${weekKey}`;

  let lockAcquired = false;
  try {
    const lockResult = await redisClient.set(
      lockKey,
      '1',
      'EX',
      7 * 24 * 60 * 60,
      'NX'
    );
    if (!lockResult) {
      console.log(`[LeagueService] Weekly reset skipped (lock held for ${weekKey})`);
      return { weekKey, tiersProcessed: 0, promoted: 0, relegated: 0, skipped: true };
    }
    lockAcquired = true;
  } catch (err) {
    console.warn('[LeagueService] Weekly reset lock unavailable:', err.message);
  }

  try {
    // Fallback idempotency guard when Redis lock is unavailable / expired.
    const existingHistory = await LeagueHistory.exists({ weekStart, weekEnd });
    if (existingHistory) {
      console.log(`[LeagueService] Weekly reset skipped (already recorded for ${weekKey})`);
      return { weekKey, tiersProcessed: 0, promoted: 0, relegated: 0, skipped: true };
    }

    // Batch process active users in chunks to avoid blocking event loop
    const users = await User.find({ weeklyXP: { $gt: 0 } }, 'currentLeague weeklyXP').lean();
    if (!users.length) {
      console.log('[LeagueService] Weekly league reset completed: 0 active users');
      return { weekKey, tiersProcessed: 0, promoted: 0, relegated: 0, skipped: false };
    }

    const BATCH_SIZE = 100;
    const tiersTouched = new Set();
    let promotedCount = 0;
    let relegatedCount = 0;

    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      const historyDocs = [];
      const bulkOps = [];
      const pipeline = redisClient.pipeline ? redisClient.pipeline() : null;

      for (const user of batch) {
        const oldTier = user.currentLeague || 'Bronze';
        const newTier = computeTierForXP(user.weeklyXP);
        const promoted = tierIndex(newTier) > tierIndex(oldTier);
        const demoted = tierIndex(newTier) < tierIndex(oldTier);

        tiersTouched.add(oldTier);
        tiersTouched.add(newTier);
        if (promoted) promotedCount += 1;
        if (demoted) relegatedCount += 1;

        // 1. Prepare history document
        historyDocs.push({
          userId: user._id,
          league: newTier,
          weeklyXP: user.weeklyXP,
          weekStart,
          weekEnd,
          promoted,
          demoted,
        });

        // 2. Prepare user bulk update
        bulkOps.push({
          updateOne: {
            filter: { _id: user._id },
            update: {
              $set: { currentLeague: newTier, weeklyXP: 0 },
              $push: {
                leagueHistory: {
                  $each: [{ league: newTier, weekStart, weekEnd }],
                  $slice: -12, // Keep last 12 weeks
                },
              },
            },
          },
        });

        // 3. Stage Redis ZSET migration
        if (pipeline) {
          if (oldTier !== newTier) {
            pipeline.zrem(`league:${oldTier}`, user._id.toString());
          }
          pipeline.zadd(`league:${newTier}`, 0, user._id.toString());
        }
      }

      if (historyDocs.length > 0) await LeagueHistory.insertMany(historyDocs);
      if (bulkOps.length > 0) await User.bulkWrite(bulkOps);
      if (pipeline) await pipeline.exec().catch(() => {});
    }

    // 4. Clear all friend_leaderboard keys (they'll repopulate during the new week)
    // In production, use SCAN with pattern matching; for now, this is handled
    // by the TTL strategy or manual clear.
    const summary = {
      weekKey,
      tiersProcessed: tiersTouched.size,
      promoted: promotedCount,
      relegated: relegatedCount,
      skipped: false,
    };
    console.log(
      `[LeagueService] Weekly league reset completed for ${weekKey}: ` +
        `${summary.promoted} promoted, ${summary.relegated} relegated`
    );
    return summary;
  } catch (err) {
    if (lockAcquired) {
      await redisClient.del(lockKey).catch(() => {});
    }
    throw err;
  }
}

async function setAbsoluteLeagueScore(userId, currentLeague, absoluteWeeklyXP) {
  try {
    const redisKey = `league:${currentLeague || 'Bronze'}`;
    if (redisClient.zadd) {
      await redisClient.zadd(redisKey, Number(absoluteWeeklyXP) || 0, userId.toString());
    }
  } catch (err) {
    console.warn('[LeagueService] setAbsoluteLeagueScore failed:', err.message);
  }
}

async function setAbsoluteFriendScores(userId, friendIds, absoluteWeeklyXP) {
  try {
    if (!redisClient.zadd) return;
    const selfId = userId.toString();
    const score = Number(absoluteWeeklyXP) || 0;
    const targetIds = [
      ...new Set(
        (friendIds || []).map((id) => id.toString()).filter((id) => id !== selfId)
      ),
      selfId,
    ];
    for (const targetId of targetIds) {
      await redisClient.zadd(`friend_leaderboard:${targetId}`, score, selfId);
    }
  } catch (err) {
    console.warn('[LeagueService] setAbsoluteFriendScores failed:', err.message);
  }
}

module.exports = {
  LEAGUE_THRESHOLDS,
  TIER_ORDER,
  computeTierForXP,
  tierIndex,
  getNextWeeklyResetUtc,
  getMostRecentWeeklyResetBoundaryUtc,
  getIsoWeekKeyUtc,
  getCurrentWeekKeyUtc,
  updateLeagueZSET,
  updateFriendLeaderboards,
  setAbsoluteLeagueScore,
  setAbsoluteFriendScores,
  getFriendLeaderboard,
  getLeagueTierLeaderboard,
  getUserRankInLeague,
  weeklyLeagueReset,
};
