const mongoose = require('mongoose');
const redisClient = require('../config/redis');
const QuizSession = require('../models/QuizSession');

const SEEN_WINDOW = 100;
const SEEN_TTL_SECONDS = 60 * 60 * 24 * 30;
const HYDRATE_SESSION_LIMIT = 20;

let lastAssignedScore = 0;

function seenKey(userId) {
  return `seen_questions:${userId}`;
}

/**
 * Deduplicate question IDs while keeping each ID at its latest chronological position.
 */
function normalizeLatestIds(questionIds = []) {
  const seen = new Set();
  const deduped = [];
  for (let i = questionIds.length - 1; i >= 0; i--) {
    const raw = questionIds[i];
    if (raw === null || raw === undefined) continue;
    const idStr = String(raw).trim();
    if (!idStr || seen.has(idStr)) continue;
    seen.add(idStr);
    deduped.push(idStr);
  }
  deduped.reverse();
  return deduped;
}

/**
 * Record answered question IDs (oldest -> newest) into a per-user Redis ZSET capped to maxWindow.
 */
async function recordSeenQuestions(
  userId,
  questionIds,
  { maxWindow = SEEN_WINDOW, ttlSeconds = SEEN_TTL_SECONDS, redis = redisClient, completedAt } = {}
) {
  if (!userId || !Array.isArray(questionIds) || questionIds.length === 0) return [];
  const cleanIds = normalizeLatestIds(questionIds);
  if (cleanIds.length === 0) return [];

  // Keep scores strictly monotonic even across rapid same-millisecond calls.
  const base = completedAt ? new Date(completedAt).getTime() * 1000 : Math.max(Date.now() * 1000, lastAssignedScore + 1);
  lastAssignedScore = Math.max(lastAssignedScore, base + cleanIds.length - 1);

  const zaddArgs = [];
  for (let i = 0; i < cleanIds.length; i++) {
    zaddArgs.push(base + i, cleanIds[i]);
  }

  const key = seenKey(userId);
  try {
    const pipe = redis.pipeline();
    pipe.zadd(key, 'GT', ...zaddArgs);
    pipe.zremrangebyrank(key, 0, -(maxWindow + 1));
    pipe.expire(key, ttlSeconds);
    const replies = await pipe.exec();
    for (const [error] of replies) if (error) throw error;
  } catch (err) {
    if (completedAt) throw err;
    console.warn('[seenQuestions] Redis write error:', err.message);
  }

  return cleanIds;
}

/**
 * Fetch the user's most recently seen question IDs (newest-first),
 * hydrating from MongoDB QuizSession history on cold cache or Redis outage.
 */
async function getSeenQuestionIds(userId, { limit = SEEN_WINDOW, redis = redisClient } = {}) {
  if (!userId || limit <= 0) return [];
  const key = seenKey(userId);
  let redisReadSucceeded = false;

  try {
    const cached = await redis.zrevrange(key, 0, limit - 1);
    redisReadSucceeded = true;
    if (Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  } catch (err) {
    console.warn('[seenQuestions] Redis read error, hydrating from Mongo:', err.message);
  }

  if (!mongoose.Types.ObjectId.isValid(String(userId))) {
    return [];
  }

  const sessions = await QuizSession.find({ userId })
    .sort({ completedAt: -1 })
    .limit(HYDRATE_SESSION_LIMIT)
    .select('responses.questionId completedAt')
    .lean();

  const seen = new Set();
  const hydratedNewestFirst = [];
  for (const session of sessions) {
    const resps = Array.isArray(session.responses) ? session.responses : [];
    for (let i = resps.length - 1; i >= 0; i--) {
      const qid = resps[i]?.questionId;
      if (!qid) continue;
      const idStr = String(qid);
      if (seen.has(idStr)) continue;
      seen.add(idStr);
      hydratedNewestFirst.push(idStr);
      if (hydratedNewestFirst.length >= limit) break;
    }
    if (hydratedNewestFirst.length >= limit) break;
  }

  if (hydratedNewestFirst.length > 0 && redisReadSucceeded) {
    await recordSeenQuestions(userId, [...hydratedNewestFirst].reverse(), {
      maxWindow: Math.max(SEEN_WINDOW, limit),
      redis,
    });
  }

  return hydratedNewestFirst;
}

module.exports = {
  SEEN_WINDOW,
  recordSeenQuestions,
  getSeenQuestionIds,
};
