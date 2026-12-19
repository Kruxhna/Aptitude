const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { User, Question, QuizSession, Friend } = require('../models');
const engineClient = require('../services/engineClient');
const redisClient = require('../config/redis');
const { scoreAnswer } = require('../utils/scorer');
const gamification = require('../services/gamification');
const leagueService = require('../services/leagueService');
const { creditGems } = require('../services/economyService');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getNodeQuestionFilter } = require('../config/pathTopology');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { sprintSubmitLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');
const { getSeenQuestionIds, recordSeenQuestions } = require('../services/seenQuestions');

const VALID_SPRINT_TYPES = new Set(['quick', 'standard', 'deep']);
const VALID_MODES = new Set(['learn', 'test', 'battle']);
const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];
const SEEN_LIMIT = 100;
const RECENT_SEEN_PROTECT = 15;

function activeSprintKey(userId) {
  return `active_sprint:${userId}`;
}

function toValidObjectIds(ids = []) {
  return ids
    .map((id) => String(id || '').trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));
}

function normalizeRatings(raw = {}) {
  const out = {};
  for (const skill of SKILL_KEYS) {
    const val = Number(raw?.[skill]);
    out[skill] = Number.isFinite(val) ? val : 1000;
  }
  return out;
}

function toPlainExplanations(raw) {
  if (!raw) return null;
  return raw instanceof Map ? Object.fromEntries(raw) : raw;
}

/**
 * Compute Gem reward for a completed sprint from the declarative mode config.
 * - Learn mode: awardsGems=false -> 0
 * - Ranked test mode: gemRewardPerStreak * current daily streak
 * - Battle mode win rewards are handled by battleEngine (BATTLE_WIN); no
 *   per-streak completion reward is configured here.
 */
function computeGemsEarned(modeConfig, streakCount) {
  if (!modeConfig || !modeConfig.awardsGems) return 0;

  const perStreak = Number(modeConfig.gemRewardPerStreak);
  if (Number.isFinite(perStreak) && perStreak > 0) {
    const safeStreak = Math.max(0, Math.floor(Number(streakCount) || 0));
    const reward = perStreak * safeStreak;
    return Number.isFinite(reward) && reward > 0 ? Math.floor(reward) : 0;
  }

  const baseReward = Number(modeConfig.gemCompletionReward ?? modeConfig.baseGemReward ?? 0);
  if (Number.isFinite(baseReward) && baseReward > 0) {
    return Math.floor(baseReward);
  }

  return 0;
}

function orderByIds(docs, orderedIds) {
  const indexMap = new Map(orderedIds.map((id, idx) => [String(id), idx]));
  return [...docs].sort(
    (a, b) => (indexMap.get(String(a._id)) ?? 0) - (indexMap.get(String(b._id)) ?? 0)
  );
}

/**
 * Shared 5-tier graceful exhaustion selector for MongoDB fallback queries:
 *   Tier 1: Exact scope + ELO band, excluding all seen IDs
 *   Tier 2: Exact scope (all ELOs), excluding all seen IDs
 *   Tier 3: Broader scope (same skill or active), excluding all seen IDs
 *   Tier 4: Recycle oldest-seen first (protects recent seen window while avoiding empty pools)
 *   Tier 5: Last resort (exclude only current-sprint selections so requests never return [])
 */
async function fillQuestionsWithGracefulExhaustion({
  targetCount,
  existingQuestions = [],
  seenIds = [],
  activeIds = [],
  nodeFilter = null,
  userElo = {},
}) {
  const selected = [...existingQuestions];
  const currentSelectedIds = () => new Set(selected.map((q) => String(q._id)));

  let scopes;
  if (nodeFilter) {
    const topicValues = [...new Set([nodeFilter.conceptId, nodeFilter.topic].filter(Boolean))];
    const rating = Number(userElo?.[nodeFilter.skill]) || 1000;
    scopes = [];
    if (topicValues.length > 0) {
      const topicOr = {
        $or: [{ conceptId: { $in: topicValues } }, { topic: { $in: topicValues } }],
      };
      scopes.push({
        active: true,
        skill: nodeFilter.skill,
        ...topicOr,
        difficulty: { $gte: rating - 300, $lte: rating + 300 },
      });
      scopes.push({
        active: true,
        skill: nodeFilter.skill,
        ...topicOr,
      });
    }
    scopes.push({ active: true, skill: nodeFilter.skill });
  } else {
    const ratings = SKILL_KEYS.map((s) => Number(userElo?.[s]) || 1000);
    const avgRating = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    scopes = [
      { active: true, difficulty: { $gte: avgRating - 300, $lte: avgRating + 300 } },
      { active: true },
    ];
  }

  const orderedExcludes = [...new Set([...activeIds, ...seenIds].map(String).filter(Boolean))];

  const appendFromScope = async (scope, excludeStringIds) => {
    if (selected.length >= targetCount) return;
    const mergedExclude = [...new Set([...currentSelectedIds(), ...excludeStringIds])];
    const ninOids = toValidObjectIds(mergedExclude);
    const match = ninOids.length > 0 ? { ...scope, _id: { $nin: ninOids } } : { ...scope };
    const picked = await Question.aggregate([
      { $match: match },
      { $sample: { size: targetCount - selected.length } },
    ]);
    selected.push(...picked);
  };

  // Tiers 1-3: Exclude all seen/active IDs across ordered scopes
  for (const scope of scopes) {
    await appendFromScope(scope, orderedExcludes);
  }

  // Tier 4: Recycle oldest-seen first strictly within each scope priority (exact topic before same skill)
  if (selected.length < targetCount && orderedExcludes.length > 0) {
    const recentProtected = orderedExcludes.slice(0, RECENT_SEEN_PROTECT);
    const oldestFirstOids = toValidObjectIds([...orderedExcludes].reverse());

    for (const scope of scopes) {
      if (selected.length >= targetCount) break;
      if (orderedExcludes.length > RECENT_SEEN_PROTECT) {
        await appendFromScope(scope, recentProtected);
      }
      if (selected.length < targetCount && oldestFirstOids.length > 0) {
        const docs = await Question.find({
          ...scope,
          _id: { $in: oldestFirstOids },
        }).lean();
        const byId = new Map(docs.map((d) => [String(d._id), d]));
        const already = currentSelectedIds();
        for (const oid of oldestFirstOids) {
          if (selected.length >= targetCount) break;
          const idStr = oid.toString();
          const doc = byId.get(idStr);
          if (doc && !already.has(idStr)) {
            selected.push(doc);
            already.add(idStr);
          }
        }
      }
    }
  }

  // Tier 5: Last resort fallback
  if (selected.length < targetCount) {
    await appendFromScope(scopes[scopes.length - 1], activeIds);
  }
  if (selected.length === 0 || (!nodeFilter && selected.length < targetCount)) {
    await appendFromScope({ active: true }, activeIds);
  }
  if (selected.length === 0 && nodeFilter) {
    console.warn(
      `[Sprint] Zero active questions found for skill="${nodeFilter.skill}" (nodeId="${nodeFilter.nodeId}"); falling back to general pool.`
    );
    await appendFromScope({ active: true }, []);
  } else if (nodeFilter && selected.length < targetCount) {
    console.warn(
      `[Sprint] Sparse pool for skill="${nodeFilter.skill}" (nodeId="${nodeFilter.nodeId}"): returned ${selected.length}/${targetCount} same-skill questions.`
    );
  }

  return selected;
}

/**
 * GET /api/sprint
 * Generate a new sprint of questions for the current user.
 */
router.get('/api/sprint', async (req, res, next) => {
  try {
    const type = VALID_SPRINT_TYPES.has(req.query.type) ? req.query.type : 'standard';
    const mode = VALID_MODES.has(req.query.mode) ? req.query.mode : 'test';
    const modeConfig = getSprintModeConfig(mode);
    const rawNodeId =
      typeof req.query.nodeId === 'string' && req.query.nodeId.trim()
        ? req.query.nodeId.trim()
        : null;
    const nodeFilter = rawNodeId ? getNodeQuestionFilter(rawNodeId) : null;
    if (rawNodeId && !nodeFilter) {
      console.warn(`[Sprint] Unknown nodeId "${rawNodeId}", falling back to general sprint`);
    }

    let questionCount = 10;
    if (type === 'quick') questionCount = 5;
    else if (type === 'deep') questionCount = 15;

    // 1. Fetch user (read-only elo snapshot) + per-user seen question history
    const user = await User.findById(req.userId, 'elo').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const recentSeenIds = await getSeenQuestionIds(req.userId, { limit: SEEN_LIMIT });
    let activeSprintIds = [];
    try {
      const rawActive = await redisClient.get(activeSprintKey(req.userId));
      if (rawActive) {
        const parsed = JSON.parse(rawActive);
        if (Array.isArray(parsed)) activeSprintIds = parsed.map(String);
      }
    } catch (_) {
      activeSprintIds = [];
    }
    const seenQuestionIds = [
      ...new Set([...activeSprintIds, ...recentSeenIds].map(String).filter(Boolean)),
    ].slice(0, SEEN_LIMIT);

    // 2. Call adaptive engine if in ELO-tracked mode, then run graceful fallback as needed
    let questions = [];

    if (modeConfig.updateElo) {
      const engineOptions = nodeFilter
        ? {
            skillFilter: nodeFilter.skill,
            conceptId: nodeFilter.conceptId,
            topic: nodeFilter.topic,
          }
        : {};
      if (seenQuestionIds.length > 0) {
        engineOptions.seenQuestionIds = seenQuestionIds;
      }

      const engineResponse = await engineClient.calculateNext(
        req.userId.toString(),
        user.elo,
        questionCount,
        Object.keys(engineOptions).length > 0 ? engineOptions : undefined
      );

      if (engineResponse.questionIds && engineResponse.questionIds.length > 0) {
        const fetched = await Question.find({ _id: { $in: engineResponse.questionIds } }).lean();
        questions = orderByIds(fetched, engineResponse.questionIds);
      }
    }

    if (questions.length < questionCount) {
      questions = await fillQuestionsWithGracefulExhaustion({
        targetCount: questionCount,
        existingQuestions: questions,
        seenIds: recentSeenIds,
        activeIds: activeSprintIds,
        nodeFilter,
        userElo: user.elo,
      });
    }

    // 3. Shape question payload based on mode configuration
    const shapedQuestions = questions.map((q) => {
      const base = {
        _id: q._id,
        id: q._id,
        text: q.text,
        type: q.type,
        skill: q.skill,
        difficulty: q.difficulty,
        options: q.options,
        imageOptions: q.imageOptions,
        imagePath: q.imagePath,
        parTimeSeconds: q.parTimeSeconds || 30,
      };

      if (modeConfig.includeScaffolding) {
        base.strategyTip = q.strategyTip || null;
        base.tipDuration = q.tipDuration || 3;
        base.tipAnimation = q.tipAnimation || 'springIn';
        base.hintLevels = q.hintLevels || null;
        base.wrongAnswerExplanations = toPlainExplanations(q.wrongAnswerExplanations);
        base.conceptId = q.conceptId || null;
      }

      return base;
    });

    const sprintId = `sprint_${req.userId}_${Date.now()}`;
    const sessionData = {
      userId: req.userId.toString(),
      questionIds: questions.map((q) => q._id.toString()),
      sprintType: type,
      mode,
      nodeId: rawNodeId,
      skillFilter: nodeFilter?.skill || null,
      conceptId: nodeFilter?.conceptId || null,
      topic: nodeFilter?.topic || null,
      createdAt: Date.now(),
    };

    // Store in Redis (30-minute expiry)
    await redisClient.set(`sprint:${sprintId}`, JSON.stringify(sessionData), 'EX', 1800);
    await redisClient.set(activeSprintKey(req.userId), JSON.stringify(sessionData.questionIds), 'EX', 1800);

    res.json({
      sprintId,
      type,
      mode,
      questionCount: shapedQuestions.length,
      questions: shapedQuestions,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sprint/submit
 * Submit sprint responses and evaluate stats, XP, streaks, and async achievements.
 */
router.post(
  '/api/sprint/submit',
  sprintSubmitLimiter,
  requireIdempotency(86400),
  async (req, res, next) => {
    try {
      const { sprintId, responses } = req.body;

      if (!sprintId) return res.status(400).json({ error: 'Missing sprintId' });
      if (!responses || !Array.isArray(responses) || responses.length === 0) {
        return res.status(400).json({ error: 'Invalid or empty responses array' });
      }

      // 1. Verify Redis session
      const sessionDataStr = await redisClient.get(`sprint:${sprintId}`);
      if (!sessionDataStr) {
        return res.status(409).json({ error: 'Sprint session expired or already submitted' });
      }
      await redisClient.del(`sprint:${sprintId}`);

      const sessionData = JSON.parse(sessionDataStr);
      if (sessionData.userId !== req.userId.toString()) {
        return res.status(403).json({ error: 'Unauthorized sprint session' });
      }

      const rawMode = sessionData.mode || req.body.mode;
      const mode = VALID_MODES.has(rawMode) ? rawMode : 'test';
      const sprintType = VALID_SPRINT_TYPES.has(sessionData.sprintType)
        ? sessionData.sprintType
        : 'standard';
      const modeConfig = getSprintModeConfig(mode);

      // Verify responses only contain questions from this sprint
      const sessionQuestionIds = new Set(sessionData.questionIds);
      if (responses.some((r) => !sessionQuestionIds.has(r.questionId))) {
        return res.status(400).json({ error: 'Responses contain questions not in this sprint session' });
      }

      // 2. Fetch user
      const user = await User.findById(req.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      // 3. Fetch questions, score answers
      const questionIds = responses.map((r) => r.questionId);
      const questions = await Question.find({ _id: { $in: questionIds } }).lean();
      const questionMap = {};
      questions.forEach((q) => {
        questionMap[q._id.toString()] = q;
      });

      const results = [];
      const formattedResponses = [];
      const bulkOps = [];

      for (const r of responses) {
        const q = questionMap[r.questionId];
        if (!q) continue;

        const answer = r.answer !== undefined ? r.answer : r.selectedAnswer;
        const rawTimeMs = Number(r.timeMs ?? r.responseTimeMs);
        const timeMs = Number.isFinite(rawTimeMs) && rawTimeMs >= 0 ? rawTimeMs : 0;

        const { correct, correctAnswer } = scoreAnswer(q, answer);

        results.push({
          questionId: r.questionId,
          correct,
          userAnswer: answer,
          correctAnswer,
          explanation: q.explanation,
          timeMs,
          skill: q.skill,
          strategyTip: modeConfig.includeScaffolding ? q.strategyTip || null : undefined,
          wrongAnswerExplanations:
            modeConfig.includeScaffolding && !correct && q.wrongAnswerExplanations
              ? toPlainExplanations(q.wrongAnswerExplanations)
              : undefined,
        });

        formattedResponses.push({
          questionId: r.questionId,
          skill: q.skill,
          questionDifficulty: q.difficulty,
          answer,
          correct,
          timeMs,
        });

        bulkOps.push({
          updateOne: {
            filter: { _id: q._id },
            update: { $inc: { timesAnswered: 1, timesCorrect: correct ? 1 : 0 } },
          },
        });
      }

      if (bulkOps.length > 0) await Question.bulkWrite(bulkOps);

      // 4. ELO Rating Calculation
      const eloSnapshot = user.elo?.toObject ? user.elo.toObject() : user.elo;
      const eloBefore = normalizeRatings(eloSnapshot);
      let eloAfter = { ...eloBefore };
      const eloDeltas = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
      let baseXp = results.filter((r) => r.correct).length * 15;

      if (modeConfig.updateElo) {
        const engineResponse = await engineClient.updateRating(
          req.userId.toString(),
          formattedResponses,
          eloBefore,
          0
        );

        const rawRatings = engineResponse.newRatings?.ratings || engineResponse.newRatings;
        eloAfter = rawRatings ? normalizeRatings(rawRatings) : { ...eloBefore };
        baseXp = Number.isFinite(Number(engineResponse.xpEarned))
          ? Number(engineResponse.xpEarned)
          : baseXp;

        for (const skill of SKILL_KEYS) {
          eloDeltas[skill] = Math.round(eloAfter[skill] - eloBefore[skill]);
        }

        user.elo = eloAfter;
      }

      // 5. XP Calculation with Boosts
      let xpMultiplier = modeConfig.xpMultiplier;

      // Check active double XP boosts
      const now = new Date();
      const hasDoubleXp = (user.activeBoosts || []).some(
        (b) => b.boostType === 'DOUBLE_XP' && new Date(b.expiresAt) > now
      );
      if (hasDoubleXp) {
        xpMultiplier *= 2.0;
      }

      const xpEarned = Math.round(baseXp * xpMultiplier);

      // Streak Updates
      const streakUpdates = gamification.calculateStreakUpdates(user);
      user.streak.current = streakUpdates['streak.current'];
      user.streak.freezesAvailable = streakUpdates['streak.freezesAvailable'];
      user.streak.lastCompletedUTCDate = streakUpdates['streak.lastCompletedUTCDate'];

      user.xpTotal = (user.xpTotal || 0) + xpEarned;
      user.weeklyXP = (user.weeklyXP || 0) + xpEarned;

      // Ranked Sprint Gem reward (never affects xpTotal)
      const streakCount = Math.max(0, Math.floor(Number(user.streak.current) || 0));
      const gemsEarned = computeGemsEarned(modeConfig, streakCount);

      // Leaderboard Updates (Unified source of truth via leagueService)
      const tier = user.currentLeague || 'Bronze';
      const leagueId = tier;
      await leagueService.updateLeagueZSET(req.userId, tier, xpEarned);

      const friendships = await Friend.find({
        status: 'accepted',
        $or: [{ userId: req.userId }, { friendId: req.userId }],
      }).lean();

      const friendIds = [
        ...new Set(
          friendships
            .map((f) =>
              String(f.userId) === String(req.userId)
                ? String(f.friendId)
                : String(f.userId)
            )
            .filter((id) => id !== String(req.userId))
        ),
      ];

      await leagueService.updateFriendLeaderboards(req.userId, friendIds, xpEarned);

      // 6. Summary metrics
      const totalQuestions = results.length;
      const totalCorrect = results.filter((r) => r.correct).length;
      const accuracy = totalQuestions > 0 ? totalCorrect / totalQuestions : 0;
      const computedTimeTotalMs = formattedResponses.reduce((acc, r) => acc + r.timeMs, 0);
      const bodyTimeTotalMs = Number(req.body.timeTotalMs);
      const timeTotalMs =
        Number.isFinite(bodyTimeTotalMs) && bodyTimeTotalMs > 0
          ? bodyTimeTotalMs
          : computedTimeTotalMs > 0
            ? computedTimeTotalMs
            : Number.isFinite(bodyTimeTotalMs) && bodyTimeTotalMs >= 0
              ? bodyTimeTotalMs
              : 0;

      // Path Node Progress Update
      const rawNodeId = sessionData.nodeId ?? req.body.nodeId ?? null;
      const activeNodeId =
        rawNodeId !== null && rawNodeId !== undefined && rawNodeId !== ''
          ? String(rawNodeId)
          : null;
      if (activeNodeId) {
        if (!user.pathProgress) user.pathProgress = [];
        const nodeState = accuracy >= 0.9 ? 'PERFECT' : 'COMPLETED';
        const existingIdx = user.pathProgress.findIndex((p) => p.nodeId === activeNodeId);

        if (existingIdx >= 0) {
          user.pathProgress[existingIdx].accuracy = Math.max(user.pathProgress[existingIdx].accuracy || 0, accuracy);
          if (nodeState === 'PERFECT') user.pathProgress[existingIdx].state = 'PERFECT';
          user.pathProgress[existingIdx].completedAt = new Date();
          user.pathProgress[existingIdx].timesCompleted = (user.pathProgress[existingIdx].timesCompleted || 1) + 1;
        } else {
          user.pathProgress.push({
            nodeId: activeNodeId,
            state: nodeState,
            accuracy,
            completedAt: new Date(),
            timesCompleted: 1,
          });
        }
      }

      await user.save();

      // 7. Async Evaluation Pipeline via BullMQ Queue (Phase 0/2 Architecture)
      enqueueJob(JOB_TYPES.ACHIEVEMENT_EVAL, {
        userId: user._id.toString(),
        sessionResult: {
          accuracy,
          totalQuestions,
          totalCorrect,
          results,
        },
        context: {
          timestamp: new Date(),
        },
      });

      // Save Quiz Session Document
      const quizSession = await QuizSession.create({
        userId: req.userId,
        sprintType,
        mode,
        nodeId: activeNodeId,
        responses: formattedResponses.map((r) => ({
          questionId: r.questionId,
          answer: r.answer,
          correct: r.correct,
          timeMs: r.timeMs,
        })),
        totalTimeMs: timeTotalMs,
        ratingsAfter: eloAfter,
        accuracy,
        xpEarned,
        completedAt: new Date(),
      });

      // Credit ranked sprint Gem rewards with audit logging
      let totalGems = user.gems || 0;
      if (gemsEarned > 0) {
        const { user: creditedUser } = await creditGems({
          userId: req.userId,
          amount: gemsEarned,
          reason: 'SPRINT_REWARD',
          metadata: {
            sessionId: quizSession._id,
            mode,
            sprintType,
            streakCount,
          },
        });
        totalGems = creditedUser.gems;
      }

      await redisClient.del(activeSprintKey(req.userId)).catch(() => {});
      await recordSeenQuestions(
        req.userId,
        formattedResponses.map((r) => r.questionId)
      );

      res.json({
        message: 'Sprint evaluated successfully',
        mode,
        accuracy,
        totalCorrect,
        totalQuestions,
        xpEarned,
        xpMultiplier,
        xpTotal: user.xpTotal,
        gemsEarned,
        gems: totalGems,
        totalGems,
        streak: {
          current: user.streak.current,
          currentStreak: user.streak.current,
          freezesAvailable: user.streak.freezesAvailable,
          freezeUsed: streakUpdates.freezeUsed,
        },
        leagueId,
        eloBefore,
        eloAfter,
        eloDeltas,
        ratingDeltas: eloDeltas,
        results,
      });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
