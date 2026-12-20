const jwt = require('jsonwebtoken');

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEV_ACCESS_SECRET = 'dev-only-jwt-access-secret-change-in-production';
const DEV_REFRESH_SECRET = 'dev-only-jwt-refresh-secret-change-in-production';
let warnedDevSecrets = false;

function getSecrets() {
  const isProd = process.env.NODE_ENV === 'production';
  const envAccess = process.env.JWT_ACCESS_SECRET;
  const envRefresh = process.env.JWT_REFRESH_SECRET;
  if (isProd && (!envAccess || !envRefresh)) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are required in production');
  }
  const accessSecret = envAccess || DEV_ACCESS_SECRET;
  const refreshSecret = envRefresh || envAccess || DEV_REFRESH_SECRET;
  if ((!envAccess || !envRefresh) && !warnedDevSecrets) {
    warnedDevSecrets = true;
    console.warn('[Auth] JWT_ACCESS_SECRET/JWT_REFRESH_SECRET missing; using dev-only fallback secret.');
  }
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
