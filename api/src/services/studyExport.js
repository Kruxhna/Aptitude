const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const mongoose = require('mongoose');
const { mediaManifest, spatialRoot } = require('./studyMedia');
const User = require('../models/User');
const QuizSession = require('../models/QuizSession');
const ReviewItem = require('../models/ReviewItem');
const Question = require('../models/Question');
const PlacementQuestion = require('../models/PlacementQuestion');

const VERSION = 1;
const fields = names => Object.fromEntries(names.split(' ').map(key=>[key,1]));

// Read a single point in time, keeping account and delivery metadata out of the export.
async function buildStudyExport(connection, id, directory = spatialRoot) {
  if (!mongoose.isObjectIdOrHexString(id)) throw Error('Expected a learner ObjectId.');
  const userId = new mongoose.Types.ObjectId(id);
  const collection = model => connection.db.collection(model.collection.name);
  const snapshot = await connection.transaction(async session => {
    const learner = await collection(User).findOne({_id:userId},{
      session, projection:fields('dailyGoal dailyXPTarget goalSetAt timezone streak xpTotal elo pathProgress'),
    });
    if (!learner) throw Error('Learner not found.');
    const {dailyGoal,dailyXPTarget,goalSetAt,timezone,streak,xpTotal,elo,pathProgress=[]} = learner;
    const attempts = await collection(QuizSession).find({userId},{
      session, projection:fields('sprintId mode sprintType nodeId completedAt studyDay timezone rated isReview accuracy totalTimeMs xpEarned ratingsAfter responses receipt'),
    }).sort({completedAt:1,_id:1}).toArray();
    const reviewItems = await collection(ReviewItem).find({userId},{
      session, projection:fields('itemId revision questionId lastSprintId reason tag saved reported dueDay correctDays'),
    }).sort({_id:1}).toArray();
    const diagrams = await collection(Question).find({type:'spatial'},{
      session, projection:fields('type imagePath imageOptions'),
    }).toArray();
    const questions = await collection(Question).countDocuments({},{session});
    const placement = await collection(PlacementQuestion).countDocuments({},{session});
    return {
      goal:{dailyGoal,dailyXPTarget,goalSetAt,timezone},
      progress:{streak,xpTotal,elo,pathProgress},attempts,reviewItems,diagrams,
      counts:{questions,placement,attempts:attempts.length,reviewItems:reviewItems.length,lessons:pathProgress.length},
    };
  },{readConcern:{level:'snapshot'}});

  // An old receipt can refer to media no longer in the current question collection.
  const {diagrams,...study} = snapshot;
  for (const attempt of study.attempts) diagrams.push(...(attempt.receipt?.results || []));
  const media = await mediaManifest(diagrams,directory);
  for (const image of media) {
    const bytes = await fs.readFile(path.join(directory,image.name));
    image.sha256 = createHash('sha256').update(bytes).digest('hex');
  }
  study.counts.media = media.length;
  return JSON.parse(JSON.stringify({version:VERSION,sourceDatabase:connection.name,...study,media}));
}

async function verifyRestore(connection,id,expected,directory) {
  if (expected?.version !== VERSION || !expected.sourceDatabase) throw Error('Unsupported study export.');
  if (connection.name === expected.sourceDatabase) throw Error('Restore into a different database.');
  if (!directory) throw Error('Select the restored spatial directory.');
  const actual = await buildStudyExport(connection,id,directory);
  for (const key of ['counts','goal','progress','attempts','reviewItems','media']) {
    if (!isDeepStrictEqual(expected[key],actual[key])) throw Error('Restore mismatch: '+key);
  }
  return actual;
}

module.exports = {buildStudyExport,verifyRestore};
