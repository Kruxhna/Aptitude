const express = require('express');
const router = express.Router();

/**
 * GET /health
 * Health check endpoint for Docker Compose and monitoring.
 */
const handleHealth = (req, res) => {
  res.json({
    status: 'ok',
    service: 'api',
    timestamp: new Date().toISOString(),
  });
};

router.get('/health', handleHealth);
router.get('/api/health', handleHealth);

const mongoose = require('mongoose');
const redis = require('../config/redis');
const { checkMedia } = require('../services/studyMedia');

async function checkReadiness(connection, cache, media) {
  const hello = await connection.db.admin().command({hello:1});
  if (!hello.setName || !hello.isWritablePrimary || cache.isMock) return false;
  return await cache.ping() === 'PONG' && await media();
}

router.get('/ready', async (req,res)=>{
  try {
    if (await checkReadiness(mongoose.connection, redis, checkMedia)) {
      return res.json({status:'ready'});
    }
  } catch (err) {
    console.warn('Readiness check failed:',err.message);
  }
  res.status(503).json({status:'unavailable'});
});
module.exports = router;
module.exports.checkReadiness = checkReadiness;
