const startReplica = require('./helpers/startReplica');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../src/index');
const { User, Question, QuizSession, GemTransaction } = require('../src/models');
const redis = require('../src/config/redis');
const { MOCK_USER_ID: uid } = require('../src/middleware/mockUser');
const engine = require('../src/services/engineClient');
let db;
beforeAll(async () => {
  db = await startReplica();
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
}, 75000);
afterAll(async () => { await mongoose.disconnect(); await db?.stop(); }, 30000);
beforeEach(async () => {
  await redis.flushdb();
  for (const c of Object.values(mongoose.connection.collections)) await c.deleteMany({});
  await User.create({ _id:uid,authId:'study-local',displayName:'Study' });
  await Question.insertMany(Array.from({length:5}, (_,i)=>({
    skill:'quantitative', conceptId:'algebra-ratios',text:'Question '+i, type:'mcq',
    options:['2','105','110','115'],correctOptionIndex:2,explanation:'Original solution',
  })));
  jest.spyOn(engine,'calculateNext').mockResolvedValue({questionIds:[]});
  jest.spyOn(engine,'updateRating').mockImplementation(async (id,responses,elo)=>({newRatings:elo,xpEarned:50}));
});
afterEach(()=>jest.restoreAllMocks());
async function start(mode='test'){
  const {body:{sprintId,questions}} = await request(app).get('/api/sprint?type=quick&nodeId=node-1&mode='+mode).expect(200);
  expect(questions).toHaveLength(5);
  expect(questions[0].correctOptionIndex).toBeUndefined();
  return {sprintId,responses:questions.map(q=>({questionId:q.id,answer:2,timeMs:3000}))};
}
const submit=payload=>request(app).post('/api/sprint/submit').send(payload);
test('learn checks an immutable snapshot; ranked is neutral and an incomplete list is rejected',async()=>{
  const check = p => request(app).post('/api/sprint/check').send({sprintId:p.sprintId,questionId:p.responses[0].questionId,answer:2});
  await check(await start()).expect(403);
  const p=await start('learn');
  await Question.updateMany({},{$set:{correctOptionIndex:1,explanation:'Changed'}});
  expect((await check(p).expect(200)).body).toMatchObject({correct:true,correctAnswer:2,explanation:'Original solution'});
  expect(await QuizSession.countDocuments()).toBe(0);
  await submit({...p,responses:p.responses.slice(1)}).expect(400);
  p.responses[4].answer='SKIPPED';
  expect((await submit(p).expect(200)).body.totalCorrect).toBe(4);
});
test('concurrent commits, lost reply and replay after cache expiry pay exactly once',async()=>{
  const p=await start();
  const [a,b]=await Promise.all([submit(p),submit(p)]);
  expect([a.status,b.status]).toEqual([200,200]);
  expect(a.body).toEqual(b.body);
  await redis.flushdb();
  expect((await submit(p).expect(200)).body).toEqual(a.body);
  const user=await User.findById(uid);
  expect(user.xpTotal).toBe(a.body.xpEarned);
  expect(user.pathProgress[0].timesCompleted).toBe(1);
  expect(await QuizSession.countDocuments()).toBe(1);
  expect(await GemTransaction.countDocuments()).toBe(1);
  expect(await Question.countDocuments({timesAnswered:1})).toBe(5);
  p.responses[0].answer=1;
  await submit(p).expect(409);
});
test('a failed receipt write rolls back all changes and supports a retry',async()=>{
  const p=await start();
  jest.spyOn(QuizSession,'create').mockRejectedValueOnce(new Error('write failed'));
  await submit(p).expect(500);
  expect((await User.findById(uid)).xpTotal).toBe(0);
  expect(await Question.countDocuments({timesAnswered:1})).toBe(0);
  expect(await GemTransaction.countDocuments()).toBe(0);
  await submit(p).expect(200);
});

test('goal 20 persists, a quantitative day is weighted by attempts, and history reopens the saved revision',async()=>{
  await request(app).post('/api/onboarding/goals').send({dailyGoal:20}).expect(200);
  expect((await request(app).get('/api/onboarding/status')).body.goalsSet).toBe(true);
  const p=await start('learn');
  const result=(await submit(p).expect(200)).body;
  const receipt=await QuizSession.findOne({sprintId:p.sprintId}).lean();
  const wrong = {...receipt.responses[0],correct:false};
  await QuizSession.create({userId:uid,mode:'learn',sprintId:'second',sprintType:'deep',receipt:{sprintId:'second',totalQuestions:15,totalCorrect:0},studyDay:receipt.studyDay,
    responses:Array.from({length:15},()=>wrong),ratingsAfter:receipt.ratingsAfter});
  const {body:{history,daily}}=await request(app).get('/api/analytics/history').expect(200);
  expect(history.quantitative[0].accuracy).toBe(0.25);
  expect(history.verbal).toEqual([]);
  expect(daily[0].sessionCount).toBe(2);
  await Question.updateMany({},{$set:{active:false,explanation:'Replacement'}});
  const old=await request(app).get('/api/sprint/history/'+p.sprintId).expect(200);
  expect(old.body).toEqual(result);
  expect(old.body.results[0].explanation).toEqual('Original solution');
});

test('delayed delivery preserves active time and an old retry leaves a newer sprint alone',async()=>{
  const p=await start();
  const key='sprint:'+p.sprintId;
  const active=JSON.parse(await redis.get(key));
  await redis.set(key,JSON.stringify({...active,createdAt:Date.now()-90000}));
  p.responses[0]={...p.responses[0],answer:'SKIPPED',timeMs:0};
  p.responses[1]={...p.responses[1],answer:null,timeMs:1};
  const next=await start();
  const {body}=await submit(p).expect(200);
  expect(body.speedBonusXp).toBe(0);
  expect(body.results[1].activeMs).toBe(1);
  expect(JSON.parse(await redis.get('active_sprint:'+uid)).sprintId).toBe(next.sprintId);
  expect((await QuizSession.findOne({sprintId:p.sprintId})).effectsPending).toBe(false);
  await submit(next).expect(200);
  expect(await redis.get('active_sprint:'+uid)).toBeNull();
});

test('a retry cannot move previously seen items forward or hide a pipeline failure',async()=>{
  const {recordSeenQuestions}=require('../src/services/seenQuestions');
  const recent={completedAt:new Date(2000)};
  const prior={completedAt:new Date(1000)};
  await recordSeenQuestions(uid,['b','c'],recent);
  await recordSeenQuestions(uid,['a','b'],prior);
  expect(await redis.zrevrange('seen_questions:'+uid,0,-1)).toEqual(['c','b','a']);
  const pipe=redis.pipeline();
  pipe.exec=async()=>[[new Error('try later')]];
  await expect(recordSeenQuestions(uid,['b'],{...prior,redis:{pipeline:()=>pipe}})).rejects.toThrow('try later');
});

test('notebook deduplicates misses, retires on different days, hides reports and preserves bookmarks',async()=>{
  const ReviewItem = require('../src/models/ReviewItem');
  const p=await start('learn');
  const [miss,good]=p.responses;
  miss.answer='SKIPPED';
  const first=(await submit(p).expect(200)).body;
  await submit(p).expect(200);
  const items=async filter=>(await request(app).get('/api/review?filter='+filter).expect(200)).body.items;
  expect(await items('missed')).toHaveLength(1);
  expect(await items('due')).toHaveLength(0);
  const edit=(id,patch)=>request(app).put('/api/review/'+p.sprintId+'/'+id).send(patch);
  await edit(good.questionId,{saved:true}).expect(200);
  expect(await items('saved')).toHaveLength(1);
  const review=async()=>{
    const {body}=await request(app).post('/api/review/start').send({questionIds:[miss.questionId]}).expect(200);
    expect(body.questions[0].correctOptionIndex).toBeUndefined();
    const result=(await submit({sprintId:body.sprintId,responses:[{...miss,answer:2}]}).expect(200)).body;
    expect(result).toMatchObject({isReview:true,xpEarned:0,rated:false,gemsEarned:0,xpTotal:first.xpTotal});
  };
  await review();
  await review();
  const [row]=await items('missed');
  expect(row.correctDays).toHaveLength(1);
  await ReviewItem.updateOne({_id:row._id},{$set:{correctDays:['2020-01-01'],dueDay:'2020-01-04'}});
  expect(await items('due')).toHaveLength(1);
  await review();
  expect((await items('missed'))[0].dueDay).toBeUndefined();
  await edit(miss.questionId,{reported:true}).expect(200);
  await request(app).post('/api/review/start').send({questionIds:[miss.questionId]}).expect(422);
  await Question.updateOne({_id:good.questionId},{$set:{active:false}});
  expect((await items('saved'))[0].available).toBe(false);
});
