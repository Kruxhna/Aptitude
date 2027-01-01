const express = require('express');
const router = express.Router();
const { User, QuizSession } = require('../models');
const { PATH_TOPOLOGY } = require('../config/pathTopology');
const { loadInventory, getLessonAvailability } = require('../services/lessonInventory');

// ─── Decay Threshold: 5 days in ms ──────────────────────────────
const DECAY_THRESHOLD_MS = 5 * 24 * 60 * 60 * 1000;

const { calculateStability, calculateRetention, DECAY_THRESHOLD_REVIEW } = require('../services/decayEngine');

/**
 * Helper to calculate user's node states across the DAG.
 */
function computeNodeStates(topology, userProgress, inventory) {
  const progressMap = new Map();
  if (Array.isArray(userProgress)) {
    userProgress.forEach((p) => {
      progressMap.set(p.nodeId, p);
    });
  }

  const now = new Date();


  return topology.map((item, index) => {
    const progress = progressMap.get(item.id);
    const availability = getLessonAvailability(item.id,userProgress,inventory);
    let state = 'LOCKED';
    let accuracy = progress ? progress.accuracy : null;
    let completedAt = progress ? progress.completedAt : null;
    let retention = 1.0;

    if (progress) {
      const deltaDays = completedAt
        ? Math.max(0, (now.getTime() - new Date(completedAt).getTime()) / (1000 * 60 * 60 * 24))
        : 0;
      const stability = calculateStability(progress.accuracy ?? 1.0);
      retention = calculateRetention(deltaDays, stability);

      // Check dynamic memory decay
      if (retention < DECAY_THRESHOLD_REVIEW) {
        state = 'REVIEW';
      } else if (progress.accuracy >= 0.90) {
        state = 'PERFECT';
      } else {
        state = 'COMPLETED';
      }
    } else if (availability.unlocked) {
      state = 'CURRENT';
    }

    return {
      ...item,
      ...availability,
      questionCount: availability.availableCounts.includes(item.questionCount)
        ? item.questionCount : availability.availableCounts[0] || 0,
      state,
      accuracy,
      completedAt,
    };
  });
}

/**
 * GET /api/path/tree
 * Returns the complete DAG of learning nodes with state, position coordinates, and stats.
 */
router.get('/api/path/tree', async (req, res, next) => {
  try {
    const user = await User.findById(req.userId, 'pathProgress elo').lean();
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userProgress = Array.isArray(user.pathProgress) ? user.pathProgress : [];
    const inventory = await loadInventory(req.userId);
    const computedNodes = computeNodeStates(PATH_TOPOLOGY, userProgress, inventory);

    const completedCount = computedNodes.filter(
      (n) => n.state === 'COMPLETED' || n.state === 'PERFECT' || n.state === 'REVIEW'
    ).length;
    const playable = computedNodes.filter(n => n.state==='CURRENT' && !n.reason);
    const currentNode = playable.find(n=>!n.isBranch) || playable[0];

    res.json({
      nodes: computedNodes,
      stats: {
        totalNodes: computedNodes.length,
        completedCount,
        progressPercent: Math.round((completedCount / computedNodes.length) * 100),
        currentNodeId: currentNode?.id || null,
        currentTopic: currentNode?.topic || 'Mixed practice',
        mixedCounts: getLessonAvailability(null,userProgress,inventory).availableCounts,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/path/complete
 * Records completion of a path node.
 * Body: { nodeId, accuracy: number, score: number }
 */
router.post('/api/path/complete', (req, res) => {
  return res.status(403).json({
    error: 'Direct path completion is disabled. Complete nodes via verified POST /api/sprint/submit.',
    code: 'DIRECT_PATH_COMPLETE_FORBIDDEN',
  });
});

module.exports = router;
