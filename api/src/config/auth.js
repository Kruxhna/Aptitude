const jwt = require('jsonwebtoken');

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getSecrets() {
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET || accessSecret;
  if (process.env.NODE_ENV === 'production' && (!accessSecret || !process.env.JWT_REFRESH_SECRET)) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required in production');
  }
  if (!accessSecret) throw new Error('JWT_ACCESS_SECRET is required');
  if (!refreshSecret) throw new Error('JWT_REFRESH_SECRET is required');
  return { accessSecret, refreshSecret };
}

function signAccessToken(userId) {
  const { accessSecret } = getSecrets();
  return jwt.sign({}, accessSecret, { subject: String(userId), expiresIn: ACCESS_TOKEN_TTL });
}

function verifyAccessToken(token) {
  const { accessSecret } = getSecrets();
  return jwt.verify(token, accessSecret);
}

function signRefreshToken(userId, tokenId, familyId, expiresAt) {
  const { refreshSecret } = getSecrets();
  return jwt.sign({ tokenId, familyId, kind: 'refresh' }, refreshSecret, {
    subject: String(userId), expiresIn: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
}

function verifyRefreshToken(token) {
  const { refreshSecret } = getSecrets();
  return jwt.verify(token, refreshSecret);
}

module.exports = { ACCESS_TOKEN_TTL, REFRESH_TOKEN_TTL_MS, signAccessToken, verifyAccessToken, signRefreshToken, verifyRefreshToken };
