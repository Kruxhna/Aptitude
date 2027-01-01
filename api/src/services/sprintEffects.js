const { User, Friend, QuizSession } = require('../models');
const redis = require('../config/redis');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { recordSeenQuestions } = require('./seenQuestions');

// Replaying a receipt replaces the cached totals, never increments them.
async function flushSprintEffects(sprintId) {
  const row = await QuizSession.findOne({sprintId,effectsPending:true}).lean();
  if (!row) return;
  const userId = String(row.userId);
  const { accuracy, totalCorrect, totalQuestions, results, timingFlagged } = row.receipt;
  if (!row.isReview) {
    const friends = await Friend.find({status:'accepted',$or:[{userId},{friendId:userId}]}).lean();
    const user = await User.findById(userId,'weeklyXP currentLeague').lean();
    if (!user) return;
    const keys = new Set(['league:' + user.currentLeague, 'friend_leaderboard:' + userId]);
    for (const f of friends) keys.add('friend_leaderboard:' + (String(f.friendId) === userId ? f.userId : f.friendId));
    for (const key of keys) await redis.zadd(key,user.weeklyXP,userId);
    await enqueueJob(JOB_TYPES.ACHIEVEMENT_EVAL,{
      userId, sessionResult:{accuracy,totalQuestions,totalCorrect,results},
      context:{timestamp:row.completedAt,timingFlagged,sprintId},
    },{idempotencyKey:'achievement_eval-' + sprintId});
  }
  const ids = results.map(r=>r.questionId);
  await recordSeenQuestions(userId,ids,{completedAt:row.completedAt});
  await redis.del('sprint:' + sprintId);
  const active = 'active_sprint:' + userId;
  await redis.clearActiveSprint(active, sprintId);
  await QuizSession.updateOne({_id:row._id},{$set:{effectsPending:false}});
}

async function retryEffects() {
  const rows = await QuizSession.find({effectsPending:true},'sprintId').limit(50).lean();
  for (const row of rows) await flushSprintEffects(row.sprintId);
}

module.exports = { flushSprintEffects,retryEffects };
