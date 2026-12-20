const jwt = require('jsonwebtoken');
const auth = require('../src/middleware/auth');

function runAuth(headers = {}, path = '/api/users/me') {
  const req = { path, method: 'GET', get: (name) => headers[name.toLowerCase()] };
  const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalled = false;
  auth(req, res, () => { nextCalled = true; });
  return { req, res, nextCalled };
}

test('accepts a valid JWT subject and rejects missing or malformed credentials', () => {
  process.env.DEV_MOCK_AUTH = 'false';
  const token = jwt.sign({}, process.env.JWT_ACCESS_SECRET, { subject: '507f1f77bcf86cd799439011', expiresIn: '5m' });
  expect(runAuth({ authorization: `Bearer ${token}` }).req.userId).toBe('507f1f77bcf86cd799439011');
  expect(runAuth().res.statusCode).toBe(401);
  expect(runAuth({ authorization: 'Bearer invalid' }).res.statusCode).toBe(401);
});

test('permits only explicitly enabled development mock mode', () => {
  process.env.DEV_MOCK_AUTH = 'true';
  process.env.NODE_ENV = 'development';
  expect(runAuth().req.userId).toBe(require('../src/middleware/mockUser').MOCK_USER_ID);
  const token = jwt.sign({}, process.env.JWT_ACCESS_SECRET, { subject: '507f1f77bcf86cd799439011', expiresIn: '5m' });
  expect(runAuth({ authorization: `Bearer ${token}` }).req.userId).toBe('507f1f77bcf86cd799439011');
  expect(runAuth({ authorization: 'Bearer invalid' }).res.statusCode).toBe(401);
  process.env.NODE_ENV = 'production';
  expect(runAuth().res.statusCode).toBe(401);
});

test('health and auth endpoints are public for liveness and sign-in', () => {
  expect(runAuth({}, '/api/auth/login').nextCalled).toBe(true);
  expect(runAuth({}, '/health').nextCalled).toBe(true);
});
