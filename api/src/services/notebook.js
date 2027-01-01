const ReviewItem = require('../models/ReviewItem');
const { offsetDay } = require('../utils/studyDay');

function keyFor(userId, answer) {
  return {userId,itemId:answer.itemId,revision:answer.revision};
}

async function recordReview({userId,sprintId,results,day,isReview,session}) {
  for (const answer of results) {
    const key = keyFor(userId,answer);
    if (!answer.correct) {
      const reason = answer.userAnswer===null?'timeout':answer.userAnswer==='SKIPPED'?'skipped':'incorrect';
      await ReviewItem.updateOne(key,{$set:{
        reason,questionId:answer.questionId,lastSprintId:sprintId,dueDay:offsetDay(day,1),correctDays:[],
      }},{upsert:true,session});
    } else if (isReview) {
      const row = await ReviewItem.findOne(key).session(session);
      if (!row?.dueDay || row.correctDays.includes(day)) continue;
      row.correctDays.push(day);
      row.dueDay = row.correctDays.length >= 2 ? undefined : offsetDay(day,3);
      await row.save({session});
    }
  }
}

async function reportedIds(userId) {
  return ReviewItem.distinct('questionId',{userId,reported:true});
}

function currentRevision(row,q) {
  return Boolean(q && q.active && (q.itemId || String(q._id))===row.itemId && (q.revision || 1)===row.revision);
}

module.exports = {keyFor,recordReview,reportedIds,currentRevision};
