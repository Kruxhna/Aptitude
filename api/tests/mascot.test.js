const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const express = require('express');
const http = require('http');

let mongoServer;
let server;
let baseUrl;
let User;
let GemTransaction;

jest.setTimeout(60_000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);

  User = require('../src/models/User');
  GemTransaction = require('../src/models/GemTransaction');
  const mascotRoutes = require('../src/routes/mascot');

  const app = express();
  app.use(express.json());

  // Test middleware that sets req.userId
  app.use(async (req, res, next) => {
    let testUser = await User.findOne({ authId: 'test_mascot_user' });
    if (!testUser) {
      testUser = await User.create({
        authId: 'test_mascot_user',
        displayName: 'Mascot Tester',
        xpTotal: 1200,
        gems: 1000,
        mascot: {
          activeCostume: 'DEFAULT',
          unlockedCostumes: ['DEFAULT'],
        },
      });
    }
    req.userId = testUser._id;
    next();
  });

  app.use(mascotRoutes);

  await new Promise((resolve) => {
    server = http.createServer(app).listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await User.create({
    authId: 'test_mascot_user',
    displayName: 'Mascot Tester',
    xpTotal: 1200,
    gems: 1000,
    mascot: {
      activeCostume: 'DEFAULT',
      unlockedCostumes: ['DEFAULT'],
    },
  });
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany();
  }
});

describe('Mascot & Costumes Endpoints (Gem Economy)', () => {
  test('GET /api/mascot/costumes returns unified Gem catalog with ownership status', async () => {
    const res = await fetch(`${baseUrl}/api/mascot/costumes`);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Array.isArray(body.costumes)).toBe(true);
    expect(body.costumes.length).toBeGreaterThanOrEqual(6);
    expect(body.activeCostume).toBe('DEFAULT');
    expect(body.unlockedCostumes).toContain('DEFAULT');
    expect(body.gems).toBe(1000);
    expect(body.xpBalance).toBeUndefined();

    const defaultCostume = body.costumes.find((c) => c.id === 'DEFAULT');
    expect(defaultCostume.isUnlocked).toBe(true);
    expect(defaultCostume.isEquipped).toBe(true);
    expect(defaultCostume.priceGems).toBe(0);

    const crown = body.costumes.find((c) => c.id === 'GOLDEN_CROWN');
    expect(crown).toBeDefined();
    expect(crown.isUnlocked).toBe(false);
    expect(crown.isEquipped).toBe(false);
    expect(crown.priceGems).toBe(300);
    expect(crown.priceXP).toBeUndefined();

    // Legacy IDs are not exposed as separate catalog items
    expect(body.costumes.find((c) => c.id === 'GRAD_CAP')).toBeUndefined();
    expect(body.costumes.find((c) => c.id === 'ASTRONAUT_HELMET')).toBeUndefined();
  });

  test('POST /api/mascot/costumes/purchase unlocks costume with Gems, logs GemTransaction, and never decrements XP', async () => {
    const res = await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'GOLDEN_CROWN' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.unlockedCostumes).toContain('GOLDEN_CROWN');
    expect(body.gems).toBe(700); // 1000 - 300
    expect(body.xpBalance).toBeUndefined();

    const user = await User.findOne({ authId: 'test_mascot_user' });
    expect(user.gems).toBe(700);
    expect(user.xpTotal).toBe(1200);
    expect(user.mascot.unlockedCostumes).toContain('GOLDEN_CROWN');

    const txn = await GemTransaction.findOne({
      userId: user._id,
      refId: 'GOLDEN_CROWN',
    });
    expect(txn).not.toBeNull();
    expect(txn.delta).toBe(-300);
    expect(txn.reason).toBe('PURCHASE');
    expect(txn.balanceAfter).toBe(700);

    // Duplicate purchase returns 400 and does not charge again
    const resDuplicate = await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'GOLDEN_CROWN' }),
    });

    expect(resDuplicate.status).toBe(400);
    const afterDuplicate = await User.findById(user._id);
    expect(afterDuplicate.gems).toBe(700);
    expect(await GemTransaction.countDocuments({ userId: user._id })).toBe(1);
  });

  test('POST /api/mascot/costumes/purchase accepts legacy costume aliases and charges the canonical item once', async () => {
    const res = await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'ASTRONAUT_HELMET' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.unlockedCostumes).toContain('SPACE_HELMET');
    expect(body.unlockedCostumes).not.toContain('ASTRONAUT_HELMET');
    expect(body.gems).toBe(900); // 1000 - 100
    expect(body.item.id).toBe('SPACE_HELMET');
  });

  test('POST /api/mascot/costumes/purchase fails with 400 when Gems are insufficient and leaves XP untouched', async () => {
    await User.updateOne({ authId: 'test_mascot_user' }, { gems: 50 });

    const res = await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'SPACE_HELMET' }), // costs 100 Gems
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Insufficient gems');

    const user = await User.findOne({ authId: 'test_mascot_user' });
    expect(user.gems).toBe(50);
    expect(user.xpTotal).toBe(1200);
    expect(user.mascot.unlockedCostumes).not.toContain('SPACE_HELMET');
  });

  test('legacy persisted costume IDs are normalized on read and cannot be purchased twice', async () => {
    await User.updateOne(
      { authId: 'test_mascot_user' },
      {
        mascot: {
          activeCostume: 'ASTRONAUT_HELMET',
          unlockedCostumes: ['DEFAULT', 'ASTRONAUT_HELMET', 'GRAD_CAP'],
        },
      }
    );

    const catalogRes = await fetch(`${baseUrl}/api/mascot/costumes`);
    const catalog = await catalogRes.json();
    expect(catalog.activeCostume).toBe('SPACE_HELMET');
    expect(catalog.unlockedCostumes).toEqual(
      expect.arrayContaining(['DEFAULT', 'SPACE_HELMET', 'GOLDEN_CROWN'])
    );
    expect(catalog.unlockedCostumes).not.toContain('ASTRONAUT_HELMET');
    expect(catalog.unlockedCostumes).not.toContain('GRAD_CAP');

    const purchaseRes = await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'ASTRONAUT_HELMET' }),
    });
    expect(purchaseRes.status).toBe(400);
    const user = await User.findOne({ authId: 'test_mascot_user' });
    expect(user.gems).toBe(1000);
  });

  test('POST /api/mascot/costumes/equip equips an unlocked costume', async () => {
    await fetch(`${baseUrl}/api/mascot/costumes/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'WIZARD_HAT' }),
    });

    const equipRes = await fetch(`${baseUrl}/api/mascot/costumes/equip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'WIZARD_HAT' }),
    });

    expect(equipRes.status).toBe(200);
    const equipBody = await equipRes.json();
    expect(equipBody.success).toBe(true);
    expect(equipBody.activeCostume).toBe('WIZARD_HAT');
    expect(equipBody.gems).toBe(850); // 1000 - 150
  });

  test('POST /api/mascot/costumes/equip rejects equipping locked costumes with 403', async () => {
    const equipRes = await fetch(`${baseUrl}/api/mascot/costumes/equip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'WIZARD_HAT' }),
    });

    expect(equipRes.status).toBe(403);
    const body = await equipRes.json();
    expect(body.error).toContain('not been unlocked');
  });

  test('POST /api/mascot/costumes/equip rejects unknown costumes with 400', async () => {
    const equipRes = await fetch(`${baseUrl}/api/mascot/costumes/equip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ costumeId: 'NOT_A_COSTUME' }),
    });

    expect(equipRes.status).toBe(400);
  });
});
