const mongoose = require('mongoose');
const { User, QuizSession, Question } = require('../models');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getSession, failure, grade, publicQuestion } = require('./sprintSession');
const { SKILL_KEYS, sanitizeSprintTiming, normalizeRatings, computeGemsEarned } = require('./sprintTiming');
const { calculateStreakUpdates } = require('./gamification');
const { isNodeUnlocked, recordVerifiedNodeCompletion } = require('./pathProgressService');
const { creditGems } = require('./economyService');
const { flushSprintEffects } = require('./sprintEffects');
const engine = require('./engineClient');
const { recordReview } = require('./notebook');
const { studyDay } = require('../utils/studyDay');

function replay(row, submission) {
  if (row.submission !== submission) throw failure(409,'SUBMISSION_CONFLICT','Different answers have already been saved.');
  return row.receipt;
}

function scoreResponses(data, questions, responses, timing) {
  const byId = new Map(questions.map(q => [String(q._id),q]));
  if (responses.length !== data.questionIds.length ||
      new Set(responses.map(r => r.questionId)).size !== responses.length ||
      responses.some(r => !data.questionIds.includes(r.questionId) || !byId.has(r.questionId))) {
    throw failure(400,'INCOMPLETE_PATH_SUBMISSION','Submit each assigned question exactly once.');
  }
  return responses.map(({questionId,answer,timeMs:activeMs}, i) => {
    const q = byId.get(questionId);
    const verdict = grade(q, answer);
    const learn = data.mode === 'learn';
    return {
      ...publicQuestion(q,learn), ...verdict, questionId, userAnswer:answer, activeMs,
      timeMs:Math.round(timing.responses[i].timeMs), itemId:q.itemId || questionId,
      revision:q.revision || 1, conceptId:q.conceptId || null,
      wrongAnswerExplanations:learn && !verdict.correct ? q.wrongAnswerExplanations : undefined,
    };
  });
}

async function commitSprint({userId,sprintId,responses,timeTotalMs}) {
  const key = {userId,sprintId};
  const submission = JSON.stringify(responses.map(r=>[r.questionId,r.answer,r.timeMs]));
  const prior = await QuizSession.findOne(key).lean();
  if (prior) return replay(prior,submission);
  let data;
  try {
    data = await getSession(userId,sprintId);
  } catch (error) {
    // Another sender can finish between the initial receipt lookup and Redis.
    const saved = await QuizSession.findOne(key).lean();
    if (saved) return replay(saved,submission);
    throw error;
  }
  const {mode='test',sprintType='standard',nodeId=null,isReview=false} = data;
  const config = getSprintModeConfig(mode);
  const elapsed = Math.max(0, Date.now() - data.createdAt);
  const timing = sanitizeSprintTiming(responses,elapsed,timeTotalMs,config.updateElo,Array.isArray(data.questions));
  const questions = data.questions || await Question.find({_id:{$in:data.questionIds}}).lean();
  const results = scoreResponses(data,questions,responses,timing);
  const totalQuestions = results.length;
  const totalCorrect = results.filter(r=>r.correct).length;
  const accuracy = totalCorrect / totalQuestions;
  const recorded = results.map(r=>({
    questionId:r.questionId, answer:r.userAnswer, timeMs:r.timeMs, activeMs:r.activeMs,
    itemId:r.itemId, revision:r.revision, skill:r.skill, conceptId:r.conceptId, correct:r.correct,
  }));
  const engineRows = recorded.map((r,i)=>({
    ...r, questionDifficulty:results[i].difficulty, parTimeSeconds:results[i].parTimeSeconds,
  }));
  const completedAt = new Date();

  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await User.findById(userId).lean();
    if (!before) throw failure(404,'NO_USER','Learner not found.');
    if (nodeId && !isNodeUnlocked(nodeId,before.pathProgress)) throw failure(403,'PATH_NODE_LOCKED','Path node is locked');
    const eloBefore = normalizeRatings(before.elo);
    const count = await QuizSession.countDocuments({userId,mode:'test',rated:true});
    const rating = config.updateElo ? await engine.updateRating(String(userId),engineRows,eloBefore,count) : null;
    const rated = Boolean(rating?.newRatings && !rating.fallback);
    const eloAfter = rated ? normalizeRatings(rating.newRatings.ratings || rating.newRatings) : eloBefore;
    const eloDeltas = Object.fromEntries(SKILL_KEYS.map(k=>[k,Math.round(eloAfter[k]-eloBefore[k])]));
    const base = !timing.severeTimingFlagged && Number.isFinite(rating?.xpEarned) ? rating.xpEarned : totalCorrect*15;
    let receipt;
    try {
      receipt = await mongoose.connection.transaction(async session => {
        const existing = await QuizSession.findOne(key).session(session).lean();
        if (existing) return replay(existing,submission);
        const user = await User.findById(userId).session(session);
        if (!user) throw failure(404,'NO_USER','Learner not found.');
        if (JSON.stringify(normalizeRatings(user.elo)) !== JSON.stringify(eloBefore) ||
            await QuizSession.countDocuments({userId,mode:'test',rated:true}).session(session) !== count) {
          throw failure(409,'RECALCULATE','Practice changed while grading.');
        }
        const boost = user.activeBoosts.some(b=>b.boostType==='DOUBLE_XP' && b.expiresAt > completedAt);
        const xpMultiplier = isReview ? 0 : config.xpMultiplier * (boost ? 2 : 1);
        const speedBonusXp = !isReview && !timing.timingFlagged && accuracy===1 && totalQuestions>=5 &&
          timing.effectiveTotalTimeMs / totalQuestions < 12000 ? Math.max(1,Math.round(base*0.1)) : 0;
        const xpEarned = Math.round(base*xpMultiplier)+speedBonusXp;
        const updates = calculateStreakUpdates(user,completedAt);
        if (!isReview) {
          user.elo = eloAfter;
          user.xpTotal += xpEarned;
          user.weeklyXP += xpEarned;
          for (const [field,value] of Object.entries(updates)) if (field.startsWith('streak.')) user.set(field,value);
          await user.save({session});
          await Question.bulkWrite(recorded.map(r=>({updateOne:{
            filter:{_id:r.questionId},update:{$inc:{timesAnswered:1,timesCorrect:r.correct?1:0}},
          }})),{session});
        }
        const pathProgressUpdate = !isReview && nodeId && accuracy>=0.5
          ? await recordVerifiedNodeCompletion({userId,nodeId,accuracy,xpEarned,sessionId:sprintId,session}) : null;
        const _id = new mongoose.Types.ObjectId();
        const streakCount = user.streak.current;
        const gemsEarned = isReview ? 0 : computeGemsEarned(config,streakCount);
        if (gemsEarned) await creditGems({userId,amount:gemsEarned,metadata:{sessionId:_id,mode,sprintType,streakCount},session});
        const gems = user.gems + gemsEarned;
        const day = studyDay(completedAt,user.timezone);
        await recordReview({userId,sprintId,results,day,isReview,session});
        const result = JSON.parse(JSON.stringify({
          studyDay:day,timezone:user.timezone,
          sprintId,completedAt,mode,isReview,rated,nodeId,message:'Sprint evaluated successfully',accuracy,totalCorrect,totalQuestions,
          xpEarned,xpMultiplier,xpTotal:user.xpTotal,gems,gemsEarned,totalGems:gems,
          timingFlagged:timing.timingFlagged,speedBonusXp,effectiveTotalTimeMs:timing.effectiveTotalTimeMs,pathProgressUpdate,
          streak:{...user.streak.toObject(),currentStreak:streakCount,freezeUsed:!isReview && updates.freezeUsed},
          leagueId:user.currentLeague,eloBefore,eloAfter,eloDeltas,ratingDeltas:eloDeltas,results,
        }));
        await QuizSession.create([{
          studyDay:day,timezone:user.timezone,
          _id,...key,mode,rated,isReview,sprintType,nodeId,submission,receipt:result,effectsPending:true,
          responses:recorded,totalTimeMs:timing.effectiveTotalTimeMs,ratingsAfter:eloAfter,accuracy,xpEarned,completedAt,
        }],{session});
        return result;
      });
    } catch (err) {
      if (err.code==='RECALCULATE') continue;
      if (err.code===11000) {
        const saved = await QuizSession.findOne(key).lean();
        if (saved) return replay(saved,submission);
      }
      throw err;
    }
    await flushSprintEffects(sprintId).catch(err=>console.warn('Follow-up pending:',err.message));
    return receipt;
  }
  throw failure(503,'RETRY_SUBMIT','Please retry saving this attempt.');
}
module.exports = { commitSprint };
