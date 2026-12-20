const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const { registerUser, authenticateUser, rotateRefreshToken, revokeRefreshToken } = require('../src/services/authService');

let mongo;
beforeAll(async () => { mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri()); }, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });
afterEach(async () => { await User.deleteMany({}); });

test('register hashes passwords and persists only a refresh token hash', async () => {
  const result = await registerUser({ email: ' Learner@Example.com ', password: 'secure-pass-123', displayName: 'Learner' });
  const user = await User.findById(result.user.id).select('+passwordHash');
  expect(user.email).toBe('learner@example.com');
  expect(user.passwordHash).not.toBe('secure-pass-123');
  expect(user.refreshTokens[0].tokenHash).not.toBe(result.refreshToken);
  expect(JSON.stringify(user)).not.toContain('secure-pass-123');
});

test('login has generic invalid credentials and refresh rotation rejects replay', async () => {
  const first = await registerUser({ email: 'learner@example.com', password: 'secure-pass-123', displayName: 'Learner' });
  await expect(authenticateUser({ email: 'learner@example.com', password: 'wrong-pass-123' })).rejects.toMatchObject({ status: 401, message: 'Invalid email or password' });
  const second = await rotateRefreshToken(first.refreshToken);
  await expect(rotateRefreshToken(first.refreshToken)).rejects.toMatchObject({ status: 401 });
  const user = await User.findById(first.user.id);
  expect(user.refreshTokens.filter((entry) => entry.familyId === user.refreshTokens[0].familyId).every((entry) => entry.revokedAt)).toBe(true);
  await revokeRefreshToken(second.refreshToken);
});

test('access token contains only the user subject and expires', async () => {
  const result = await registerUser({ email: 'token@example.com', password: 'secure-pass-123', displayName: 'Token' });
  const { verifyAccessToken } = require('../src/config/auth');
  const claims = verifyAccessToken(result.accessToken);
  expect(claims.sub).toBe(result.user.id);
  expect(claims.exp).toBeGreaterThan(claims.iat);
  expect(claims.password).toBeUndefined();
});

test('concurrent refreshes consume the token once and revoke the family on replay', async () => {
  const first = await registerUser({ email: 'race@example.com', password: 'secure-pass-123', displayName: 'Race' });
  const outcomes = await Promise.allSettled([
    rotateRefreshToken(first.refreshToken),
    rotateRefreshToken(first.refreshToken),
  ]);
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  const issued = outcomes.find((result) => result.status === 'fulfilled').value;
  await expect(rotateRefreshToken(issued.refreshToken)).rejects.toMatchObject({ status: 401 });
});

test('accepts 8-character password, rejects shorter passwords, and returns EMAIL_ALREADY_EXISTS on duplicate', async () => {
  await registerUser({ email: 'eight@example.com', password: 'eightchr', displayName: 'Eight' });
  await expect(
    registerUser({ email: 'eight@example.com', password: 'eightchr', displayName: 'Eight' })
  ).rejects.toMatchObject({ status: 409, code: 'EMAIL_ALREADY_EXISTS' });
  await expect(
    registerUser({ email: 'seven@example.com', password: 'sevench', displayName: 'Seven' })
  ).rejects.toMatchObject({ status: 400, message: 'Validation failed' });
});

test('dev JWT fallback works without env secrets while production still throws', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAccess = process.env.JWT_ACCESS_SECRET;
  const prevRefresh = process.env.JWT_REFRESH_SECRET;
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    delete process.env.JWT_ACCESS_SECRET;
    delete process.env.JWT_REFRESH_SECRET;
    process.env.NODE_ENV = 'development';
    const { signAccessToken, verifyAccessToken } = require('../src/config/auth');
    const token = signAccessToken('dev-user-id');
    expect(verifyAccessToken(token).sub).toBe('dev-user-id');

    process.env.NODE_ENV = 'production';
    expect(() => signAccessToken('prod-user-id')).toThrow('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required in production');
  } finally {
    warnSpy.mockRestore();
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAccess === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = prevAccess;
    if (prevRefresh === undefined) delete process.env.JWT_REFRESH_SECRET;
    else process.env.JWT_REFRESH_SECRET = prevRefresh;
  }
});
