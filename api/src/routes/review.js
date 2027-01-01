const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { User, Question, QuizSession, ReviewItem } = require('../models');
const redisClient = require('../config/redis');
const { studyDay } = require('../utils/studyDay');

const ALLOWED_TAGS = new Set(['concept gap', 'calculation', 'misread', 'ran out of time']);

function toPlainExplanations(raw) {
  if (!raw) return null;
  return raw instanceof Map ? Object.fromEntries(raw) : raw;
}

function buildSnapshotFromResponse(r) {
  return {
    questionId: String(r.questionId),
    correct: Boolean(r.correct),
    userAnswer: r.answer ?? null,
    correctAnswer: r.correctAnswer ?? null,
    explanation: r.explanation || '',
    timeMs: Number(r.activeMs ?? r.timeMs) || 0,
    activeMs: Number(r.activeMs ?? r.timeMs) || 0,
    skill: r.skill || null,
    conceptId: r.conceptId || null,
    itemId: r.itemId || String(r.questionId),
    revision: r.revision ?? 1,
    type: r.type || 'mcq',
    prompt: r.prompt || '',
    options: Array.isArray(r.options) ? [...r.options] : [],
    imagePath: r.imagePath || null,
    imageOptions: Array.isArray(r.imageOptions) ? [...r.imageOptions] : [],
  };
}

/**
 * GET /api/review?filter=due|missed|saved
 * Returns learner's mistake notebook items filtered cleanly.
 * Withdrawn (inactive) and reported/retired questions are excluded from `due`.
 */
router.get('/api/review', async (req, res, next) => {
  try {
    const filter = ['due', 'missed', 'saved'].includes(req.query.filter) ? req.query.filter : 'due';
    const user = await User.findById(req.userId, 'timezone').lean();
    const today = studyDay(new Date(), user?.timezone || 'UTC');

    const dueCandidates = await ReviewItem.find({
      userId: req.userId,
      missed: true,
      retired: false,
      reported: false,
      dueDay: { $lte: today },
    })
      .sort({ dueDay: 1, updatedAt: -1 })
      .lean();

    // Check which candidate revisions are still active (not withdrawn).
    const activeByKey = new Set();
    if (dueCandidates.length > 0) {
      const pairOr = dueCandidates.map((c) => ({ itemId: c.itemId, revision: c.revision }));
      const qIds = dueCandidates
        .map((c) => c.lastQuestionId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      const activeQuestions = await Question.find({
        active: true,
        $or: [...pairOr, ...(qIds.length > 0 ? [{ _id: { $in: qIds } }] : [])],
      })
        .select('_id itemId revision')
        .lean();
      for (const q of activeQuestions) {
        if (q.itemId) activeByKey.add(`${q.itemId}:${q.revision ?? 1}`);
        activeByKey.add(`id:${q._id.toString()}`);
      }
    }

    const activeDue = dueCandidates.filter(
      (c) =>
        activeByKey.has(`${c.itemId}:${c.revision}`) ||
        (c.lastQuestionId && activeByKey.has(`id:${c.lastQuestionId}`))
    );

    let items = activeDue;
    if (filter === 'missed') {
      items = await ReviewItem.find({ userId: req.userId, missed: true })
        .sort({ updatedAt: -1 })
        .lean();
    } else if (filter === 'saved') {
      items = await ReviewItem.find({ userId: req.userId, saved: true })
        .sort({ updatedAt: -1 })
        .lean();
    }

    res.json({
      filter,
      today,
      dueCount: activeDue.length,
      items: items.map((doc) => ({
        ...doc,
        _id: doc._id.toString(),
        userId: doc.userId.toString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/review/:sprintId/:questionId
 * Upserts a tag, bookmark, or report from an owned quiz receipt (works on correct answers too).
 */
router.put('/api/review/:sprintId/:questionId', async (req, res, next) => {
  try {
    const sprintId = String(req.params.sprintId || '').trim();
    const questionId = String(req.params.questionId || '').trim();
    if (!sprintId || !questionId) {
      return res.status(400).json({ error: 'Missing sprintId or questionId' });
    }

    const sessionDoc = await QuizSession.findOne({ userId: req.userId, sprintId }).lean();
    if (!sessionDoc) {
      return res.status(404).json({ error: 'Owned sprint receipt not found' });
    }

    const matched = (sessionDoc.responses || []).find(
      (r) => String(r.questionId) === questionId
    );
    if (!matched) {
      return res.status(404).json({ error: 'Question not found in sprint receipt' });
    }

    const itemId = matched.itemId || String(matched.questionId);
    const revision = matched.revision ?? 1;
    const { saved, reason, reported, reportNote } = req.body || {};

    if (reason !== undefined && reason !== null && !ALLOWED_TAGS.has(reason)) {
      return res.status(400).json({ error: 'Invalid mistake tag' });
    }

    const setFields = {
      lastSprintId: sprintId,
      lastQuestionId: String(matched.questionId),
      skill: matched.skill || null,
      conceptId: matched.conceptId || null,
      snapshot: buildSnapshotFromResponse(matched),
    };
    if (typeof saved === 'boolean') setFields.saved = saved;
    if (reason !== undefined) setFields.reason = reason;
    if (typeof reported === 'boolean') setFields.reported = reported;
    if (typeof reportNote === 'string') setFields.reportNote = reportNote.slice(0, 300);

    const updated = await ReviewItem.findOneAndUpdate(
      { userId: req.userId, itemId, revision },
      {
        $set: setFields,
        $setOnInsert: {
          missed: !matched.correct,
          retired: false,
          dueDay: null,
          correctDays: [],
        },
      },
      { new: true, upsert: true }
    ).lean();

    res.json({
      item: {
        ...updated,
        _id: updated._id.toString(),
        userId: updated.userId.toString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/review/start
 * Creates an unrated Learn-mode review session for 1–5 selected ReviewItem IDs.
 */
router.post('/api/review/start', async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
    const ids = [...new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (ids.length < 1 || ids.length > 5) {
      return res.status(400).json({ error: 'Select between 1 and 5 review items to retry.' });
    }

    const validOids = ids
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    if (validOids.length !== ids.length) {
      return res.status(400).json({ error: 'Invalid review item ID.' });
    }

    const reviewDocs = await ReviewItem.find({
      _id: { $in: validOids },
      userId: req.userId,
    }).lean();
    if (reviewDocs.length === 0) {
      return res.status(404).json({ error: 'Review items not found.' });
    }

    const questionIds = [];
    const questionSnapshots = [];
    const shapedQuestions = [];

    for (const rDoc of reviewDocs) {
      let q = null;
      if (rDoc.lastQuestionId && mongoose.Types.ObjectId.isValid(rDoc.lastQuestionId)) {
        q = await Question.findOne({ _id: rDoc.lastQuestionId, active: true }).lean();
      }
      if (!q && rDoc.itemId) {
        q = await Question.findOne({
          itemId: rDoc.itemId,
          revision: rDoc.revision,
          active: true,
        }).lean();
      }
      if (!q) continue;

      const qIdStr = q._id.toString();
      questionIds.push(qIdStr);
      questionSnapshots.push({
        _id: qIdStr,
        id: qIdStr,
        itemId: q.itemId || qIdStr,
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
      });
      shapedQuestions.push({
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
        strategyTip: q.strategyTip || null,
        tipDuration: q.tipDuration || 3,
        tipAnimation: q.tipAnimation || 'springIn',
        hintLevels: q.hintLevels || null,
        conceptId: q.conceptId || null,
      });
    }

    if (questionSnapshots.length === 0) {
      return res.status(409).json({
        error: 'Selected items are no longer active for retry.',
        code: 'REVIEW_ITEMS_WITHDRAWN',
      });
    }

    const createdAt = Date.now();
    const expiresAt = new Date(createdAt + 1800 * 1000).toISOString();
    const sprintId = `review_${req.userId}_${createdAt}_${Math.random().toString(36).slice(2, 7)}`;

    await redisClient.set(
      `sprint:${sprintId}`,
      JSON.stringify({
        userId: req.userId.toString(),
        questionIds,
        questionSnapshots,
        sprintType: 'quick',
        mode: 'learn',
        isReview: true,
        nodeId: null,
        createdAt,
        expiresAt,
      }),
      'EX',
      1800
    );

    res.json({
      sprintId,
      type: 'quick',
      mode: 'learn',
      isReview: true,
      timerEnabled: false,
      expiresAt,
      questionCount: shapedQuestions.length,
      questions: shapedQuestions,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
