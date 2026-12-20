const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
process.env.DEV_MOCK_AUTH = 'false';
const app = require('../src/index');

let mongo;
beforeAll(async () => { mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); }, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });
afterEach(async () => { await mongoose.connection.dropDatabase(); });

test('register, access protected API, rotate, and logout', async () => {
  const registration = await request(app).post('/api/auth/register').send({ email: 'route@example.com', password: 'secure-pass-123', displayName: 'Route User' }).expect(201);
  expect(registration.body.refreshToken).toBeDefined();
  await request(app).get('/api/users/me').expect(401);
  await request(app).get('/api/users/me').set('Authorization', `Bearer ${registration.body.accessToken}`).expect(200);
  const refreshed = await request(app).post('/api/auth/refresh').send({ refreshToken: registration.body.refreshToken }).expect(200);
  await request(app).post('/api/auth/refresh').send({ refreshToken: registration.body.refreshToken }).expect(401);
  await request(app).post('/api/auth/logout').send({ refreshToken: refreshed.body.refreshToken }).expect(200);
});

test('login rejects unknown users and malformed access tokens are rejected', async () => {
  await request(app).post('/api/auth/login').send({ email: 'missing@example.com', password: 'wrong-password' }).expect(401);
  await request(app).get('/api/users/me').set('Authorization', 'Bearer malformed').expect(401);
});
