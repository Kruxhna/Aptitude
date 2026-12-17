const express = require('express');
const router = express.Router();
const User = require('../models/User');
const leagueService = require('../services/leagueService');

/**
 * GET /api/leaderboard
 * Backward-compatible endpoint delegating directly to leagueService (`league:{tier}`).
 */
router.get('/api/leaderboard', async (req, res, next) => {
  try {
    const requestedTier = req.query.tier || req.query.league;
    let tier = 'Bronze';

    if (requestedTier) {
      if (!leagueService.TIER_ORDER.includes(requestedTier)) {
        return res.status(400).json({ error: `Invalid league tier: ${requestedTier}` });
      }
      tier = requestedTier;
    } else {
      const currentUser = await User.findById(req.userId, 'currentLeague').lean();
      tier = currentUser?.currentLeague || 'Bronze';
    }

    const entries = await leagueService.getLeagueTierLeaderboard(tier);

    // Next Sunday 00:00:00 UTC (matches weeklyLeagueReset schedule)
    const now = new Date();
    const daysUntilSunday = (7 - now.getUTCDay()) % 7 || 7;
    const nextReset = new Date(now);
    nextReset.setUTCDate(now.getUTCDate() + daysUntilSunday);
    nextReset.setUTCHours(0, 0, 0, 0);

    const userIds = entries.map((e) => e.userId);
    const users = await User.find(
      { _id: { $in: userIds } },
      'displayName currentLeague'
    ).lean();
    const userMap = {};
    users.forEach((u) => {
      userMap[u._id.toString()] = u;
    });

    const formatted = entries.map((e, index) => {
      const u = userMap[e.userId] || {};
      const displayName = u.displayName || 'Anonymous';
      return {
        rank: index + 1,
        userId: e.userId,
        name: displayName,
        displayName,
        xp: e.weeklyXP,
        weeklyXP: e.weeklyXP,
        currentLeague: u.currentLeague || tier,
        isYou: e.userId === req.userId.toString(),
      };
    });

    const userRank = formatted.find((e) => e.isYou)?.rank ?? null;

    res.json({
      leagueId: tier,
      league: tier,
      currentLeague: tier,
      userRank,
      resetDate: nextReset.toISOString(),
      leaderboard: formatted,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
