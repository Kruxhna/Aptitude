const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, Friend } = require('../src/models');
const friendsRoutes = require('../src/routes/friends');
const usersRoutes = require('../src/routes/users');

jest.setTimeout(60_000);

describe('Friends API & Social Opt-Out', () => {
  let mongoServer;
  let httpServer;
  let baseUrl;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.userId = req.headers['x-test-user-id'];
      next();
    });
    app.use(friendsRoutes);
    app.use(usersRoutes);
    app.use((err, _req, res, _next) => {
      res.status(err.status || 500).json({ error: err.message });
    });

    httpServer = http.createServer(app);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
        resolve();
      });
    });
  }, 120_000);

  afterEach(async () => {
    for (const key in mongoose.connection.collections) {
      await mongoose.connection.collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('supports add by email or username, list pending, accept, decline, remove, and opt-out', async () => {
    const alice = await User.create({ authId: 'f_alice', displayName: 'Alice', email: 'alice@example.com' });
    const bob = await User.create({ authId: 'f_bob', displayName: 'Bob', email: 'bob@example.com' });
    const carol = await User.create({ authId: 'f_carol', displayName: 'Carol', email: 'carol@example.com' });

    // Add by email
    const addByEmail = await axios.post(
      `${baseUrl}/api/friends/add`,
      { identifier: 'BOB@example.com' },
      { headers: { 'x-test-user-id': alice._id.toString() } }
    );
    expect(addByEmail.status).toBe(201);

    // Bob sees incoming request and accepts
    const bobRequests = await axios.get(`${baseUrl}/api/friends/requests`, {
      headers: { 'x-test-user-id': bob._id.toString() },
    });
    expect(bobRequests.data.requests).toHaveLength(1);
    const reqId = bobRequests.data.requests[0].id;

    const accepted = await axios.post(
      `${baseUrl}/api/friends/accept`,
      { friendRequestId: reqId },
      { headers: { 'x-test-user-id': bob._id.toString() } }
    );
    expect(accepted.status).toBe(200);

    const aliceList = await axios.get(`${baseUrl}/api/friends/list`, {
      headers: { 'x-test-user-id': alice._id.toString() },
    });
    expect(aliceList.data.friends.map((f) => f.displayName)).toContain('Bob');

    // Add Carol by username, then Carol declines via DELETE /:senderUserId
    await axios.post(
      `${baseUrl}/api/friends/add`,
      { identifier: 'carol' },
      { headers: { 'x-test-user-id': alice._id.toString() } }
    );
    const declined = await axios.delete(`${baseUrl}/api/friends/${alice._id.toString()}`, {
      headers: { 'x-test-user-id': carol._id.toString() },
    });
    expect(declined.status).toBe(200);
    expect(await Friend.findOne({ userId: alice._id, friendId: carol._id })).toBeNull();

    // Remove accepted friend Bob
    const removed = await axios.delete(`${baseUrl}/api/friends/${bob._id.toString()}`, {
      headers: { 'x-test-user-id': alice._id.toString() },
    });
    expect(removed.status).toBe(200);

    // Social opt-out hides friend leaderboard
    await axios.patch(
      `${baseUrl}/api/users/profile`,
      { socialOptOut: { friendLeaderboard: true } },
      { headers: { 'x-test-user-id': alice._id.toString() } }
    );
    const lb = await axios.get(`${baseUrl}/api/friends/leaderboard`, {
      headers: { 'x-test-user-id': alice._id.toString() },
    });
    expect(lb.data.optedOut).toBe(true);
    expect(lb.data.leaderboard).toEqual([]);
  });
});
