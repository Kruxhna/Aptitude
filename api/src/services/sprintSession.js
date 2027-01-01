const { randomUUID } = require('node:crypto');
const redis = require('../config/redis');
const { getSprintModeConfig } = require('../config/sprintModes');
const { scoreAnswer } = require('../utils/scorer');

function failure(status, code, message) {
  return Object.assign(new Error(message), {status,code});
}

async function getSession(userId, sprintId) {
  const raw = await redis.get('sprint:' + sprintId);
  if (!raw) throw failure(410, 'SPRINT_EXPIRED', 'This attempt expired before it was saved.');
  const data = JSON.parse(raw);
  if (data.userId !== String(userId)) throw failure(403, 'WRONG_USER', 'This attempt belongs to a different learner.');
  return data;
}

function publicQuestion(q, learn) {
  const { _id, text, type, skill, difficulty, options, imageOptions, imagePath, parTimeSeconds = 30 } = q;
  const item = { id:_id, _id, text, type, skill, difficulty, options, imageOptions, imagePath, parTimeSeconds };
  if (learn) Object.assign(item, {
    strategyTip: q.strategyTip || null, tipDuration:q.tipDuration || 3, tipAnimation:q.tipAnimation || 'springIn',
    hintLevels:q.hintLevels || null, conceptId:q.conceptId || null,
  });
  return item;
}

async function issueSprint({userId, questions, type='quick', mode='learn', nodeId=null, isReview=false}) {
  const config = getSprintModeConfig(mode);
  const sprintId = 'sprint_' + randomUUID();
  const createdAt = Date.now();
  const ttl = mode === 'learn' ? 86400 : 1800;
  const questionIds = questions.map(q=>String(q._id));
  const session = { userId:String(userId), questionIds, questions, sprintType:type, mode, nodeId, createdAt, isReview };
  await redis.set('sprint:' + sprintId, JSON.stringify(session), 'EX', ttl);
  await redis.set('active_sprint:' + userId, JSON.stringify({sprintId,questionIds}), 'EX', ttl);
  return {
    sprintId,type,mode,nodeId,isReview,questionCount:questions.length,
    expiresAt:new Date(createdAt+ttl*1000).toISOString(),timerEnabled:config.timerEnabled,
    questions:questions.map(q=>publicQuestion(q,config.includeScaffolding)),
  };
}

function grade(q, answer) {
  const missing = answer === null || answer === 'SKIPPED';
  if (!missing && q.type !== 'numerical' &&
      !(Number.isInteger(answer) && answer >= 0 && answer < 4) && !/^[0-3]$/.test(String(answer))) {
    throw failure(400,'INVALID_CHOICE','Select one of the four answers.');
  }
  if (!missing && q.type === 'numerical' && (!String(answer).trim() || !Number.isFinite(Number(answer)))) {
    throw failure(400,'INVALID_NUMBER','Enter a finite number.');
  }
  const result = scoreAnswer(q,answer);
  return {
    ...result, explanation:q.explanation,
    wrongAnswerExplanation: !result.correct && !missing && q.type !== 'numerical'
      ? q.wrongAnswerExplanations?.[String.fromCharCode(65+Number(answer))] : undefined,
  };
}

module.exports = { issueSprint, getSession, grade, failure, publicQuestion };
