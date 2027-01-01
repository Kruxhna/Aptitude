const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, Question, QuizSession, ReviewItem } = require('../src/models');
const { exportStudyData } = require('../src/scripts/export-study');
const { verifyRestore } = require('../src/scripts/verify-restore');

jest.setTimeout(60_000);

describe('Personal study export and restore verification (T13)', () => {
  let mongoServer;
  let tmpMediaDir;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    tmpMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aptitude-media-'));
    fs.writeFileSync(path.join(tmpMediaDir, 'diagram_01.png'), Buffer.from('PNG_BYTES'));
  });

  afterEach(async () => {
    await mongoose.disconnect();
  });

  afterAll(async () => {
    if (mongoServer) await mongoServer.stop();
    if (tmpMediaDir) fs.rmSync(tmpMediaDir, { recursive: true, force: true });
  });

  test('exports only study data and verifies counts against a different restored DB; fails on missing image', async () => {
    const sourceUri = mongoServer.getUri('source_study');
    const restoredUri = mongoServer.getUri('restored_study');

    const srcConn = await mongoose.createConnection(sourceUri).asPromise();
    const SrcUser = srcConn.model('User', User.schema);
    const SrcQuestion = srcConn.model('Question', Question.schema);
    const SrcSession = srcConn.model('QuizSession', QuizSession.schema);
    const SrcReview = srcConn.model('ReviewItem', ReviewItem.schema);

    const user = await SrcUser.create({
      authId: 'auth_export_owner',
      email: 'owner@local.test',
      passwordHash: 'secret_hash_should_not_export',
      displayName: 'Owner',
      dailyGoal: 20,
      dailyXPTarget: 50,
      goalSetAt: new Date('2027-01-01T00:00:00.000Z'),
      streak: { current: 3, freezesAvailable: 1, lastStudyDay: '2027-01-01' },
      pathProgress: [{ nodeId: 'node-1', state: 'PERFECT', accuracy: 1, completedAt: new Date() }],
    });
    const q = await SrcQuestion.create({
      itemId: 'spatial_exp_1',
      revision: 1,
      text: 'Pick rotated shape',
      type: 'spatial',
      skill: 'spatial',
      difficulty: 1000,
      imagePath: '/assets/spatial/diagram_01.png',
      imageOptions: ['/assets/spatial/diagram_01.png'],
      correctImageIndex: 0,
      explanation: 'Match.',
      active: true,
    });
    await SrcSession.create({
      userId: user._id,
      sprintId: 's_exp_1',
      sprintType: 'quick',
      mode: 'test',
      rated: true,
      studyDay: '2027-01-01',
      accuracy: 1,
      xpEarned: 40,
      responses: [{ questionId: q._id, answer: 0, correct: true, timeMs: 3000 }],
    });
    await SrcReview.create({
      userId: user._id,
      itemId: 'spatial_exp_1',
      revision: 1,
      lastSprintId: 's_exp_1',
      saved: true,
      dueDay: '2027-01-02',
    });

    // Export strictly study data (no email, no passwordHash, no auth tokens)
    const exported = await exportStudyData({
      conn: srcConn,
      userId: user._id.toString(),
      mediaDir: tmpMediaDir,
    });
    expect(exported.version).toBe(1);
    expect(exported.goal).toMatchObject({ dailyGoal: 20, dailyXPTarget: 50 });
    expect(exported.attempts).toHaveLength(1);
    expect(exported.reviewItems).toHaveLength(1);
    expect(exported.progress).toHaveLength(1);
    expect(exported.mediaManifest).toContain('diagram_01.png');
    expect(JSON.stringify(exported)).not.toContain('secret_hash_should_not_export');
    expect(JSON.stringify(exported)).not.toContain('owner@local.test');

    // Restore into a different database
    const dstConn = await mongoose.createConnection(restoredUri).asPromise();
    const DstUser = dstConn.model('User', User.schema);
    const DstQuestion = dstConn.model('Question', Question.schema);
    const DstSession = dstConn.model('QuizSession', QuizSession.schema);
    const DstReview = dstConn.model('ReviewItem', ReviewItem.schema);

    await DstUser.create(await SrcUser.findById(user._id).lean());
    await DstQuestion.create(await SrcQuestion.findById(q._id).lean());
    await DstSession.create(await SrcSession.findOne({ userId: user._id }).lean());
    await DstReview.create(await SrcReview.findOne({ userId: user._id }).lean());

    const check = await verifyRestore({
      sourceConn: srcConn,
      restoredConn: dstConn,
      mediaDir: tmpMediaDir,
    });
    expect(check.ok).toBe(true);
    expect(check.restoredCounts).toEqual(check.originalCounts);

    // Removing a referenced diagram MUST fail verifyRestore
    const emptyMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aptitude-empty-media-'));
    try {
      const failed = await verifyRestore({
        sourceConn: srcConn,
        restoredConn: dstConn,
        mediaDir: emptyMediaDir,
      });
      expect(failed.ok).toBe(false);
      expect(failed.missingImages).toContain('diagram_01.png');
    } finally {
      fs.rmSync(emptyMediaDir, { recursive: true, force: true });
    }

    await srcConn.close();
    await dstConn.close();
  });
});
