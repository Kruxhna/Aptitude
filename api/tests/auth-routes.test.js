const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
process.env.DEV_MOCK_AUTH = 'false';
const app = require('../src/index');

let mongo;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await require('../src/models/User').init();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });
afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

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

test('register succeeds alongside seeded mock user, handles 409 duplicate, 400 validation details, and web CORS preflight', async () => {
  const User = require('../src/models/User');
  const { MOCK_USER_ID } = require('../src/middleware/mockUser');
  await User.create({ _id: MOCK_USER_ID, authId: 'mock-dev-user', displayName: 'Mock User' });

  const preflight = await request(app)
    .options('/api/auth/register')
    .set('Origin', 'http://localhost:8081')
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'Content-Type, Authorization');
  expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:8081');

  const created = await request(app)
    .post('/api/auth/register')
    .send({ displayName: 'krushna', email: 'Test@Example.com', password: 'password123' })
    .expect(201);
  expect(created.body.accessToken).toBeDefined();
  expect(created.body.user.email).toBe('test@example.com');

  const dup = await request(app)
    .post('/api/auth/register')
    .send({ displayName: 'krushna', email: 'test@example.com', password: 'password123' })
    .expect(409);
  expect(dup.body).toEqual(
    expect.objectContaining({
      error: 'An account with this email already exists',
      code: 'EMAIL_ALREADY_EXISTS',
    })
  );

  const badPass = await request(app)
    .post('/api/auth/register')
    .send({ displayName: 'krushna', email: 'short@example.com', password: 'short' })
    .expect(400);
  expect(badPass.body.error).toBe('Validation failed');
  expect(badPass.body.details[0].message).toContain('at least 8 characters');

  const badEmail = await request(app)
    .post('/api/auth/register')
    .send({ displayName: 'krushna', email: 'not-an-email', password: 'password123' })
    .expect(400);
  expect(badEmail.body.details[0].message).toContain('valid email');

  const missingName = await request(app)
    .post('/api/auth/register')
    .send({ displayName: '   ', email: 'noname@example.com', password: 'password123' })
    .expect(400);
  expect(missingName.body.details[0].message).toContain('Display name');
});
