const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { User, Question, QuizSession } = require('../models');
const engineClient = require('../services/engineClient');
const redisClient = require('../config/redis');
const { issueSprint, getSession, grade, failure } = require('../services/sprintSession');
const { commitSprint } = require('../services/commitSprint');
const { MIN_QUESTION_TIME_MS, MAX_QUESTION_TIME_MS, CLOCK_SKEW_GRACE_MS, sanitizeSprintTiming } = require('../services/sprintTiming');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getNodeQuestionFilter, getPathNodeById } = require('../config/pathTopology');

const { sprintSubmitLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');
const { validateBody } = require('../middleware/validate');
const { sprintSubmitSchema, sprintHintSchema } = require('../validation/schemas');
const { getSeenQuestionIds } = require('../services/seenQuestions');
const { isNodeUnlocked } = require('../services/pathProgressService');

const { loadInventory, getLessonAvailability, poolFor, chooseQuestions } = require('../services/lessonInventory');

const VALID_SPRINT_TYPES = new Set(['quick', 'standard', 'deep']);
const VALID_MODES = new Set(['learn', 'test', 'battle']);
const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];
const SEEN_LIMIT = 100;
const RECENT_SEEN_PROTECT = 15;
function activeSprintKey(userId) {
  return `active_sprint:${userId}`;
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

    const inventory = await loadInventory(req.userId);
    const pool = poolFor(rawNodeId,inventory);
    const mixed = !nodeFilter || nodeFilter.conceptId==='gate-mastery-sprint';
    const availability = getLessonAvailability(rawNodeId,user.pathProgress,inventory);
    // Older clients used free practice with small unversioned banks.
    if ((rawNodeId || inventory.some(q=>q.itemId)) && !availability.availableCounts.includes(questionCount)) {
      return res.status(422).json({code:'NO_CONTENT',error:'Not enough questions for this length. Choose another lesson or length.',...availability});
    }
    const recentSeenIds = await getSeenQuestionIds(req.userId, { limit: SEEN_LIMIT });
    let activeSprintIds = [];
    try {
      const rawActive = await redisClient.get(activeSprintKey(req.userId));
      if (rawActive) {
        const parsed = JSON.parse(rawActive);
        const ids = Array.isArray(parsed) ? parsed : parsed?.questionIds;
        if (Array.isArray(ids)) activeSprintIds = ids.map(String);
      }
    } catch (_) {
      activeSprintIds = [];
    }
    const seenQuestionIds = [
      ...new Set([...activeSprintIds, ...recentSeenIds].map(String).filter(Boolean)),
    ].slice(0, SEEN_LIMIT);

    // 2. Call adaptive engine if in ELO-tracked mode, then run graceful fallback as needed
    let preferred = [];

    if (modeConfig.updateElo) {
      const engineOptions = !mixed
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

      preferred = engineResponse.questionIds || [];
    }
    const ids = chooseQuestions({pool,seenIds:seenQuestionIds,preferred,elo:user.elo,count:questionCount,mixed});
    const docs = await Question.find({active:true,_id:{$in:ids}}).lean();
    const byId = new Map(docs.map(q=>[String(q._id),q]));
    const questions = ids.map(id=>byId.get(String(id)));
    if (questions.some(q=>!q)) throw failure(422,'CONTENT_CHANGED','This lesson changed. Please refresh.');
    if (!questions.length) throw failure(422, 'NO_CONTENT', 'No practice questions are available yet.');
    res.json(await issueSprint({userId:req.userId,questions,type,mode,nodeId:rawNodeId}));
  } catch (err) {
    next(err);
  }
});

router.post('/api/sprint/check', validateBody(require('../validation/schemas').sprintCheckSchema), async (req,res) => {
  const {sprintId,questionId,answer} = req.body;
  const session = await getSession(req.userId,sprintId);
  if (session.mode !== 'learn') throw failure(403,'CHECK_DISABLED','Answers are graded at the end of ranked practice.');
  const q = session.questions?.find(item=>String(item._id)===questionId);
  if (!q) throw failure(400,'UNKNOWN_QUESTION','Question not in this session.');
  res.json(grade(q,answer));
});

router.post('/api/sprint/submit', validateBody(sprintSubmitSchema), sprintSubmitLimiter, async (req,res) => {
  res.json(await commitSprint({...req.body,userId:req.userId}));
});

router.get('/api/sprint/history', async (req,res) => {
  const filter = {userId:req.userId};
  if (req.query.cursor) {
    if (!mongoose.isObjectIdOrHexString(req.query.cursor)) throw failure(400,'BAD_CURSOR','Invalid page cursor.');
    filter._id = {$lt:new mongoose.Types.ObjectId(req.query.cursor)};
  }
  const rows = await QuizSession.find(filter,'sprintId completedAt mode isReview sprintType nodeId accuracy xpEarned receipt.totalQuestions receipt.totalCorrect receipt.marksThirds')
    .sort({_id:-1}).limit(21).lean();
  res.json({
    items:rows.slice(0,20).map(({receipt,...row})=>({...row,...receipt,verified:Boolean(receipt)})),
    nextCursor:rows.length>20 ? String(rows[19]._id) : null,
  });
});
router.get('/api/sprint/history/:sprintId',async(req,res)=>{
  const row=await QuizSession.findOne({userId:req.userId,sprintId:req.params.sprintId},'receipt').lean();
  if (!row?.receipt) throw failure(404,'NO_RECEIPT','Original result unavailable.');
  res.json(row.receipt);
});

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

      const question = sessionData.questions?.find(q=>String(q._id) === questionId) || await Question.findById(questionId).lean();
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

module.exports = router;
module.exports.MIN_QUESTION_TIME_MS = MIN_QUESTION_TIME_MS;
module.exports.MAX_QUESTION_TIME_MS = MAX_QUESTION_TIME_MS;
module.exports.CLOCK_SKEW_GRACE_MS = CLOCK_SKEW_GRACE_MS;
module.exports.sanitizeSprintTiming = sanitizeSprintTiming;
