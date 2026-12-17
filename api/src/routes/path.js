const express = require('express');
const router = express.Router();
const { User, QuizSession } = require('../models');
const { PATH_TOPOLOGY } = require('../config/pathTopology');

// ─── Decay Threshold: 5 days in ms ──────────────────────────────
const DECAY_THRESHOLD_MS = 5 * 24 * 60 * 60 * 1000;

const { calculateStability, calculateRetention, DECAY_THRESHOLD_REVIEW } = require('../services/decayEngine');

/**
 * Helper to calculate user's node states across the DAG.
 */
function computeNodeStates(topology, userProgress, userElo) {
  const progressMap = new Map();
  if (Array.isArray(userProgress)) {
    userProgress.forEach((p) => {
      progressMap.set(p.nodeId, p);
    });
  }

  const now = new Date();
  let currentFound = false;

  return topology.map((item, index) => {
    const progress = progressMap.get(item.id);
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
    } else if (!currentFound) {
      // If parent is branch or trunk
      let canUnlock = false;
      if (item.isBranch) {
        // Unlocks if branch parent is completed/perfect/review
        const parentProgress = progressMap.get(item.branchParentId);
        canUnlock = !!parentProgress;
      } else {
        // Main trunk node: unlocks if all previous trunk nodes are completed
        const prevTrunkNodes = topology.slice(0, index).filter((n) => !n.isBranch);
        canUnlock = prevTrunkNodes.every((n) => progressMap.has(n.id));
      }

      if (canUnlock) {
        state = 'CURRENT';
        currentFound = true;
      } else {
        state = 'LOCKED';
      }
    } else {
      state = 'LOCKED';
    }

    return {
      ...item,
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
    const computedNodes = computeNodeStates(PATH_TOPOLOGY, userProgress, user.elo);

    const completedCount = computedNodes.filter(
      (n) => n.state === 'COMPLETED' || n.state === 'PERFECT' || n.state === 'REVIEW'
    ).length;
    const currentNode = computedNodes.find((n) => n.state === 'CURRENT') || computedNodes[0];

    res.json({
      nodes: computedNodes,
      stats: {
        totalNodes: computedNodes.length,
        completedCount,
        progressPercent: Math.round((completedCount / computedNodes.length) * 100),
        currentNodeId: currentNode?.id || 'node-1',
        currentTopic: currentNode?.topic || 'Algebra & Ratios',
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
router.post('/api/path/complete', async (req, res, next) => {
  try {
    const { nodeId, accuracy = 1.0 } = req.body;
    if (!nodeId) {
      return res.status(400).json({ error: 'nodeId is required' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const state = accuracy >= 0.90 ? 'PERFECT' : 'COMPLETED';

    if (!user.pathProgress) {
      user.pathProgress = [];
    }

    const existingIndex = user.pathProgress.findIndex((p) => p.nodeId === nodeId);
    if (existingIndex >= 0) {
      user.pathProgress[existingIndex].state = state;
      user.pathProgress[existingIndex].accuracy = accuracy;
      user.pathProgress[existingIndex].completedAt = new Date();
      user.pathProgress[existingIndex].timesCompleted = (user.pathProgress[existingIndex].timesCompleted || 1) + 1;
    } else {
      user.pathProgress.push({
        nodeId,
        state,
        accuracy,
        completedAt: new Date(),
        timesCompleted: 1,
      });
    }

    await user.save();

    const computedNodes = computeNodeStates(PATH_TOPOLOGY, user.pathProgress, user.elo);
    res.json({
      message: 'Node completed successfully',
      nodeId,
      state,
      nodes: computedNodes,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
