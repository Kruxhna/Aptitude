const { signAccessToken } = require('../src/config/auth');

test('production requires explicit signing secrets', () => {
  const previous = { mode: process.env.NODE_ENV, access: process.env.JWT_ACCESS_SECRET, refresh: process.env.JWT_REFRESH_SECRET };
  process.env.NODE_ENV = 'production';
  delete process.env.JWT_ACCESS_SECRET;
  delete process.env.JWT_REFRESH_SECRET;
  expect(() => signAccessToken('user')).toThrow(/JWT_ACCESS_SECRET and JWT_REFRESH_SECRET/);
  process.env.NODE_ENV = previous.mode;
  process.env.JWT_ACCESS_SECRET = previous.access;
  process.env.JWT_REFRESH_SECRET = previous.refresh;
});
