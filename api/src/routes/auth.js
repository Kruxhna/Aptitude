const express = require('express');
const router = express.Router();
const { registerUser, authenticateUser, rotateRefreshToken, revokeRefreshToken } = require('../services/authService');

function asyncRoute(handler) { return (req, res) => Promise.resolve(handler(req, res)).catch((error) => res.status(error.status || 500).json({ error: error.message || 'Authentication failed' })); }
router.post('/api/auth/register', asyncRoute(async (req, res) => res.status(201).json(await registerUser(req.body || {}))));
router.post('/api/auth/login', asyncRoute(async (req, res) => res.json(await authenticateUser(req.body || {}))));
router.post('/api/auth/refresh', asyncRoute(async (req, res) => {
  const token = req.body?.refreshToken;
  if (!token) return res.status(400).json({ error: 'Refresh token required' });
  return res.json(await rotateRefreshToken(token));
}));
router.post('/api/auth/logout', asyncRoute(async (req, res) => {
  if (req.body?.refreshToken) await revokeRefreshToken(req.body.refreshToken);
  return res.json({ success: true });
}));
module.exports = router;
