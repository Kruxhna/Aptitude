const Question = require('../models/Question');
const { reportedIds } = require('./notebook');
const { isNodeUnlocked } = require('./pathProgressService');
const { getNodeQuestionFilter } = require('../config/pathTopology');

const skills = ['quantitative','verbal','spatial','logical'];
const sizes = [5,10,15];

async function loadInventory(userId) {
  const hidden = await reportedIds(userId);
  return Question.find({active:true,_id:{$nin:hidden}},'skill difficulty conceptId topic itemId revision').lean();
}

function poolFor(nodeId,inventory) {
  const filter = getNodeQuestionFilter(nodeId);
  if (!filter || filter.conceptId==='gate-mastery-sprint') return inventory;
  return inventory.filter(q=>q.skill===filter.skill && (q.conceptId
    ? [filter.conceptId,filter.topic].includes(q.conceptId) : [filter.topic,filter.conceptId].includes(q.topic)));
}

function getLessonAvailability(nodeId,progress,inventory) {
  const unlocked = !nodeId || isNodeUnlocked(nodeId,progress);
  const pool = poolFor(nodeId,inventory);
  const mixed = !nodeId || getNodeQuestionFilter(nodeId).conceptId==='gate-mastery-sprint';
  const complete = !mixed || skills.every(skill=>pool.some(q=>q.skill===skill));
  const availableCounts = complete ? sizes.filter(size=>size<=pool.length) : [];
  const reason = !unlocked ? 'Complete the previous lesson first.' :
    !availableCounts.length ? 'Not enough questions for this lesson yet.' : null;
  return {unlocked,availableCounts,reason};
}

// Prefer unused questions, then recycle the oldest first. Engine recommendations
// are hints: always intersect them with the learner's eligible revisions.
function chooseQuestions({pool,seenIds,preferred,elo,count,mixed}) {
  const recency = new Map(seenIds.map((id,i)=>[String(id),seenIds.length-i]));
  const ranks = new Map(preferred.map((id,i)=>[String(id),i]));
  const scored = pool.map(q=>({
    q, seen:recency.get(String(q._id)) || 0,
    rank:ranks.get(String(q._id)) ?? (preferred.length + Math.abs(q.difficulty-(elo?.[q.skill] || 1000))/300+Math.random()),
  })).sort((a,b)=>a.seen-b.seen || a.rank-b.rank);
  const picks=new Set();
  if (mixed) {
    for (const skill of skills) {
      const match=scored.find(r=>r.q.skill===skill);
      if (match) picks.add(match.q._id);
    }
  }
  for (const {q} of scored) {
    if (picks.size>=count) break;
    picks.add(q._id);
  }
  return [...picks];
}
module.exports = {loadInventory,getLessonAvailability,poolFor,chooseQuestions};
