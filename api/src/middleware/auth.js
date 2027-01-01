const { verifyAccessToken } = require('../config/auth');
const { MOCK_USER_ID } = require('./mockUser');

module.exports = function authMiddleware(req, res, next) {
  if (
    req.path.startsWith('/api/auth/') ||
    req.path === '/health' ||
    req.path === '/api/health' ||
    req.path === '/ready' ||
    req.path === '/api/ready' ||
    req.method === 'OPTIONS'
  ) return next();
  const authHeader = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (authHeader) {
    if (!match) return res.status(401).json({ error: 'Authentication required' });
    try {
      const claims = verifyAccessToken(match[1]);
      req.userId = claims.sub;
      return next();
    } catch (_) {
      return res.status(401).json({ error: 'Invalid or expired access token' });
    }
  }
  if (process.env.DEV_MOCK_AUTH === 'true' && process.env.NODE_ENV !== 'production') {
    req.userId = MOCK_USER_ID;
    return next();
  }
  return res.status(401).json({ error: 'Authentication required' });
};
