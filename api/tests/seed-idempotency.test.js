const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { Question, PlacementQuestion } = require('../src/models');
const { seed } = require('../src/scripts/seed');
const { seed: batchSeed } = require('../src/scripts/batch-seed');
const { seedPlacement } = require('../src/scripts/seedPlacement');

jest.setTimeout(60_000);

describe('Idempotent Seeding (seed, batch-seed, seedPlacement)', () => {
  let mongoServer;
  let tmpDir;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-idem-'));
  }, 120_000);

  afterEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  test('seed.js run twice keeps identical IDs, counts, and contentHashes', async () => {
    await seed({ reset: false });
    const firstDocs = await Question.find({}).sort({ contentHash: 1 }).lean();
    expect(firstDocs).toHaveLength(20);

    await seed({ reset: false });
    const secondDocs = await Question.find({}).sort({ contentHash: 1 }).lean();
    expect(secondDocs).toHaveLength(20);
    expect(secondDocs.map((d) => String(d._id))).toEqual(firstDocs.map((d) => String(d._id)));
    expect(new Set(secondDocs.map((d) => d.contentHash)).size).toBe(20);
  });

  test('batch-seed.js is idempotent, reports updated/inserted/skipped, and rejects incomplete spatial records', async () => {
    const fixture = [
      {
        text: 'Valid Spatial Question',
        type: 'spatial',
        skill: 'spatial',
        difficulty: 1000,
        explanation: 'Complete spatial item.',
        imagePath: '/assets/spatial/main.png',
        imageOptions: ['/a.png', '/b.png', '/c.png', '/d.png'],
        correctImageIndex: 1,
      },
      {
        text: 'Broken Spatial Missing Option',
        type: 'spatial',
        skill: 'spatial',
        difficulty: 1000,
        explanation: 'Only 3 options should be rejected.',
        imagePath: '/assets/spatial/broken.png',
        imageOptions: ['/a.png', '/b.png', '/c.png'],
        correctImageIndex: 1,
      },
      {
        text: 'Broken Spatial Bad Index',
        type: 'spatial',
        skill: 'spatial',
        difficulty: 1000,
        explanation: 'Out of range index should be rejected.',
        imagePath: '/assets/spatial/broken2.png',
        imageOptions: ['/a.png', '/b.png', '/c.png', '/d.png'],
        correctImageIndex: 5,
      },
    ];
    fs.writeFileSync(path.join(tmpDir, 'bank_spatial_fixture.json'), JSON.stringify(fixture));

    const first = await batchSeed({ input: tmpDir, clear: false, 'dry-run': false });
    expect(first.totalInserted).toBe(1);
    expect(first.totalRejected).toBe(2);
    const docsAfterFirst = await Question.find({}).lean();
    expect(docsAfterFirst).toHaveLength(1);

    const second = await batchSeed({ input: tmpDir, clear: false, 'dry-run': false });
    expect(second.totalInserted).toBe(0);
    expect(second.totalUpdated).toBe(1);
    expect(second.totalRejected).toBe(2);
    const docsAfterSecond = await Question.find({}).lean();
    expect(docsAfterSecond).toHaveLength(1);
    expect(String(docsAfterSecond[0]._id)).toBe(String(docsAfterFirst[0]._id));
  });

  test('seedPlacement.js run twice preserves exact document _ids and counts unless reset=true', async () => {
    const first = await seedPlacement({ reset: false });
    expect(first.inserted).toBe(5);
    const firstDocs = await PlacementQuestion.find({}).sort({ skill: 1, prompt: 1 }).lean();
    expect(firstDocs).toHaveLength(5);

    const second = await seedPlacement({ reset: false });
    expect(second.inserted).toBe(0);
    expect(second.updated).toBe(5);
    const secondDocs = await PlacementQuestion.find({}).sort({ skill: 1, prompt: 1 }).lean();
    expect(secondDocs).toHaveLength(5);
    expect(secondDocs.map((d) => String(d._id))).toEqual(firstDocs.map((d) => String(d._id)));
  });
});
