const mongoose = require('mongoose');
const request = require('supertest');
const sharp = require('sharp');
const path = require('node:path');
const startReplica = require('./helpers/startReplica');
const { User, Question, PlacementQuestion } = require('../src/models');
const { MOCK_USER_ID } = require('../src/middleware/mockUser');
const engine = require('../src/services/engineClient');
const app = require('../src/index');
const { seedPersonal } = require('../src/scripts/seed-personal');
const { auditStarter } = require('../src/scripts/audit-question-bank');
const starter = require('../content/starter.json');
const placement = require('../content/placement.json');

jest.setTimeout(75000);
let db;
beforeAll(async () => {
  db = await startReplica();
  await mongoose.connect(db.getUri('aptitude_personal'));
  await Promise.all([Question.init(), PlacementQuestion.init()]);
});
afterAll(async () => { await mongoose.disconnect(); await db?.stop(); });

test('starter is reproducible and quarantines non-personal data before writing', async () => {
  await expect(require('../src/scripts/seed').seed({reset:false})).rejects.toThrow(/seed:personal/);
  const sample = await Question.create({ text: 'Demo', type:'mcq', skill:'logical', explanation:'Demo' });
  await expect(seedPersonal()).rejects.toThrow(/mixed/i);
  expect(await Question.countDocuments()).toBe(1);
  expect(await PlacementQuestion.countDocuments()).toBe(0);
  await Question.deleteOne({_id:sample._id});
  await seedPersonal();
  const ids = await Question.distinct('_id');
  await seedPersonal();
  const active = await Question.find({active:true}).lean();
  expect(active).toHaveLength(40);
  expect(await Question.distinct('_id')).toEqual(ids);
  expect(await PlacementQuestion.countDocuments({isPlacement:true})).toBe(5);
  expect(auditStarter(active)).toMatchObject({
    passed:true,stats:{bySkill:{quantitative:10,verbal:10,logical:10,spatial:10},missingSpatialAssets:0},
  });
  const item = starter[0];
  const corrected = {...item, explanation:item.explanation+' Check by substitution.'};
  const questions = [corrected, ...starter.slice(1)];
  await expect(seedPersonal({questions})).rejects.toThrow(/revision/i);
  corrected.revision++;
  await expect(seedPersonal({questions})).rejects.toThrow(/replace/i);
  await seedPersonal({questions,replace:true});
  expect(await Question.countDocuments({active:true})).toBe(40);
  const original = await Question.findOne({itemId:item.itemId,revision:item.revision}).lean();
  expect(original.active).toBe(false);
  expect(original.explanation).toBe(item.explanation);
  expect((await Question.findOne({itemId:item.itemId,active:true}))._id).not.toEqual(original._id);
});

test('diagnostic has a correct cost price, uses all positions, and reports the mixed answer',async()=>{
  if (!await PlacementQuestion.exists({})) await seedPersonal();
  await User.create({_id:MOCK_USER_ID,authId:'test-personal',displayName:'Study'});
  const start = await request(app).post('/api/onboarding/placement/start').send({}).expect(200);
  const {body:{questions}} = await request(app).get('/api/onboarding/placement/questions').expect(200);
  expect(questions).toHaveLength(5);
  expect(questions.every(q=>q.correctIndex===undefined && q.explanation===undefined)).toBe(true);
  const grade=jest.spyOn(engine,'updateRating').mockResolvedValue({newRatings:{ratings:{quantitative:1230}}});
  const answers=questions.map(q=>({questionId:q.id,selectedIndex:1}));
  const {body} = await request(app).post('/api/onboarding/placement/submit')
    .send({sessionId:start.body.sessionId,answers}).expect(200);
  grade.mockRestore();
  expect(body.totalCorrect).toBe(1);
  expect(body.skillBreakdown.mixed.correct).toBe(false);
  expect(body.initialElo.quantitative).toBe(1230);
  const price = placement.find(q=>q.skill==='quantitative');
  expect(price.options[price.correctIndex]).toBe('₹240');
  expect(placement.filter(q=>q.correctIndex===1).length).toBeLessThan(5);
  expect(new Set(placement.map(q=>q.correctIndex)).size).toBe(4);
});

test('packaged diagrams are nonempty and the keyed transform matches the original pixels',async()=>{
  for (const q of starter.filter(q=>q.type==='spatial')) {
    const images = [];
    for (const url of [q.imagePath,...q.imageOptions]) {
      const response = await request(app).get(url).expect(200).expect('Content-Type', /png/);
      expect(response.body.length).toBeGreaterThan(0);
      images.push(response.body);
    }
    await request(app).get('/assets'+q.imagePath).expect(200);
    const op = sharp(images[0]);
    if (q.text.includes('vertical')) op.flop();
    else if (q.text.includes('horizontal')) op.flip();
    else op.rotate(q.text.includes('180') ? 180 : q.text.includes('anticlockwise') ? 270 : 90);
    const expected = await op.raw().toBuffer();
    const matches = await Promise.all(images.slice(1).map(async png => (await sharp(png).raw().toBuffer()).equals(expected)));
    expect(matches.flatMap((match,i)=>match?[i]:[])).toEqual([q.correctImageIndex]);
    expect(new Set(images.slice(1).map(img=>img.toString('base64'))).size).toBe(4);
    expect(path.basename(q.imagePath)).toContain('-v'+q.revision+'-');
  }
});
