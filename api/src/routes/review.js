const router = require('express').Router();
const { z } = require('zod');
const { User,Question,QuizSession } = require('../models');
const ReviewItem = require('../models/ReviewItem');
const { validateBody } = require('../middleware/validate');
const { studyDay } = require('../utils/studyDay');
const { issueSprint, failure } = require('../services/sprintSession');
const { keyFor,currentRevision } = require('../services/notebook');

router.get('/api/review', async (req,res)=>{
  const userId=req.userId;
  const user=await User.findById(userId,'timezone').lean();
  if (!user) throw failure(404,'NO_USER','Learner not found');
  const today=studyDay(new Date(),user.timezone);
  const filter=req.query.filter || 'due';
  const filters={
    due:{dueDay:{$lte:today},reported:false},
    missed:{reason:{$exists:true}},
    saved:{saved:true},
  };
  if (!Object.hasOwn(filters,filter)) throw failure(400,'BAD_FILTER','Choose due, missed or saved.');
  const rows=await ReviewItem.find({userId,...filters[filter]}).sort({dueDay:1,updatedAt:-1}).lean();
  const questions=await Question.find({_id:{$in:rows.map(r=>r.questionId)}},'text itemId revision active').lean();
  const byId=new Map(questions.map(q=>[String(q._id),q]));
  const items=[];
  for (const row of rows) {
    const question=byId.get(String(row.questionId));
    const available=!row.reported && currentRevision(row,question);
    if (filter==='due' && !available) continue;
    items.push({...row,available,text:currentRevision(row,question)?question.text:'Original question'});
  }
  res.json({items,today});
});

const update=z.object({
  tag:z.enum(['concept gap','calculation','misread','ran out of time']).optional(),
  saved:z.boolean().optional(),reported:z.literal(true).optional(),
}).strict().refine(body=>Object.keys(body).length>0);

router.put('/api/review/:sprintId/:questionId', validateBody(update),async (req,res)=>{
  const {sprintId,questionId}=req.params;
  const row=await QuizSession.findOne({userId:req.userId,sprintId},'receipt').lean();
  const answer=row?.receipt?.results.find(a=>a.questionId===questionId);
  if (!answer) throw failure(404,'NOT_FOUND','No saved answer found.');
  const item=await ReviewItem.findOneAndUpdate(keyFor(req.userId,answer),{
    $set:req.body,$setOnInsert:{questionId,lastSprintId:sprintId},
  },{upsert:true,new:true,runValidators:true});
  res.json(item);
});

const selection=z.object({
  questionIds:z.array(z.string().regex(/^[a-f0-9]{24}$/i)).min(1).max(5).refine(ids=>new Set(ids).size===ids.length),
}).strict();

router.post('/api/review/start',validateBody(selection),async (req,res)=>{
  const {questionIds}=req.body;
  const userId=req.userId;
  const rows=await ReviewItem.find({userId,questionId:{$in:questionIds},reported:false}).lean();
  const questions=await Question.find({_id:{$in:questionIds},active:true}).lean();
  const ordered=questionIds.map(id=>questions.find(q=>String(q._id)===id));
  if (!ordered.every(q=>rows.some(row=>String(row.questionId)===String(q?._id) && currentRevision(row,q)))) {
    throw failure(422,'NOT_AVAILABLE','This review changed. Refresh the notebook.');
  }
  res.json(await issueSprint({userId,questions:ordered,isReview:true}));
});

module.exports=router;
