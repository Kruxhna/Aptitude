const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const startReplica = require('./helpers/startReplica');
const { registerUser, authenticateUser } = require('../src/services/authService');
const { buildStudyExport, verifyRestore } = require('../src/services/studyExport');
const { spatialRoot } = require('../src/services/studyMedia');
const User = require('../src/models/User');
const Question = require('../src/models/Question');
const QuizSession = require('../src/models/QuizSession');
const ReviewItem = require('../src/models/ReviewItem');
const spatial = require('../content/starter.json').find(q=>q.type==='spatial');

test('restore into another DB preserves login, score, review dates, streak and retired diagrams', async () => {
  const replica = await startReplica();
  const media = await fs.mkdtemp(path.join(os.tmpdir(),'aptitude-restore-'));
  try {
    const originalName = 'aptitude_personal_original';
    const restoredName = 'aptitude_personal_restored';
    await mongoose.connect(replica.getUri(originalName));
    const credentials = {email:'learner@example.org',password:'Practice2027!',displayName:'Learner'};
    const {user:{id}} = await registerUser(credentials);
    await User.updateOne({_id:id},{$set:{
      'streak.current':3, dailyGoal:30, dailyXPTarget:75, pushTokens:['private'],
      pathProgress:[{nodeId:'node-1',accuracy:1}],
    }});
    const q = await Question.create({...spatial,active:false});
    const answer = {...spatial,questionId:String(q._id),userAnswer:'SKIPPED',correct:false};
    await QuizSession.create({
      userId:id,sprintId:'last',sprintType:'quick',accuracy:0,
      receipt:{totalCorrect:0,totalQuestions:1,results:[answer]},
    });
    await ReviewItem.create({
      userId:id,itemId:q.itemId,revision:1,questionId:q._id,lastSprintId:'last',dueDay:'2027-02-01',
    });
    await QuizSession.create({userId:new mongoose.Types.ObjectId(),sprintId:'unrelated',sprintType:'quick'});
    const expected = await buildStudyExport(mongoose.connection,id);
    expect(expected.counts).toMatchObject({attempts:1,lessons:1,reviewItems:1,media:5});
    expect(expected.progress.streak.current).toBe(3);
    expect(expected.goal.dailyGoal).toBe(30);
    expect(expected.attempts[0].receipt.results[0].explanation).toBe(spatial.explanation);
    expect(JSON.stringify(expected)).not.toMatch(/learner@|private|authId|passwordHash|refreshTokens|unrelated/);
    await expect(verifyRestore(mongoose.connection,id,expected,media)).rejects.toThrow(/different database/i);

    const target = mongoose.connection.client.db(restoredName);
    for (const collection of await mongoose.connection.db.collections()) {
      const rows = await collection.find({}).toArray();
      if (rows.length) await target.collection(collection.collectionName).insertMany(rows);
    }
    for (const {name} of expected.media) {
      await fs.copyFile(path.join(spatialRoot,name),path.join(media,name));
    }
    await mongoose.disconnect();
    await mongoose.connect(replica.getUri(restoredName));
    expect((await authenticateUser(credentials)).user.id).toBe(id);
    const actual = await verifyRestore(mongoose.connection,id,expected,media);
    expect(actual.counts).toEqual(expected.counts);
    await ReviewItem.updateOne({userId:id},{$set:{dueDay:'2027-02-03'}});
    await expect(verifyRestore(mongoose.connection,id,expected,media)).rejects.toThrow(/reviewItems/);
    await ReviewItem.updateOne({userId:id},{$set:{dueDay:'2027-02-01'}});
    await fs.unlink(path.join(media,expected.media[0].name));
    await expect(verifyRestore(mongoose.connection,id,expected,media)).rejects.toThrow(/ENOENT/);
    const original = mongoose.connection.useDb(originalName);
    expect(await buildStudyExport(original,id)).toEqual(expected);
  } finally {
    await mongoose.disconnect();
    await replica.stop();
    for (const name of await fs.readdir(media)) await fs.unlink(path.join(media,name));
    await fs.rmdir(media);
  }
}, 90000);
