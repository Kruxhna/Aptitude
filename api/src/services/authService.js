const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { REFRESH_TOKEN_TTL_MS, signAccessToken, signRefreshToken, verifyRefreshToken } = require('../config/auth');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const safeUser = (user) => ({ id: user._id.toString(), displayName: user.displayName, email: user.email });

async function issueTokenPair(user, familyId = crypto.randomUUID()) {
  const now = new Date();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const tokenId = crypto.randomUUID();
  const refreshToken = signRefreshToken(user._id, tokenId, familyId, expiresAt);
  await User.updateOne({ _id: user._id }, { $pull: { refreshTokens: { expiresAt: { $lte: now } } } });
  await User.updateOne({ _id: user._id }, {
    $push: { refreshTokens: { tokenHash: hashToken(refreshToken), familyId, expiresAt, revokedAt: null } },
  });
  return { accessToken: signAccessToken(user._id), refreshToken, user: safeUser(user) };
}

async function registerUser({ email, password, displayName }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail) || typeof password !== 'string' || password.length < 10 || password.length > 72) {
    const error = new Error('Email or password does not meet requirements'); error.status = 400; throw error;
  }
  const user = new User({ authId: normalizedEmail, email: normalizedEmail, displayName: String(displayName || '').trim().slice(0, 50) || normalizedEmail.split('@')[0], passwordHash: await bcrypt.hash(password, 12) });
  try { await user.save(); } catch (error) {
    if (error.code === 11000) { const duplicate = new Error('Unable to register with those details'); duplicate.status = 409; throw duplicate; }
    throw error;
  }
  return issueTokenPair(user);
}

async function authenticateUser({ email, password }) {
  const user = await User.findOne({ email: String(email || '').trim().toLowerCase() }).select('+passwordHash');
  if (!user || !user.passwordHash || !await bcrypt.compare(String(password || ''), user.passwordHash)) {
    const error = new Error('Invalid email or password'); error.status = 401; throw error;
  }
  return issueTokenPair(user);
}

async function rotateRefreshToken(token) {
  let claims;
  try { claims = verifyRefreshToken(token); } catch (_) { const error = new Error('Invalid refresh token'); error.status = 401; throw error; }
  if (claims.kind !== 'refresh' || !claims.tokenId || !claims.familyId) { const error = new Error('Invalid refresh token'); error.status = 401; throw error; }
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  const tokenId = crypto.randomUUID();
  const nextRefreshToken = signRefreshToken(claims.sub, tokenId, claims.familyId, expiresAt);
  const nextRecord = { tokenHash: hashToken(nextRefreshToken), familyId: claims.familyId, expiresAt, revokedAt: null };
  const rotated = await User.findOneAndUpdate(
    {
      _id: claims.sub,
      refreshTokens: { $elemMatch: { tokenHash, familyId: claims.familyId, revokedAt: null, expiresAt: { $gt: now } } },
    },
    [{ $set: { refreshTokens: { $concatArrays: [
      { $map: {
        input: { $ifNull: ['$refreshTokens', []] },
        as: 'entry',
        in: { $cond: [
          { $and: [
            { $eq: ['$$entry.tokenHash', tokenHash] },
            { $eq: ['$$entry.familyId', claims.familyId] },
            { $eq: ['$$entry.revokedAt', null] },
          ] },
          { $mergeObjects: ['$$entry', { revokedAt: now }] },
          '$$entry',
        ] },
      } },
      [nextRecord],
    ] } } }],
    { new: true }
  );
  if (!rotated) {
    await User.updateOne(
      { _id: claims.sub },
      { $set: { 'refreshTokens.$[token].revokedAt': now } },
      { arrayFilters: [{ 'token.familyId': claims.familyId, 'token.revokedAt': null }] }
    );
    const error = new Error('Invalid refresh token'); error.status = 401; throw error;
  }
  return { accessToken: signAccessToken(rotated._id), refreshToken: nextRefreshToken, user: safeUser(rotated) };
}

async function revokeRefreshToken(token) {
  try {
    const claims = verifyRefreshToken(token);
    const user = await User.findById(claims.sub);
    if (!user) return;
    const hash = hashToken(token);
    const entry = user.refreshTokens.find((item) => item.tokenHash === hash);
    if (entry) { entry.revokedAt = new Date(); await user.save(); }
  } catch (_) { /* Logout is idempotent, including for expired tokens. */ }
}

module.exports = { registerUser, authenticateUser, issueTokenPair, rotateRefreshToken, revokeRefreshToken };
