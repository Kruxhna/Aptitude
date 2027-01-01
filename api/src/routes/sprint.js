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
const { getNodeQuestionFilter, getPathNodeById } = require('../config/pathTopology');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { sprintSubmitLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');
const { validateBody } = require('../middleware/validate');
const { sprintSubmitSchema, sprintHintSchema, sprintCheckSchema } = require('../validation/schemas');
const { getSeenQuestionIds, recordSeenQuestions } = require('../services/seenQuestions');
const { isNodeUnlocked } = require('../services/pathProgressService');

const VALID_SPRINT_TYPES = new Set(['quick', 'standard', 'deep']);
const VALID_MODES = new Set(['learn', 'test', 'battle']);
const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];
const SEEN_LIMIT = 100;
const RECENT_SEEN_PROTECT = 15;
const MIN_QUESTION_TIME_MS = 500;
const MAX_QUESTION_TIME_MS = 300000;
const CLOCK_SKEW_GRACE_MS = 2000;

function sanitizeSprintTiming(responses, serverElapsedMs, clientTotalTimeMs, ranked = false) {
  const safeElapsedMs = Math.max(0, Number(serverElapsedMs) || 0);
  const rawTotalMs = Number.isFinite(Number(clientTotalTimeMs)) && Number(clientTotalTimeMs) > 0
    ? Number(clientTotalTimeMs)
    : responses.reduce((sum, response) => sum + Number(response.timeMs), 0);
  const minPlausibleTotalMs = responses.length * MIN_QUESTION_TIME_MS;
  const hasSubMinimumResponse = responses.some(
    (response) => Number(response.timeMs) < MIN_QUESTION_TIME_MS
  );
  const instantRankedSubmission =
    ranked &&
    responses.length >= 2 &&
    safeElapsedMs >= CLOCK_SKEW_GRACE_MS &&
    safeElapsedMs < minPlausibleTotalMs;
  const wildlyInconsistentTotal =
    safeElapsedMs >= 5000 && rawTotalMs > 0 && rawTotalMs < safeElapsedMs * 0.25;

  if ((ranked && hasSubMinimumResponse) || instantRankedSubmission || wildlyInconsistentTotal) {
    const error = new Error('Invalid sprint timing detected');
    error.status = 400;
    error.code = 'ANTICHEAT_TIMING';
    throw error;
  }

  const clamped = responses.map((response) => ({
    ...response,
    timeMs: Math.max(
      MIN_QUESTION_TIME_MS,
      Math.min(Number(response.timeMs), MAX_QUESTION_TIME_MS)
    ),
  }));
  const sumEffectiveMs = clamped.reduce((sum, response) => sum + response.timeMs, 0);
  const effectiveTotalTimeMs = Math.max(
    sumEffectiveMs,
    Math.min(safeElapsedMs, responses.length * MAX_QUESTION_TIME_MS)
  );
  const scaledResponses = effectiveTotalTimeMs > sumEffectiveMs && sumEffectiveMs > 0
    ? clamped.map((response) => ({
        ...response,
        timeMs: Math.min(
          MAX_QUESTION_TIME_MS,
          Math.max(MIN_QUESTION_TIME_MS, response.timeMs * (effectiveTotalTimeMs / sumEffectiveMs))
        ),
      }))
    : clamped;
  const timingFlagged =
    hasSubMinimumResponse ||
    (safeElapsedMs > 0 && rawTotalMs < safeElapsedMs * 0.5);
  const severeTimingFlagged =
    hasSubMinimumResponse ||
    (safeElapsedMs > 0 && rawTotalMs < safeElapsedMs * 0.5);

  return {
    responses: scaledResponses,
    effectiveTotalTimeMs,
    rawTotalMs,
    timingFlagged,
    severeTimingFlagged,
    serverElapsedMs: safeElapsedMs,
  };
}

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
      return res.status(400).json({ error: 'Unknown path node', code: 'UNKNOWN_PATH_NODE' });
    }

    let questionCount = 10;
    if (type === 'quick') questionCount = 5;
    else if (type === 'deep') questionCount = 15;

    // 1. Fetch user (read-only elo snapshot) + per-user seen question history
    const user = await User.findById(req.userId, 'elo pathProgress').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (rawNodeId && !isNodeUnlocked(rawNodeId, user.pathProgress)) {
      return res.status(403).json({ error: 'Path node is locked', code: 'PATH_NODE_LOCKED' });
    }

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
        base.conceptId = q.conceptId || null;
      }

      return base;
    });

    const createdAt = Date.now();
    const expiresAt = new Date(createdAt + 1800 * 1000).toISOString();
    const questionSnapshots = questions.map((q) => ({
      _id: q._id.toString(),
      id: q._id.toString(),
      itemId: q.itemId || q._id.toString(),
      revision: q.revision ?? 1,
      text: q.text,
      type: q.type,
      skill: q.skill,
      conceptId: q.conceptId || null,
      difficulty: q.difficulty,
      options: Array.isArray(q.options) ? [...q.options] : [],
      imageOptions: Array.isArray(q.imageOptions) ? [...q.imageOptions] : [],
      imagePath: q.imagePath || null,
      correctOptionIndex: q.correctOptionIndex,
      correctImageIndex: q.correctImageIndex,
      correctAnswer: q.correctAnswer,
      tolerance: q.tolerance,
      explanation: q.explanation || '',
      strategyTip: q.strategyTip || null,
      wrongAnswerExplanations: q.wrongAnswerExplanations
        ? toPlainExplanations(q.wrongAnswerExplanations)
        : null,
      hintLevels: q.hintLevels || null,
      parTimeSeconds: q.parTimeSeconds || 30,
    }));

    const sprintId = `sprint_${req.userId}_${createdAt}`;
    const sessionData = {
      userId: req.userId.toString(),
      questionIds: questionSnapshots.map((q) => q._id),
      questionSnapshots,
      sprintType: type,
      mode,
      nodeId: rawNodeId,
      skillFilter: nodeFilter?.skill || null,
      conceptId: nodeFilter?.conceptId || null,
      topic: nodeFilter?.topic || null,
      createdAt,
      expiresAt,
    };

    // Store in Redis (30-minute expiry)
    await redisClient.set(`sprint:${sprintId}`, JSON.stringify(sessionData), 'EX', 1800);
    await redisClient.set(activeSprintKey(req.userId), JSON.stringify(sessionData.questionIds), 'EX', 1800);

    res.json({
      sprintId,
      type,
      mode,
      timerEnabled: Boolean(modeConfig.timerEnabled),
      expiresAt,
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
  validateBody(sprintSubmitSchema),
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
      const sessionQuestionIds = new Set(sessionData.questionIds || []);
      if (responses.some((r) => !sessionQuestionIds.has(r.questionId))) {
        return res.status(400).json({ error: 'Responses contain questions not in this sprint session' });
      }
      if (new Set(responses.map((response) => response.questionId)).size !== responses.length) {
        return res.status(400).json({ error: 'Duplicate question IDs are not allowed' });
      }
      if (
        responses.length !== sessionQuestionIds.size ||
        responses.some((response) => !sessionQuestionIds.has(response.questionId))
      ) {
        return res.status(400).json({
          error: sessionData.nodeId
            ? 'All questions in a path sprint session must be submitted'
            : 'All questions in a sprint session must be submitted',
          code: sessionData.nodeId ? 'INCOMPLETE_PATH_SUBMISSION' : 'INCOMPLETE_SPRINT_SUBMISSION',
        });
      }

      const serverElapsedMs = Math.max(0, Date.now() - Number(sessionData.createdAt || Date.now()));
      const timing = sanitizeSprintTiming(
        responses,
        serverElapsedMs,
        req.body.timeTotalMs,
        mode === 'test' || mode === 'battle'
      );

      // 2. Fetch user
      const user = await User.findById(req.userId);
      if (!user) return res.status(404).json({ error: 'User not found' });

      if (sessionData.nodeId && !getPathNodeById(sessionData.nodeId)) {
        const error = new Error('Unknown path node');
        error.status = 400;
        error.code = 'UNKNOWN_PATH_NODE';
        return next(error);
      }
      if (sessionData.nodeId && !isNodeUnlocked(sessionData.nodeId, user.pathProgress)) {
        const error = new Error('Path node is locked');
        error.status = 403;
        error.code = 'PATH_NODE_LOCKED';
        return next(error);
      }

      // 3. Grade against stored issued snapshots (fall back to DB only for legacy sessions)
      const questionIds = responses.map((r) => r.questionId);
      const questionMap = {};
      if (Array.isArray(sessionData.questionSnapshots) && sessionData.questionSnapshots.length === sessionQuestionIds.size) {
        sessionData.questionSnapshots.forEach((snap) => {
          questionMap[String(snap._id || snap.id)] = snap;
        });
      } else {
        const questions = await Question.find({ _id: { $in: questionIds } }).lean();
        if (questions.length !== sessionQuestionIds.size) {
          return res.status(400).json({ error: 'One or more sprint questions are no longer available' });
        }
        questions.forEach((q) => {
          questionMap[q._id.toString()] = q;
        });
      }

      const results = [];
      const formattedResponses = [];
      const bulkOps = [];

      for (let responseIndex = 0; responseIndex < responses.length; responseIndex += 1) {
        const r = responses[responseIndex];
        const q = questionMap[r.questionId];
        if (!q) continue;

        const answer = r.answer !== undefined ? r.answer : r.selectedAnswer;
        const timeMs = timing.responses[responseIndex].timeMs;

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
         if (!timing.severeTimingFlagged) {
           baseXp = Number.isFinite(Number(engineResponse.xpEarned))
             ? Number(engineResponse.xpEarned)
             : baseXp;
         }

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

      const totalQuestionsBeforeSpeed = results.length;
      const averageTimeMs = totalQuestionsBeforeSpeed > 0
        ? timing.responses.reduce((sum, response) => sum + response.timeMs, 0) / totalQuestionsBeforeSpeed
        : 0;
      const speedBonusXp = !timing.timingFlagged &&
        accuracyForSpeed(results) &&
        totalQuestionsBeforeSpeed >= 5 &&
        averageTimeMs < 12000
        ? Math.max(1, Math.round(baseXp * 0.1))
        : 0;
      const xpEarned = Math.round(baseXp * xpMultiplier) + speedBonusXp;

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
      const timeTotalMs = timing.effectiveTotalTimeMs;

      // Path Node Progress Update
      const rawNodeId = sessionData.nodeId ?? null;
      const activeNodeId =
        rawNodeId !== null && rawNodeId !== undefined && rawNodeId !== ''
          ? String(rawNodeId)
          : null;
      await user.save();

      let pathProgressUpdate = null;
      if (activeNodeId && accuracy >= 0.5) {
        const { recordVerifiedNodeCompletion } = require('../services/pathProgressService');
        pathProgressUpdate = await recordVerifiedNodeCompletion({
          userId: req.userId,
          nodeId: activeNodeId,
          accuracy,
          xpEarned,
          sessionId: sprintId,
        });
      }

      // 7. Async Evaluation Pipeline via BullMQ Queue (Phase 0/2 Architecture)
      enqueueJob(
        JOB_TYPES.ACHIEVEMENT_EVAL,
        {
          userId: user._id.toString(),
          sessionResult: {
            accuracy,
            totalQuestions,
            totalCorrect,
            results,
          },
          context: {
            timestamp: new Date(),
            timingFlagged: timing.timingFlagged,
            sprintId,
          },
        },
        { idempotencyKey: `achievement_eval:${sprintId}` }
      );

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
      await redisClient.del(`sprint:${sprintId}`);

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
        timingFlagged: timing.timingFlagged,
        speedBonusXp,
        effectiveTotalTimeMs: timing.effectiveTotalTimeMs,
        pathProgressUpdate,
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

function pickEliminatedOptions(question) {
  if (!question || (question.type !== 'mcq' && question.type !== 'spatial')) {
    return { eliminatedOptionIndexes: [], eliminatedOptions: [] };
  }
  const list = question.type === 'spatial' ? question.imageOptions : question.options;
  if (!Array.isArray(list) || list.length < 3) {
    return { eliminatedOptionIndexes: [], eliminatedOptions: [] };
  }
  const correctIdx =
    question.type === 'spatial'
      ? Number(question.correctImageIndex)
      : Number(question.correctOptionIndex);
  const wrongIndexes = [];
  for (let i = 0; i < list.length; i += 1) {
    if (Number.isInteger(correctIdx) ? i !== correctIdx : list[i] !== question.correctAnswer) {
      wrongIndexes.push(i);
    }
  }
  const eliminatedOptionIndexes = wrongIndexes.slice(0, 2);
  const eliminatedOptions = eliminatedOptionIndexes.map((idx) => list[idx]);
  return { eliminatedOptionIndexes, eliminatedOptions };
}

/**
 * POST /api/sprint/hint
 * Returns progressive hint text (levels 1-3) and safe 50/50 eliminations
 * for a question belonging to an active sprint session.
 * - Ranked (test) mode atomically consumes 1 hint_pack_5 unit per request.
 * - Learn mode is free and never mutates inventory or gems.
 * - Never returns correctAnswer / correctOptionIndex / correctImageIndex.
 */
router.post(
  '/api/sprint/hint',
  validateBody(sprintHintSchema),
  requireIdempotency(86400),
  async (req, res, next) => {
    try {
      const { sprintId, questionId, level } = req.body;

      const sessionDataStr = await redisClient.get(`sprint:${sprintId}`);
      if (!sessionDataStr) {
        return res.status(409).json({ error: 'Sprint session expired or already submitted' });
      }
      const sessionData = JSON.parse(sessionDataStr);
      if (sessionData.userId !== req.userId.toString()) {
        return res.status(403).json({ error: 'Unauthorized sprint session' });
      }

      const sessionQuestionIds = new Set(sessionData.questionIds || []);
      if (!sessionQuestionIds.has(questionId)) {
        return res.status(400).json({ error: 'Question does not belong to this sprint session' });
      }

      const question = await Question.findById(questionId).lean();
      if (!question) {
        return res.status(404).json({ error: 'Question not found' });
      }

      const mode = VALID_MODES.has(sessionData.mode) ? sessionData.mode : 'test';
      const modeConfig = getSprintModeConfig(mode);
      if (!modeConfig.includeHints) {
        return res.status(403).json({ error: 'Hints are disabled in this mode', code: 'HINTS_DISABLED' });
      }

      let charged = false;
      let hintsRemaining = null;

      if (modeConfig.chargeHintPack) {
        const updatedUser = await User.findOneAndUpdate(
          {
            _id: req.userId,
            inventory: { $elemMatch: { itemId: 'hint_pack_5', quantity: { $gte: 1 } } },
          },
          { $inc: { 'inventory.$.quantity': -1 } },
          { new: true }
        );

        if (!updatedUser) {
          const exists = await User.exists({ _id: req.userId });
          if (!exists) return res.status(404).json({ error: 'User not found' });
          return res.status(400).json({
            error: 'No hint packs remaining. Purchase a Hint Pack in the Shop.',
            code: 'NO_HINT_PACKS',
            hintsRemaining: 0,
          });
        }

        charged = true;
        const packEntry = (updatedUser.inventory || []).find((i) => i.itemId === 'hint_pack_5');
        hintsRemaining = Math.max(0, Number(packEntry?.quantity) || 0);
      } else {
        const user = await User.findById(req.userId, 'inventory').lean();
        const packEntry = (user?.inventory || []).find((i) => i.itemId === 'hint_pack_5');
        hintsRemaining = Math.max(0, Number(packEntry?.quantity) || 0);
      }

      const levelKey = `level${level}`;
      const hint =
        question.hintLevels?.[levelKey] ||
        (level === 1 ? question.strategyTip : null) ||
        'Eliminate distractors that contradict the core premise.';
      const {
        eliminatedOptionIndexes,
        eliminatedOptions,
      } = level === 3
        ? pickEliminatedOptions(question)
        : { eliminatedOptionIndexes: [], eliminatedOptions: [] };

      res.json({
        sprintId,
        questionId,
        mode,
        level,
        hint,
        charged,
        hintsRemaining,
        eliminatedOptionIndexes,
        eliminatedOptions,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/sprint/check
 * Learn-only verification endpoint. Grades a single response against the
 * stored session snapshot without mutating XP, Elo, streaks, or counters.
 */
router.post(
  '/api/sprint/check',
  validateBody(sprintCheckSchema),
  async (req, res, next) => {
    try {
      const { sprintId, questionId, answer } = req.body;

      const sessionDataStr = await redisClient.get(`sprint:${sprintId}`);
      if (!sessionDataStr) {
        return res.status(409).json({ error: 'Sprint session expired or already submitted' });
      }
      const sessionData = JSON.parse(sessionDataStr);
      if (sessionData.userId !== req.userId.toString()) {
        return res.status(403).json({ error: 'Unauthorized sprint session' });
      }

      const mode = VALID_MODES.has(sessionData.mode) ? sessionData.mode : 'test';
      if (mode !== 'learn') {
        return res.status(403).json({
          error: 'Instant answer checks are only available in Learn mode',
          code: 'CHECK_DISABLED_IN_MODE',
        });
      }

      const sessionQuestionIds = new Set(sessionData.questionIds || []);
      if (!sessionQuestionIds.has(questionId)) {
        return res.status(400).json({ error: 'Question does not belong to this sprint session' });
      }

      let snapshot = Array.isArray(sessionData.questionSnapshots)
        ? sessionData.questionSnapshots.find((q) => String(q._id || q.id) === questionId)
        : null;
      if (!snapshot) {
        snapshot = await Question.findById(questionId).lean();
      }
      if (!snapshot) {
        return res.status(404).json({ error: 'Question snapshot not found' });
      }

      const { correct, correctAnswer } = scoreAnswer(snapshot, answer);
      const plainWrong = snapshot.wrongAnswerExplanations
        ? toPlainExplanations(snapshot.wrongAnswerExplanations)
        : null;
      const wrongAnswerExplanation =
        !correct && plainWrong && answer !== null && answer !== undefined
          ? plainWrong[String(answer)] || undefined
          : undefined;

      res.json({
        correct,
        correctAnswer,
        explanation: snapshot.explanation || '',
        ...(wrongAnswerExplanation ? { wrongAnswerExplanation } : {}),
      });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
module.exports.MIN_QUESTION_TIME_MS = MIN_QUESTION_TIME_MS;
module.exports.MAX_QUESTION_TIME_MS = MAX_QUESTION_TIME_MS;
module.exports.CLOCK_SKEW_GRACE_MS = CLOCK_SKEW_GRACE_MS;
module.exports.sanitizeSprintTiming = sanitizeSprintTiming;

function accuracyForSpeed(results) {
  return results.length > 0 && results.every((result) => result.correct);
}
