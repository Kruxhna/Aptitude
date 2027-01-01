const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { User, QuizSession } = require('../models');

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

const { studyDay, offsetDay } = require('../utils/studyDay');

// A day counts each confirmed sprint once; skill averages count each answer once.
// Legacy rows lack reliable per-answer information and remain in History only.
router.get('/api/analytics/history', async (req, res) => {
  const user = await User.findById(req.userId, 'timezone').lean();
  if (!user) return res.status(404).json({error:'User not found'});
  const today = studyDay(new Date(), user.timezone);
  const cursor = QuizSession.find({
    userId: req.userId,
    studyDay: { $gte:offsetDay(today,-29), $lte:today },
    receipt: { $exists:true },
    mode: { $in:['test','learn'] },
  }).select('studyDay responses ratingsAfter xpEarned').sort({completedAt:1}).lean().cursor();
  const days = new Map();
  const topics = new Map();
  const bySkill = Object.fromEntries(SKILLS.map(skill=>[skill,new Map()]));
  for await (const row of cursor) {
    const date = row.studyDay;
    const day = days.get(date) || {date,sessionCount:0,activeMs:0,xp:0};
    day.sessionCount++;
    day.xp += row.xpEarned || 0;
    days.set(date,day);
    for (const answer of row.responses || []) {
      const { skill, conceptId, correct } = answer;
      if (!SKILLS.includes(skill)) continue;
      const ms = answer.activeMs ?? answer.timeMs ?? 0;
      day.activeMs += ms;
      const point = bySkill[skill].get(date) || {date,attempted:0,correct:0,ms:0};
      point.attempted++;
      point.correct += Number(correct);
      point.ms += ms;
      point.rating = row.ratingsAfter?.[skill] ?? 1000;
      bySkill[skill].set(date,point);
      if (conceptId) {
        const topic = topics.get(conceptId) || {conceptId,attempted:0,correct:0};
        topic.attempted++;
        topic.correct += Number(correct);
        topics.set(conceptId,topic);
      }
    }
  }
  const chronological = (a,b) => a.date.localeCompare(b.date);
  const history = {};
  for (const skill of SKILLS) {
    history[skill] = [...bySkill[skill].values()].sort(chronological).map(({ms,...point})=>({
      ...point,accuracy:point.correct/point.attempted,avgSpeed:Math.round(ms/point.attempted),
    }));
  }
  res.json({history,daily:[...days.values()].sort(chronological),topics:[...topics.values()],today});
});

module.exports = { router, normalizeElo };
