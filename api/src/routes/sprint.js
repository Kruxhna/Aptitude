const express = require('express');
const router = express.Router();
const { User, Question, QuizSession, Friend, GemTransaction } = require('../models');
const engineClient = require('../services/engineClient');
const redisClient = require('../config/redis');
const { scoreAnswer } = require('../utils/scorer');
const gamification = require('../services/gamification');
const leagueService = require('../services/leagueService');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getNodeQuestionFilter } = require('../config/pathTopology');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { sprintSubmitLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');

const VALID_SPRINT_TYPES = new Set(['quick', 'standard', 'deep']);
const VALID_MODES = new Set(['learn', 'test', 'battle']);
const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];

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

function orderByIds(docs, orderedIds) {
  const indexMap = new Map(orderedIds.map((id, idx) => [String(id), idx]));
  return [...docs].sort(
    (a, b) => (indexMap.get(String(a._id)) ?? 0) - (indexMap.get(String(b._id)) ?? 0)
  );
}

async function fetchTopicMatchedFallback(nodeFilter, targetCount, existingQuestions = []) {
  const selected = [...existingQuestions];
  const seenIds = () => selected.map((q) => q._id);
  const topicValues = [...new Set([nodeFilter.conceptId, nodeFilter.topic].filter(Boolean))];

  // Tier 1: Exact skill + conceptId/topic match
  if (topicValues.length > 0 && selected.length < targetCount) {
    const tier1 = await Question.aggregate([
      {
        $match: {
          active: true,
          skill: nodeFilter.skill,
          _id: { $nin: seenIds() },
          $or: [
            { conceptId: { $in: topicValues } },
            { topic: { $in: topicValues } },
          ],
        },
      },
      { $sample: { size: targetCount - selected.length } },
    ]);
    selected.push(...tier1);
  }

  // Tier 2: Same-skill graceful fallback (only if exact-topic pool < targetCount)
  if (selected.length < targetCount && nodeFilter.skill) {
    const tier2 = await Question.aggregate([
      {
        $match: {
          active: true,
          skill: nodeFilter.skill,
          _id: { $nin: seenIds() },
        },
      },
      { $sample: { size: targetCount - selected.length } },
    ]);
    selected.push(...tier2);
  }

  // Tier 3: Last-resort general fallback ONLY when zero same-skill questions exist
  if (selected.length === 0) {
    console.warn(
      `[Sprint] Zero active questions found for skill="${nodeFilter.skill}" (nodeId="${nodeFilter.nodeId}"); falling back to general pool.`
    );
    const tier3 = await Question.aggregate([
      { $match: { active: true } },
      { $sample: { size: targetCount } },
    ]);
    selected.push(...tier3);
  } else if (selected.length < targetCount) {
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

    // 1. Fetch user (read-only elo snapshot)
    const user = await User.findById(req.userId, 'elo').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    // 2. Call adaptive engine if in test mode, then run topic/skill-aware fallback as needed
    let questions = [];

    if (modeConfig.updateElo) {
      const engineOptions = nodeFilter
        ? {
            skillFilter: nodeFilter.skill,
            conceptId: nodeFilter.conceptId,
            topic: nodeFilter.topic,
          }
        : undefined;

      const engineResponse = await engineClient.calculateNext(
        req.userId.toString(),
        user.elo,
        questionCount,
        engineOptions
      );

      if (engineResponse.questionIds && engineResponse.questionIds.length > 0) {
        const fetched = await Question.find({ _id: { $in: engineResponse.questionIds } }).lean();
        questions = orderByIds(fetched, engineResponse.questionIds);
      }
    }

    if (nodeFilter) {
      if (questions.length < questionCount) {
        questions = await fetchTopicMatchedFallback(nodeFilter, questionCount, questions);
      }
    } else if (questions.length === 0) {
      questions = await Question.aggregate([
        { $match: { active: true } },
        { $sample: { size: questionCount } },
      ]);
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
      await QuizSession.create({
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

      res.json({
        message: 'Sprint evaluated successfully',
        mode,
        accuracy,
        totalCorrect,
        totalQuestions,
        xpEarned,
        xpMultiplier,
        xpTotal: user.xpTotal,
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
