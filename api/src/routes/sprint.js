const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { User, Question, QuizSession, Friend, ReviewItem } = require('../models');
const engineClient = require('../services/engineClient');
const redisClient = require('../config/redis');
const { scoreAnswer } = require('../utils/scorer');
const gamification = require('../services/gamification');
const leagueService = require('../services/leagueService');
const { creditGems } = require('../services/economyService');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getNodeQuestionFilter, getPathNodeById } = require('../config/pathTopology');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { commitSprint } = require('../services/commitSprint');
const { sprintSubmitLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');
const { validateBody } = require('../middleware/validate');
const { sprintSubmitSchema, sprintHintSchema, sprintCheckSchema } = require('../validation/schemas');
const { getSeenQuestionIds, recordSeenQuestions } = require('../services/seenQuestions');
const {
  ALL_SKILLS,
  isNodeUnlocked,
  loadActiveInventory,
  getLessonAvailability,
} = require('../services/pathProgressService');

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
        timeMs: Math.round(
          Math.min(
            MAX_QUESTION_TIME_MS,
            Math.max(MIN_QUESTION_TIME_MS, response.timeMs * (effectiveTotalTimeMs / sumEffectiveMs))
          )
        ),
      }))
    : clamped.map((response) => ({
        ...response,
        timeMs: Math.round(response.timeMs),
      }));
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
  reportedIds = [],
  nodeFilter = null,
  userElo = {},
}) {
  const selected = [...existingQuestions];
  const currentSelectedIds = () => new Set(selected.map((q) => String(q._id)));
  const hardExcludes = [...new Set(reportedIds.map(String).filter(Boolean))];

  let scopes;
  const isMixedNode = nodeFilter?.conceptId === 'gate-mastery-sprint';
  if (nodeFilter && !isMixedNode) {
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
  } else {
    const ratings = SKILL_KEYS.map((s) => Number(userElo?.[s]) || 1000);
    const avgRating = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    scopes = [
      { active: true, difficulty: { $gte: avgRating - 300, $lte: avgRating + 300 } },
      { active: true },
    ];
  }

  const orderedExcludes = [...new Set([...hardExcludes, ...activeIds, ...seenIds].map(String).filter(Boolean))];

  const appendFromScope = async (scope, excludeStringIds, maxAdd = targetCount - selected.length) => {
    if (selected.length >= targetCount || maxAdd <= 0) return;
    const mergedExclude = [...new Set([...currentSelectedIds(), ...hardExcludes, ...excludeStringIds])];
    const ninOids = toValidObjectIds(mergedExclude);
    const match = ninOids.length > 0 ? { ...scope, _id: { $nin: ninOids } } : { ...scope };
    const picked = await Question.aggregate([
      { $match: match },
      { $sample: { size: maxAdd } },
    ]);
    selected.push(...picked);
  };

  // For mixed sprints (free or final challenge), ensure at least one question from each of the 4 skills.
  if (!nodeFilter || isMixedNode) {
    const coveredSkills = new Set(selected.map((q) => q.skill));
    for (const skill of ALL_SKILLS) {
      if (selected.length >= targetCount || coveredSkills.has(skill)) continue;
      await appendFromScope({ active: true, skill }, orderedExcludes, 1);
      if (selected.some((q) => q.skill === skill)) {
        coveredSkills.add(skill);
      } else {
        await appendFromScope({ active: true, skill }, activeIds, 1);
        if (selected.some((q) => q.skill === skill)) coveredSkills.add(skill);
      }
    }
  }

  // Tiers 1-2: Exclude all seen/active/reported IDs across ordered scopes
  for (const scope of scopes) {
    await appendFromScope(scope, orderedExcludes);
  }

  // Tier 3: Recycle oldest-seen first strictly within the exact same scope priority (never recycle reported IDs)
  const recyclableExcludes = [...new Set([...activeIds, ...seenIds].map(String).filter(Boolean))].filter(
    (id) => !hardExcludes.includes(id)
  );
  if (selected.length < targetCount && recyclableExcludes.length > 0) {
    const recentProtected = recyclableExcludes.slice(0, RECENT_SEEN_PROTECT);
    const oldestFirstOids = toValidObjectIds([...recyclableExcludes].reverse());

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

  // Never silently substitute a different topic/skill when a topic node was requested.
  if (!nodeFilter || isMixedNode) {
    if (selected.length < targetCount) {
      await appendFromScope({ active: true }, activeIds);
    }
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
    // Suppress revisions the learner has reported from appearing in new sessions.
    const reportedDocs = await ReviewItem.find({ userId: req.userId, reported: true })
      .select('itemId revision lastQuestionId')
      .lean();
    let reportedIds = [];
    if (reportedDocs.length > 0) {
      const pairOr = reportedDocs.map((d) => ({ itemId: d.itemId, revision: d.revision }));
      const directIds = reportedDocs
        .map((d) => d.lastQuestionId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      const matchedReported = await Question.find({
        $or: [...pairOr, ...(directIds.length > 0 ? [{ _id: { $in: directIds } }] : [])],
      })
        .select('_id')
        .lean();
      reportedIds = [
        ...new Set([
          ...matchedReported.map((q) => q._id.toString()),
          ...reportedDocs.map((d) => d.lastQuestionId).filter(Boolean),
        ]),
      ];
    }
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
      ...new Set([...reportedIds, ...activeSprintIds, ...recentSeenIds].map(String).filter(Boolean)),
    ].slice(0, SEEN_LIMIT);

    // 2. Call adaptive engine if in ELO-tracked mode, then run exact-scope fallback as needed
    let questions = [];
    let hasEngineOverride = false;

    if (modeConfig.updateElo) {
      const engineOptions = nodeFilter && nodeFilter.conceptId !== 'gate-mastery-sprint'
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
        const reportedSet = new Set(reportedIds);
        const allowedEngineIds = engineResponse.questionIds
          .map(String)
          .filter((id) => !reportedSet.has(id));
        if (allowedEngineIds.length > 0) {
          const fetched = await Question.find({
            _id: { $in: allowedEngineIds },
            active: true,
          }).lean();
          questions = orderByIds(fetched, allowedEngineIds);
          hasEngineOverride = !engineResponse.fallback && questions.length > 0;
        }
      }
    }

    if (questions.length < questionCount && !hasEngineOverride) {
      questions = await fillQuestionsWithGracefulExhaustion({
        targetCount: questionCount,
        existingQuestions: questions,
        seenIds: recentSeenIds,
        activeIds: activeSprintIds,
        reportedIds,
        nodeFilter,
        userElo: user.elo,
      });
    }

    if (nodeFilter && !hasEngineOverride && questions.length < questionCount) {
      const inventory = await loadActiveInventory(Question);
      const mixedPracticeAvailable = ALL_SKILLS.every((s) => (inventory.bySkill[s] || 0) >= 1);
      const avail = getLessonAvailability(rawNodeId, user.pathProgress, inventory);
      return res.status(409).json({
        error: avail.reason || 'Not enough reviewed questions for this topic.',
        code: 'TOPIC_UNSTOCKED',
        availableCounts: avail.availableCounts,
        mixedPracticeAvailable,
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
router.get('/api/sprint/history', async (req, res, next) => {
  try {
    const PAGE_SIZE = 20;
    const filter = { userId: req.userId };
    if (req.query.cursor && mongoose.Types.ObjectId.isValid(String(req.query.cursor))) {
      filter._id = { $lt: new mongoose.Types.ObjectId(String(req.query.cursor)) };
    }
    const docs = await QuizSession.find(filter)
      .sort({ completedAt: -1, _id: -1 })
      .limit(PAGE_SIZE + 1)
      .lean();
    const hasMore = docs.length > PAGE_SIZE;
    const page = hasMore ? docs.slice(0, PAGE_SIZE) : docs;
    const items = page.map((doc) => {
      const verified = Boolean(doc.sprintId && doc.receipt);
      const responses = Array.isArray(doc.responses) ? doc.responses : [];
      return {
        id: doc._id.toString(),
        sprintId: doc.sprintId || null,
        sprintType: doc.sprintType,
        mode: doc.mode || 'test',
        nodeId: doc.nodeId || null,
        accuracy: doc.accuracy ?? 0,
        totalQuestions: doc.receipt?.totalQuestions ?? responses.length,
        totalCorrect: doc.receipt?.totalCorrect ?? responses.filter((r) => r.correct).length,
        xpEarned: doc.xpEarned ?? 0,
        rated: Boolean(doc.rated),
        verified,
        completedAt: doc.completedAt,
      };
    });
    res.json({
      items,
      nextCursor: hasMore ? page[page.length - 1]._id.toString() : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/api/sprint/history/:sprintId', async (req, res, next) => {
  try {
    const rawId = String(req.params.sprintId || '').trim();
    if (!rawId) return res.status(400).json({ error: 'Missing sprintId' });

    let doc = await QuizSession.findOne({ userId: req.userId, sprintId: rawId }).lean();
    if (doc?.receipt) {
      return res.json({ ...doc.receipt, verified: true });
    }
    if (!doc && mongoose.Types.ObjectId.isValid(rawId)) {
      doc = await QuizSession.findOne({ _id: rawId, userId: req.userId }).lean();
    }
    if (!doc) {
      return res.status(404).json({ error: 'Sprint history entry not found' });
    }
    return res.json({
      id: doc._id.toString(),
      sprintId: doc.sprintId || null,
      mode: doc.mode || 'test',
      accuracy: doc.accuracy ?? 0,
      totalQuestions: Array.isArray(doc.responses) ? doc.responses.length : 0,
      totalCorrect: Array.isArray(doc.responses) ? doc.responses.filter((r) => r.correct).length : 0,
      xpEarned: doc.xpEarned ?? 0,
      xpMultiplier: 1,
      xpTotal: 0,
      streak: { current: 0, freezesAvailable: 0 },
      eloBefore: {},
      eloAfter: doc.ratingsAfter || {},
      completedAt: doc.completedAt,
      verified: false,
      rated: Boolean(doc.rated),
      message: 'Unverified legacy session — detailed snapshots unavailable.',
      results: [],
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/api/sprint/submit',
  validateBody(sprintSubmitSchema),
  sprintSubmitLimiter,
  async (req, res, next) => {
    try {
      const receipt = await commitSprint({
        userId: req.userId,
        sprintId: req.body.sprintId,
        responses: req.body.responses,
        reqMode: req.body.mode,
        reqTimeTotalMs: req.body.timeTotalMs,
        sanitizeSprintTiming,
      });
      res.json(receipt);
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

      let question = Array.isArray(sessionData.questionSnapshots)
        ? sessionData.questionSnapshots.find((q) => String(q._id || q.id) === questionId)
        : null;
      if (!question) {
        question = await Question.findById(questionId).lean();
      }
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
