const { User, Question } = require('../models');
const { PATH_TOPOLOGY, getPathNodeById, normalizeQuestionSkill } = require('../config/pathTopology');

const SPRINT_COUNT_TIERS = [5, 10, 15];
const ALL_SKILLS = ['verbal', 'quantitative', 'logical', 'spatial'];

function isNodeUnlocked(nodeId, progress = []) {
  const node = getPathNodeById(nodeId);
  if (!node) return false;
  const completed = new Set((progress || []).map((item) => item.nodeId));
  if (completed.has(node.id)) return true;
  if (node.isBranch) return completed.has(node.branchParentId);
  const index = PATH_TOPOLOGY.findIndex((item) => item.id === node.id);
  return PATH_TOPOLOGY.slice(0, index).filter((item) => !item.isBranch).every((item) => completed.has(item.id));
}

async function loadActiveInventory(QuestionModel = Question) {
  const rows = await QuestionModel.aggregate([
    { $match: { active: true } },
    {
      $group: {
        _id: {
          skill: '$skill',
          conceptId: '$conceptId',
          topic: '$topic',
        },
        count: { $sum: 1 },
      },
    },
  ]);

  const bySkill = Object.fromEntries(ALL_SKILLS.map((s) => [s, 0]));
  const entries = rows.map((row) => {
    const skill = normalizeQuestionSkill(row._id?.skill);
    const count = Number(row.count) || 0;
    if (skill && skill in bySkill) bySkill[skill] += count;
    return {
      skill,
      conceptId: row._id?.conceptId ? String(row._id.conceptId) : null,
      topic: row._id?.topic ? String(row._id.topic) : null,
      count,
    };
  });

  return { entries, bySkill };
}

function countStockForNode(node, inventory) {
  if (!node || !inventory) return 0;
  const entries = Array.isArray(inventory) ? inventory : inventory.entries || [];
  const bySkill =
    inventory.bySkill ||
    entries.reduce((acc, row) => {
      const s = normalizeQuestionSkill(row.skill);
      if (s) acc[s] = (acc[s] || 0) + (Number(row.count) || 0);
      return acc;
    }, {});

  if (node.conceptId === 'gate-mastery-sprint') {
    const allSkillsPresent = ALL_SKILLS.every((s) => (bySkill[s] || 0) >= 1);
    if (!allSkillsPresent) return 0;
    return ALL_SKILLS.reduce((sum, s) => sum + (bySkill[s] || 0), 0);
  }

  const targetSkill = normalizeQuestionSkill(node.skill);
  const validKeys = new Set([node.conceptId, node.topic].filter(Boolean));
  return entries.reduce((sum, row) => {
    if (normalizeQuestionSkill(row.skill) !== targetSkill) return sum;
    const matches =
      (row.conceptId && validKeys.has(row.conceptId)) ||
      (row.topic && validKeys.has(row.topic));
    return matches ? sum + (Number(row.count) || 0) : sum;
  }, 0);
}

function getLessonAvailability(nodeId, progress = [], inventory = null) {
  const node = getPathNodeById(nodeId);
  if (!node) {
    return { unlocked: false, availableCounts: [], playable: false, reason: 'Unknown lesson.' };
  }
  const unlocked = isNodeUnlocked(node.id, progress);
  if (!unlocked) {
    return {
      unlocked: false,
      availableCounts: [],
      playable: false,
      reason: 'Complete previous trunk lessons to unlock.',
    };
  }
  if (!inventory) {
    return { unlocked: true, availableCounts: [5], playable: true, reason: null };
  }

  const stock = countStockForNode(node, inventory);
  const availableCounts = SPRINT_COUNT_TIERS.filter((count) => stock >= count);
  if (availableCounts.length === 0) {
    const reason =
      node.conceptId === 'gate-mastery-sprint'
        ? 'Mixed challenge needs reviewed questions in all four skills.'
        : 'Not enough reviewed questions yet for this topic.';
    return { unlocked: true, availableCounts: [], playable: false, reason };
  }
  return { unlocked: true, availableCounts, playable: true, reason: null };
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

module.exports = {
  ALL_SKILLS,
  isNodeUnlocked,
  loadActiveInventory,
  countStockForNode,
  getLessonAvailability,
  applyVerifiedNodeCompletion,
  recordVerifiedNodeCompletion,
};
