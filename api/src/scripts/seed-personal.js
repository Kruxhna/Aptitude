require('dotenv').config({ path: require('node:path').resolve(__dirname, '../../../.env') });
const mongoose = require('mongoose');
const { isDeepStrictEqual } = require('node:util');
const { Question, PlacementQuestion } = require('../models');
const starter = require('../../content/starter.json');
const placement = require('../../content/placement.json');
const { auditStarter } = require('./audit-question-bank');
const { computeContentHash } = require('./batch-seed');
const { mediaManifest } = require('../services/studyMedia');

function validateMetadata(items) {
  if (new Set(items.map(q => q.itemId)).size !== items.length)
    throw Error('Duplicate item ID in personal bank');
  for (const q of items) {
    if (!q.itemId || !q.source || !Number.isInteger(q.revision) || q.revision < 1 ||
        !q.reviewedAt || !Number.isFinite(Date.parse(q.reviewedAt)) || q.active !== true)
      throw Error('Missing review or revision for ' + q.itemId);
  }
}

function verifyPlacement(items) {
  if (items.length !== 5 || new Set(items.map(q=>q.skill)).size !== 5 ||
      new Set(items.map(q=>q.correctIndex)).size !== 4)
    throw Error('Expected five distinct diagnostic skills and all four choice positions');
  for (const q of items) {
    if (!q.isPlacement || !q.explanation || q.options.length !== 4 || new Set(q.options).size !== 4 ||
        !Number.isInteger(q.correctIndex) || !q.options[q.correctIndex])
      throw Error('Invalid diagnostic: ' + q.itemId);
  }
}

// Compare only authored fields after Mongoose has applied its defaults and casts.
// Ignore accumulated counters, database IDs and record timestamps.
function content(model, raw) {
  const doc = new model(raw).toObject({ flattenMaps: true, versionKey: false, minimize: false });
  for (const key of ['_id','createdAt','updatedAt','timesAnswered','timesCorrect']) delete doc[key];
  return JSON.parse(JSON.stringify(doc));
}

async function planChanges(model, items, replace, session) {
  const existing = await model.find({}).session(session).lean();
  const ids = new Set(items.map(q=>q.itemId));
  if (existing.some(row=>!ids.has(row.itemId))) {
    throw Error('Refusing a mixed bank. Use an empty, dedicated personal database.');
  }
  const retire = [];
  const insert = [];
  for (const item of items) {
    const rows = existing.filter(row=>row.itemId===item.itemId);
    const active = rows.filter(row=>row.active);
    if (rows.length && active.length !== 1) throw Error('Check withdrawn or duplicate item: ' + item.itemId);
    const prior = active[0];
    if (prior && isDeepStrictEqual(content(model, prior), content(model, item))) continue;
    if (prior) {
      if (item.revision <= Math.max(...rows.map(row=>row.revision))) {
        throw Error('Changes require a newer revision: ' + item.itemId);
      }
      if (!replace) throw Error('Review the changes and pass --replace for ' + item.itemId);
      retire.push(prior._id);
    }
    insert.push(item);
  }
  return { model, retire, insert };
}

async function seedPersonal({ questions = starter, diagnostics = placement, replace = false } = {}) {
  if (!require('./personal-database').isPersonalDatabase()) {
    throw Error('MONGO_URI must select a dedicated aptitude_personal database.');
  }
  validateMetadata([...questions, ...diagnostics]);
  verifyPlacement(diagnostics);
  await mediaManifest(questions);
  const audit = auditStarter(questions);
  if (!audit.passed) throw Error(audit.failures.join('\n'));
  const practice = questions.map(q=>{
    // A corrected key may have an identical stem. Keep the original hash and
    // original question alive; namespace newer versions of the same item.
    const hash = computeContentHash(q);
    return { ...q, contentHash: q.revision === 1 ? hash : hash + ':v' + q.revision };
  });
  await Promise.all([Question.init(), PlacementQuestion.init()]);
  return mongoose.connection.transaction(async session=>{
    const plans = [
      await planChanges(Question, practice, replace, session),
      await planChanges(PlacementQuestion, diagnostics, replace, session),
    ];
    for (const {model, retire, insert} of plans) {
      if (retire.length) await model.updateMany({_id:{$in:retire}},{$set:{active:false}},{session});
      if (insert.length) await model.insertMany(insert,{session,ordered:true});
    }
    const imported = await Question.find({active:true}).session(session).lean();
    const checked = auditStarter(imported);
    if (!checked.passed) throw Error(checked.failures.join('\n'));
    return { practice: imported.length, diagnostic: diagnostics.length, inserted: plans[0].insert.length + plans[1].insert.length };
  });
}

async function main() {
  const { values } = require('node:util').parseArgs({ options:{replace:{type:'boolean'}} });
  if (!process.env.MONGO_URI) throw Error('Set MONGO_URI to the personal replica set first.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    console.log('Personal study bank:', await seedPersonal({replace:values.replace}));
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) main().catch(err=>{ console.error(err.message); process.exitCode=1; });
module.exports = {seedPersonal};
