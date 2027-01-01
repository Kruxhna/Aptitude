const { User } = require('../models');
const { PATH_TOPOLOGY, getPathNodeById } = require('../config/pathTopology');

function isNodeUnlocked(nodeId, progress = []) {
  const node = getPathNodeById(nodeId);
  if (!node) return false;
  const completed = new Set((progress || []).map((item) => item.nodeId));
  if (completed.has(node.id)) return true;
  if (node.isBranch) return completed.has(node.branchParentId);
  const index = PATH_TOPOLOGY.findIndex((item) => item.id === node.id);
  return PATH_TOPOLOGY.slice(0, index).filter((item) => !item.isBranch).every((item) => completed.has(item.id));
}

function applyVerifiedNodeCompletion(user, nodeId, accuracy, xpEarned = 0, sessionId = null) {
  const node = getPathNodeById(nodeId);
  if (!node) {
    const error = new Error('Unknown path node');
    error.status = 400;
    error.code = 'UNKNOWN_PATH_NODE';
    throw error;
  }

  if (!isNodeUnlocked(node.id, user.pathProgress)) {
    const error = new Error('Path node is locked');
    error.status = 403;
    error.code = 'PATH_NODE_LOCKED';
    throw error;
  }

  const safeAccuracy = Math.max(0, Math.min(1, Number(accuracy) || 0));
  const state = safeAccuracy >= 0.9 ? 'PERFECT' : 'COMPLETED';
  if (!user.pathProgress) user.pathProgress = [];

  const existingIndex = user.pathProgress.findIndex((item) => item.nodeId === node.id);
  if (existingIndex >= 0) {
    const existing = user.pathProgress[existingIndex];
    existing.state = existing.state === 'PERFECT' || state === 'PERFECT' ? 'PERFECT' : state;
    existing.accuracy = Math.max(existing.accuracy || 0, safeAccuracy);
    existing.completedAt = new Date();
    existing.timesCompleted = (existing.timesCompleted || 1) + 1;
  } else {
    user.pathProgress.push({
      nodeId: node.id,
      state,
      accuracy: safeAccuracy,
      completedAt: new Date(),
      timesCompleted: 1,
    });
  }

  return {
    nodeId: node.id,
    state,
    accuracy: safeAccuracy,
    xpEarned: Number(xpEarned) || 0,
    sessionId,
    progress: user.pathProgress,
  };
}

async function recordVerifiedNodeCompletion({ userId, nodeId, accuracy, xpEarned = 0, sessionId = null, session = null }) {
  const userQuery = User.findById(userId);
  const user = session ? await userQuery.session(session) : await userQuery;
  if (!user) {
    const error = new Error('User not found');
    error.status = 404;
    throw error;
  }
  const update = applyVerifiedNodeCompletion(user, nodeId, accuracy, xpEarned, sessionId);
  await user.save(session ? { session } : undefined);
  return update;
}

module.exports = { isNodeUnlocked, applyVerifiedNodeCompletion, recordVerifiedNodeCompletion };
