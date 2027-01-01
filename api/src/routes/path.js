const express = require('express');
const router = express.Router();
const { User, Question } = require('../models');
const { PATH_TOPOLOGY } = require('../config/pathTopology');
const {
  ALL_SKILLS,
  loadActiveInventory,
  getLessonAvailability,
} = require('../services/pathProgressService');

const { calculateStability, calculateRetention, DECAY_THRESHOLD_REVIEW } = require('../services/decayEngine');

/**
 * Helper to calculate user's node states across the DAG independently of inventory,
 * while surfacing exact per-node playability and preview counts.
 */
function computeNodeStates(topology, userProgress, inventory) {
  const progressMap = new Map();
  if (Array.isArray(userProgress)) {
    userProgress.forEach((p) => {
      progressMap.set(p.nodeId, p);
    });
  }

  const now = new Date();
  let currentFound = false;

  return topology.map((item) => {
    const progress = progressMap.get(item.id);
    const availability = getLessonAvailability(item.id, userProgress, inventory);
    let state = 'LOCKED';
    let accuracy = progress ? progress.accuracy : null;
    let completedAt = progress ? progress.completedAt : null;

    if (progress) {
      const deltaDays = completedAt
        ? Math.max(0, (now.getTime() - new Date(completedAt).getTime()) / (1000 * 60 * 60 * 24))
        : 0;
      const stability = calculateStability(progress.accuracy ?? 1.0);
      const retention = calculateRetention(deltaDays, stability);

      if (retention < DECAY_THRESHOLD_REVIEW) {
        state = 'REVIEW';
      } else if (progress.accuracy >= 0.90) {
        state = 'PERFECT';
      } else {
        state = 'COMPLETED';
      }
    } else if (availability.unlocked) {
      if (!currentFound && (availability.playable || !inventory)) {
        state = 'CURRENT';
        currentFound = true;
      } else if (!currentFound) {
        state = 'CURRENT';
        currentFound = true;
      } else {
        state = 'CURRENT';
      }
    }

    // Only highlight the single recommended uncompleted trunk/branch node as CURRENT;
    // keep unlocked siblings playable via `unlocked: true` and `playable`.
    const isRecommendedCandidate = state === 'CURRENT';
    const previewCount =
      availability.availableCounts.length > 0
        ? availability.availableCounts.includes(item.questionCount)
          ? item.questionCount
          : availability.availableCounts[0]
        : 0;

    return {
      ...item,
      questionCount: previewCount,
      state,
      unlocked: availability.unlocked,
      availableCounts: availability.availableCounts,
      playable: availability.playable,
      reason: availability.reason,
      accuracy,
      completedAt,
      _candidate: isRecommendedCandidate,
    };
  });
}

/**
 * GET /api/path/tree
 * Returns the complete DAG of learning nodes with state, availability, and recommendation.
 */
router.get('/api/path/tree', async (req, res, next) => {
  try {
    const [user, inventory] = await Promise.all([
      User.findById(req.userId, 'pathProgress elo').lean(),
      loadActiveInventory(Question),
    ]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const userProgress = Array.isArray(user.pathProgress) ? user.pathProgress : [];
    const rawNodes = computeNodeStates(PATH_TOPOLOGY, userProgress, inventory);

    // Highlight at most one uncompleted node as CURRENT while leaving unlocked siblings playable.
    const primaryCurrent =
      rawNodes.find((n) => n._candidate && n.playable) ||
      rawNodes.find((n) => n._candidate) ||
      null;
    const computedNodes = rawNodes.map(({ _candidate, ...node }) => {
      if (node.state === 'CURRENT' && primaryCurrent && node.id !== primaryCurrent.id) {
        return { ...node, state: 'LOCKED' };
      }
      return node;
    });

    const completedCount = computedNodes.filter(
      (n) => n.state === 'COMPLETED' || n.state === 'PERFECT' || n.state === 'REVIEW'
    ).length;
    const trunkRemaining = computedNodes.some(
      (n) => !n.isBranch && (n.state === 'CURRENT' || !n.unlocked)
    );
    const allCompleted = !trunkRemaining;

    const mixedPracticeAvailable =
      ALL_SKILLS.every((s) => (inventory.bySkill[s] || 0) >= 1) &&
      ALL_SKILLS.reduce((sum, s) => sum + (inventory.bySkill[s] || 0), 0) >= 5;
    const availableTopics = computedNodes
      .filter((n) => n.unlocked && n.playable)
      .map((n) => ({
        id: n.id,
        topic: n.topic,
        skill: n.skill,
        availableCounts: n.availableCounts,
      }));

    let recommendedNode = null;
    let recommendedReason = 'next';
    if (allCompleted) {
      const reviewNode = computedNodes.find((n) => n.state === 'REVIEW' && n.playable);
      const oldestDone = computedNodes
        .filter((n) => n.playable && n.completedAt)
        .sort((a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime())[0];
      recommendedNode = reviewNode || oldestDone || null;
      recommendedReason = 'revision';
    } else if (primaryCurrent && primaryCurrent.playable) {
      recommendedNode = primaryCurrent;
      recommendedReason = 'next';
    } else {
      recommendedNode = availableTopics.length > 0 ? computedNodes.find((n) => n.id === availableTopics[0].id) : null;
      recommendedReason = mixedPracticeAvailable ? 'mixed' : 'available';
    }

    res.json({
      nodes: computedNodes,
      recommendedNodeId: recommendedNode?.id || null,
      recommendedReason,
      allCompleted,
      availableTopics,
      mixedPracticeAvailable,
      stats: {
        totalNodes: computedNodes.length,
        completedCount,
        progressPercent: Math.round((completedCount / computedNodes.length) * 100),
        currentNodeId: recommendedNode?.id || primaryCurrent?.id || null,
        currentTopic: recommendedNode?.topic || primaryCurrent?.topic || (mixedPracticeAvailable ? 'Mixed practice' : 'Review'),
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/path/complete
 * Records completion of a path node.
 */
router.post('/api/path/complete', (req, res) => {
  return res.status(403).json({
    error: 'Direct path completion is disabled. Complete nodes via verified POST /api/sprint/submit.',
    code: 'DIRECT_PATH_COMPLETE_FORBIDDEN',
  });
});

module.exports = router;
