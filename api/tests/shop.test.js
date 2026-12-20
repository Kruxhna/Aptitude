const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const express = require('express');
const http = require('http');
const axios = require('axios');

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
  const shopRoutes = require('../src/routes/shop');
  const mascotRoutes = require('../src/routes/mascot');

  const app = express();
  app.use(express.json());

  app.use(async (req, res, next) => {
    let testUser = await User.findOne({ authId: 'test_shop_user' });
    if (!testUser) {
      testUser = await User.create({
        authId: 'test_shop_user',
        displayName: 'Shop Tester',
        gems: 100,
        xpTotal: 500,
        streak: { current: 3, freezesAvailable: 1 },
        mascot: { activeCostume: 'DEFAULT', unlockedCostumes: ['DEFAULT'] },
      });
    }
    req.userId = testUser._id;
    next();
  });

  app.use(shopRoutes);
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
    authId: 'test_shop_user',
    displayName: 'Shop Tester',
    gems: 100,
    xpTotal: 500,
    streak: { current: 3, freezesAvailable: 1 },
    mascot: { activeCostume: 'DEFAULT', unlockedCostumes: ['DEFAULT'] },
  });
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany();
  }
});

describe('Unified Gem Economy & Shop', () => {
  test('GET /api/shop/catalog returns unified Gem-priced item catalog and user gems', async () => {
    const res = await axios.get(`${baseUrl}/api/shop/catalog`);
    expect(res.status).toBe(200);
    expect(res.data.gems).toBe(100);
    expect(Array.isArray(res.data.items)).toBe(true);
    expect(res.data.items.length).toBeGreaterThanOrEqual(4);

    const ids = res.data.items.map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'streak_freeze',
        'double_xp_15m',
        'double_xp_60m',
        'hint_pack_5',
        'DEFAULT',
        'WIZARD_HAT',
        'SPACE_HELMET',
        'GOLDEN_CROWN',
        'NERD_GLASSES',
        'SUPERHERO_CAPE',
      ])
    );
    for (const item of res.data.items) {
      expect(typeof item.priceGems).toBe('number');
      expect(item.priceXP).toBeUndefined();
      expect(item.costGems).toBeUndefined();
    }
  });

  test('POST /api/shop/buy-item atomically deducts gems, increments freeze, and logs GemTransaction', async () => {
    const res = await axios.post(`${baseUrl}/api/shop/buy-item`, {
      itemId: 'streak_freeze',
    });

    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(res.data.gems).toBe(50); // 100 - 50 = 50
    expect(res.data.freezesAvailable).toBe(2); // 1 + 1 = 2

    const user = await User.findOne({ authId: 'test_shop_user' });
    expect(user.xpTotal).toBe(500);
    const txn = await GemTransaction.findOne({ userId: user._id, refId: 'streak_freeze' });
    expect(txn).not.toBeNull();
    expect(txn.delta).toBe(-50);
    expect(txn.reason).toBe('PURCHASE');
    expect(txn.balanceAfter).toBe(50);
  });

  test('POST /api/shop/buy-item rejects when balance is insufficient', async () => {
    try {
      await axios.post(`${baseUrl}/api/shop/buy-item`, {
        itemId: 'WIZARD_HAT', // 150 gems, user has 100
      });
      throw new Error('Should have failed');
    } catch (err) {
      expect(err.response.status).toBe(400);
      expect(err.response.data.error).toContain('Insufficient gems');
    }

    const user = await User.findOne({ authId: 'test_shop_user' });
    expect(user.gems).toBe(100);
    expect(user.xpTotal).toBe(500);
  });

  test('POST /api/shop/buy-item purchases cosmetics via the shared Gem flow (never inventory)', async () => {
    await User.updateOne({ authId: 'test_shop_user' }, { gems: 500 });

    const res = await axios.post(`${baseUrl}/api/shop/buy-item`, {
      itemId: 'WIZARD_HAT',
    });
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    expect(res.data.gems).toBe(350); // 500 - 150
    expect(res.data.unlockedCostumes).toContain('WIZARD_HAT');
    expect(res.data.inventory.find((i) => i.itemId === 'WIZARD_HAT')).toBeUndefined();

    const user = await User.findOne({ authId: 'test_shop_user' });
    expect(user.xpTotal).toBe(500);
    const txn = await GemTransaction.findOne({ userId: user._id, refId: 'WIZARD_HAT' });
    expect(txn).not.toBeNull();
    expect(txn.delta).toBe(-150);
    expect(txn.reason).toBe('PURCHASE');
    expect(txn.balanceAfter).toBe(350);

    // Duplicate cosmetic purchase is rejected and never creates a second charge
    await expect(
      axios.post(`${baseUrl}/api/shop/buy-item`, { itemId: 'WIZARD_HAT' })
    ).rejects.toMatchObject({ response: { status: 400 } });
    expect(await GemTransaction.countDocuments({ userId: user._id })).toBe(1);

    // Cross-route parity: mascot route sees the unlocked costume
    const catalogRes = await axios.get(`${baseUrl}/api/mascot/costumes`);
    expect(catalogRes.data.unlockedCostumes).toContain('WIZARD_HAT');
    expect(catalogRes.data.gems).toBe(350);
  });

  test('POST /api/shop/buy-item accepts legacy cosmetic item IDs', async () => {
    await User.updateOne({ authId: 'test_shop_user' }, { gems: 500 });

    const res = await axios.post(`${baseUrl}/api/shop/buy-item`, {
      itemId: 'mascot_space_helmet',
    });
    expect(res.status).toBe(200);
    expect(res.data.gems).toBe(400); // 500 - 100
    expect(res.data.unlockedCostumes).toContain('SPACE_HELMET');
  });

  test('buying a boost stores it in inventory; activate-boost consumes it and extends active boosts', async () => {
    await User.updateOne({ authId: 'test_shop_user' }, { gems: 100 });

    const buy1 = await axios.post(`${baseUrl}/api/shop/buy-item`, {
      itemId: 'double_xp_15m',
    });
    expect(buy1.status).toBe(200);
    expect(buy1.data.gems).toBe(60); // 100 - 40
    expect(buy1.data.activeBoosts).toHaveLength(0);
    expect(buy1.data.inventory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: 'double_xp_15m', quantity: 1 }),
      ])
    );

    const activate1 = await axios.post(`${baseUrl}/api/shop/activate-boost`, {
      itemId: 'double_xp_15m',
    });
    expect(activate1.status).toBe(200);
    expect(activate1.data.activeBoosts).toHaveLength(1);
    expect(activate1.data.inventory.find((i) => i.itemId === 'double_xp_15m').quantity).toBe(0);
    const expiry1 = new Date(activate1.data.activeBoosts[0].expiresAt).getTime();
    expect(expiry1).toBeGreaterThan(Date.now());

    // Buy and activate a second boost — stacking rule extends expiry by 15 minutes
    await axios.post(`${baseUrl}/api/shop/buy-item`, { itemId: 'double_xp_15m' });
    const activate2 = await axios.post(`${baseUrl}/api/shop/activate-boost`, {
      itemId: 'double_xp_15m',
    });
    expect(activate2.status).toBe(200);
    expect(activate2.data.activeBoosts).toHaveLength(1);
    expect(activate2.data.inventory.find((i) => i.itemId === 'double_xp_15m').quantity).toBe(0);
    const expiry2 = new Date(activate2.data.activeBoosts[0].expiresAt).getTime();
    expect(expiry2 - expiry1).toBeCloseTo(15 * 60 * 1000, -3);
  });

  test('activate-boost rejects boosts that are not owned in inventory (free-boost exploit closed)', async () => {
    // No inventory entry at all
    await expect(
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'double_xp_15m' })
    ).rejects.toMatchObject({
      response: { status: 400, data: { error: 'Boost not owned in inventory' } },
    });

    // Zero-quantity inventory entry must also be rejected
    await User.updateOne(
      { authId: 'test_shop_user' },
      { inventory: [{ itemId: 'double_xp_15m', quantity: 0 }] }
    );
    await expect(
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'double_xp_15m' })
    ).rejects.toMatchObject({ response: { status: 400 } });

    const user = await User.findOne({ authId: 'test_shop_user' });
    expect(user.activeBoosts).toHaveLength(0);
    expect(user.inventory.find((i) => i.itemId === 'double_xp_15m').quantity).toBe(0);
  });

  test('concurrent activate-boost requests with quantity 1 activate exactly once', async () => {
    await User.updateOne(
      { authId: 'test_shop_user' },
      { inventory: [{ itemId: 'double_xp_15m', quantity: 1 }], activeBoosts: [] }
    );

    const results = await Promise.allSettled([
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'double_xp_15m' }),
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'double_xp_15m' }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.response.status).toBe(400);

    const user = await User.findOne({ authId: 'test_shop_user' });
    expect(user.activeBoosts).toHaveLength(1);
    expect(user.inventory.find((i) => i.itemId === 'double_xp_15m').quantity).toBe(0);
  });

  test('activate-boost rejects invalid or non-boost items', async () => {
    await expect(
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'streak_freeze' })
    ).rejects.toMatchObject({ response: { status: 400 } });
    await expect(
      axios.post(`${baseUrl}/api/shop/activate-boost`, { itemId: 'WIZARD_HAT' })
    ).rejects.toMatchObject({ response: { status: 400 } });
  });
});
