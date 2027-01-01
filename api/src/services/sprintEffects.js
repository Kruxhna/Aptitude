const { QuizSession, User, Friend } = require('../models');
const redisClient = require('../config/redis');
const leagueService = require('./leagueService');
const { recordSeenQuestions } = require('./seenQuestions');
const { enqueueJob, JOB_TYPES } = require('../config/queue');

function activeSprintKey(userId) {
  return `active_sprint:${userId}`;
}

async function flushSprintEffects(sprintId) {
  const doc = await QuizSession.findOne({ sprintId });
  if (!doc || !Array.isArray(doc.pendingEffects) || doc.pendingEffects.length === 0) {
    return { flushed: [] };
  }

  const remaining = [...doc.pendingEffects];
  const flushed = [];
  const questionIds = (doc.responses || []).map((r) => r.questionId.toString());

  if (remaining.includes('leaderboard')) {
    const user = await User.findById(doc.userId, 'currentLeague weeklyXP').lean();
    if (user) {
      const absoluteWeeklyXP = Number(user.weeklyXP) || 0;
      const tier = user.currentLeague || 'Bronze';
      await leagueService.setAbsoluteLeagueScore(doc.userId, tier, absoluteWeeklyXP);

      const friendships = await Friend.find({
        status: 'accepted',
        $or: [{ userId: doc.userId }, { friendId: doc.userId }],
      }).lean();
      const friendIds = [
        ...new Set(
          friendships
            .map((f) =>
              String(f.userId) === String(doc.userId) ? String(f.friendId) : String(f.userId)
            )
            .filter((id) => id !== String(doc.userId))
        ),
      ];
      await leagueService.setAbsoluteFriendScores(doc.userId, friendIds, absoluteWeeklyXP);
    }
    remaining.splice(remaining.indexOf('leaderboard'), 1);
    flushed.push('leaderboard');
  }

  if (remaining.includes('seen')) {
    await recordSeenQuestions(doc.userId, questionIds);
    remaining.splice(remaining.indexOf('seen'), 1);
    flushed.push('seen');
  }

  if (remaining.includes('achievements')) {
    await enqueueJob(
      JOB_TYPES.ACHIEVEMENT_EVAL,
      {
        userId: doc.userId.toString(),
        sessionResult: {
          accuracy: doc.accuracy,
          totalQuestions: doc.receipt?.totalQuestions ?? doc.responses.length,
          totalCorrect: doc.receipt?.totalCorrect ?? doc.responses.filter((r) => r.correct).length,
          results: doc.receipt?.results || [],
        },
        context: {
          timestamp: doc.completedAt || new Date(),
          timingFlagged: Boolean(doc.receipt?.timingFlagged),
          sprintId,
        },
      },
      { idempotencyKey: `achievement_eval:${sprintId}` }
    );
    remaining.splice(remaining.indexOf('achievements'), 1);
    flushed.push('achievements');
  }

  if (remaining.includes('clearSession')) {
    await redisClient.del(`sprint:${sprintId}`).catch(() => {});
    const activeRaw = await redisClient.get(activeSprintKey(doc.userId)).catch(() => null);
    if (activeRaw) {
      try {
        const activeIds = JSON.parse(activeRaw);
        if (
          Array.isArray(activeIds) &&
          activeIds.length === questionIds.length &&
          activeIds.every((id, idx) => String(id) === String(questionIds[idx]))
        ) {
          await redisClient.del(activeSprintKey(doc.userId)).catch(() => {});
        }
      } catch {
        // Leave mismatched/corrupt key alone
      }
    }
    remaining.splice(remaining.indexOf('clearSession'), 1);
    flushed.push('clearSession');
  }

  doc.pendingEffects = remaining;
  if (remaining.length === 0) {
    doc.effectsCompletedAt = new Date();
  }
  await doc.save();

  return { flushed, remaining };
}

async function retryPendingSprintEffects(limit = 25) {
  const pending = await QuizSession.find({ 'pendingEffects.0': { $exists: true } })
    .select('sprintId')
    .limit(limit)
    .lean();
  const results = [];
  for (const row of pending) {
    if (!row.sprintId) continue;
    try {
      results.push({ sprintId: row.sprintId, ...(await flushSprintEffects(row.sprintId)) });
    } catch (err) {
      console.warn(`[SprintEffects] Retry failed for ${row.sprintId}:`, err.message);
    }
  }
  return results;
}

module.exports = {
  activeSprintKey,
  flushSprintEffects,
  retryPendingSprintEffects,
};
