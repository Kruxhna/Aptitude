const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { User, QuizSession } = require('../models');
const { safeTimezone, studyDay, shiftStudyDay } = require('../utils/studyDay');

const SKILLS = ['verbal', 'quantitative', 'logical', 'spatial'];
const ELO_MIN = 800;
const ELO_MAX = 1400;

/**
 * Normalize an ELO rating to a 0–100 display score (D-43).
 */
function normalizeElo(elo) {
  return Math.min(100, Math.max(0, Math.round((elo - ELO_MIN) / (ELO_MAX - ELO_MIN) * 100)));
}

/**
 * GET /api/analytics/progress
 * Returns current per-skill ELO ratings normalized to 0–100. (ANLT-01)
 */
router.get('/api/analytics/progress', async (req, res, next) => {
  try {
    const user = await User.findById(req.userId, 'elo').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });

    const skills = {};
    SKILLS.forEach(skill => {
      const elo = (user.elo && user.elo[skill]) || 1000;
      skills[skill] = {
        elo,
        score: normalizeElo(elo),
      };
    });

    res.json({
      userId: req.userId,
      skills,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/analytics/history
 * Returns 30-day local-calendar aggregates per skill, daily activity, and topic counts.
 */
router.get('/api/analytics/history', async (req, res, next) => {
  try {
    const user = await User.findById(req.userId, 'timezone').lean();
    const tz = safeTimezone(user?.timezone);
    const today = studyDay(new Date(), tz);
    const startDay = shiftStudyDay(today, -29);
    // Pad lower UTC bound by 1 day so timezone offsets near midnight are included before local filtering.
    const lowerUtcBound = new Date(Date.parse(`${startDay}T00:00:00.000Z`) - 86_400_000);

    const sessions = await QuizSession.find({
      userId: new mongoose.Types.ObjectId(req.userId),
      completedAt: { $gte: lowerUtcBound },
    })
      .select('sprintId responses accuracy totalTimeMs xpEarned ratingsAfter completedAt createdAt studyDay timezone')
      .sort({ completedAt: 1, createdAt: 1, _id: 1 })
      .lean();

    const skillBuckets = Object.fromEntries(SKILLS.map((skill) => [skill, new Map()]));
    const dailyBuckets = new Map();
    const topicBuckets = new Map();

    for (const session of sessions) {
      const dayKey =
        typeof session.studyDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(session.studyDay)
          ? session.studyDay
          : studyDay(session.completedAt, tz);

      if (dayKey < startDay || dayKey > today) continue;

      const sprintKey = session.sprintId ? String(session.sprintId) : String(session._id);
      let daily = dailyBuckets.get(dayKey);
      if (!daily) {
        daily = { date: dayKey, seenSprints: new Set(), activeMs: 0, xp: 0 };
        dailyBuckets.set(dayKey, daily);
      }
      const isNewSprint = !daily.seenSprints.has(sprintKey);
      if (isNewSprint) {
        daily.seenSprints.add(sprintKey);
        daily.xp += Number.isFinite(session.xpEarned) ? session.xpEarned : 0;
      }

      if (!Array.isArray(session.responses) || session.responses.length === 0) continue;

      for (const r of session.responses) {
        const ms = Number.isFinite(r?.activeMs)
          ? Math.max(0, r.activeMs)
          : Math.max(0, Number(r?.timeMs) || 0);
        if (isNewSprint) {
          daily.activeMs += ms;
        }

        const skill = r?.skill;
        if (SKILLS.includes(skill)) {
          let bucket = skillBuckets[skill].get(dayKey);
          if (!bucket) {
            bucket = { date: dayKey, attempted: 0, correct: 0, totalMs: 0, rating: null };
            skillBuckets[skill].set(dayKey, bucket);
          }
          bucket.attempted += 1;
          if (r.correct) bucket.correct += 1;
          bucket.totalMs += ms;

          const ratingAfter = session.ratingsAfter?.[skill];
          if (typeof ratingAfter === 'number' && Number.isFinite(ratingAfter)) {
            bucket.rating = ratingAfter;
          }
        }

        const conceptId = typeof r?.conceptId === 'string' && r.conceptId.trim() ? r.conceptId.trim() : null;
        if (conceptId) {
          let topic = topicBuckets.get(conceptId);
          if (!topic) {
            topic = { conceptId, attempted: 0, correct: 0 };
            topicBuckets.set(conceptId, topic);
          }
          topic.attempted += 1;
          if (r.correct) topic.correct += 1;
        }
      }
    }

    const history = {};
    SKILLS.forEach((skill) => {
      history[skill] = Array.from(skillBuckets[skill].values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((b) => ({
          date: b.date,
          attempted: b.attempted,
          correct: b.correct,
          accuracy: b.attempted > 0 ? Math.round((b.correct / b.attempted) * 10000) / 10000 : 0,
          avgSpeed: b.attempted > 0 ? Math.round(b.totalMs / b.attempted) : 0,
          rating: Math.round(b.rating ?? 1000),
        }));
    });

    const daily = Array.from(dailyBuckets.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        sessionCount: d.seenSprints.size,
        activeMs: Math.round(d.activeMs),
        xp: Math.round(d.xp),
      }));

    const topics = Array.from(topicBuckets.values()).sort(
      (a, b) => b.attempted - a.attempted || a.conceptId.localeCompare(b.conceptId)
    );

    res.json({ history, daily, topics });
  } catch (error) {
    next(error);
  }
});

module.exports = { router, normalizeElo };
