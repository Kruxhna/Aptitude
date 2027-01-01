const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { Question, PlacementQuestion } = require('../src/models');

jest.setTimeout(60_000);

describe('Verified Personal Starter Bank & Placement (T04)', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 120_000);

  afterEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('starter is reproducible: 40 verified items, 5 placement items with ₹240 fix, no mixed demo data', async () => {
    const starterPath = path.resolve(__dirname, '../content/starter.json');
    const placementPath = path.resolve(__dirname, '../content/placement.json');
    expect(fs.existsSync(starterPath)).toBe(true);
    expect(fs.existsSync(placementPath)).toBe(true);

    const { seedPersonal } = require('../src/scripts/seed-personal');
    const firstRun = await seedPersonal();
    const secondRun = await seedPersonal();

    expect(firstRun.inserted).toBe(40);
    expect(secondRun.inserted).toBe(0);
    expect(secondRun.skipped).toBe(40);

    const activeQuestions = await Question.find({ active: true }).lean();
    expect(activeQuestions).toHaveLength(40);

    const counts = activeQuestions.reduce((acc, q) => {
      acc[q.skill] = (acc[q.skill] || 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({ verbal: 10, quantitative: 10, logical: 10, spatial: 10 });

    const spatialDir = path.resolve(__dirname, '../content/spatial');
    for (const q of activeQuestions) {
      expect(q.itemId).toBeTruthy();
      expect(q.revision).toBe(1);
      expect(q.source).toBeTruthy();
      expect(q.reviewedAt).toBeTruthy();
      if (q.type === 'spatial') {
        const urls = [q.imagePath, ...(q.imageOptions || [])];
        expect(urls).toHaveLength(5);
        for (const url of urls) {
          const file = path.basename(url);
          const full = path.join(spatialDir, file);
          expect(fs.existsSync(full)).toBe(true);
          expect(fs.statSync(full).size).toBeGreaterThan(0);
        }
      }
    }

    const placement = await PlacementQuestion.find({ isPlacement: true }).lean();
    expect(placement).toHaveLength(5);
    const allBScore = placement.filter((q) => q.correctIndex === 1).length;
    expect(allBScore).toBeLessThan(5);

    const shopkeeper = placement.find((q) => /shopkeeper/i.test(q.prompt));
    expect(shopkeeper).toBeDefined();
    expect(shopkeeper.options[shopkeeper.correctIndex]).toBe('₹240');
  });

  test('refuses importing into a database with mixed unreviewed demo items', async () => {
    const { seedPersonal } = require('../src/scripts/seed-personal');
    await Question.create({
      text: 'Legacy demo question',
      type: 'mcq',
      skill: 'verbal',
      difficulty: 1000,
      options: ['a', 'b', 'c', 'd'],
      correctOptionIndex: 0,
      explanation: 'Demo only.',
      active: true,
    });

    await expect(seedPersonal()).rejects.toThrow(/mixed|demo|unreviewed/i);
    expect(await Question.countDocuments({})).toBe(1);
  });

  test('generate-spatial refuses mislabeled folding and projection templates', async () => {
    const os = require('os');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spatial-test-'));
    const { generateSpatial } = require('../src/scripts/generate-spatial');
    try {
      await expect(
        generateSpatial({
          count: '1',
          slots: [{ conceptId: 'paper-folding-cuts', level: 2, count: 1 }],
          output: tmpDir,
          'images-dir': tmpDir,
        })
      ).rejects.toThrow(/folding|projection|template/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
