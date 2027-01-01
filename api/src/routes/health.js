const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();
const { checkReplicaPrimary } = require('../config/db');
const redisClient = require('../config/redis');

const STARTER_PACK_PATH = path.resolve(__dirname, '../../content/starter.json');
const STARTER_SPATIAL_DIR = path.resolve(__dirname, '../../content/spatial');

function checkRequiredSpatialAssets() {
  if (!fs.existsSync(STARTER_PACK_PATH)) {
    return { ready: false, missing: ['content/starter.json'] };
  }
  const items = JSON.parse(fs.readFileSync(STARTER_PACK_PATH, 'utf8'));
  const missing = [];
  for (const item of items) {
    if (item.type !== 'spatial' || !item.active) continue;
    for (const url of [item.imagePath, ...(item.imageOptions || [])]) {
      const fullPath = path.join(STARTER_SPATIAL_DIR, path.basename(String(url)));
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).size === 0) {
        missing.push(path.basename(String(url)));
      }
    }
  }
  return { ready: missing.length === 0, missing: missing.slice(0, 10) };
}

/**
 * GET /health
 * Liveness probe for Docker Compose and monitoring.
 */
const handleHealth = (req, res) => {
  res.json({
    status: 'ok',
    service: 'api',
    timestamp: new Date().toISOString(),
  });
};

/**
 * GET /ready
 * Readiness probe verifying writable replica-set primary, real Redis, and required starter media.
 */
const handleReady = async (req, res) => {
  const mongo = await checkReplicaPrimary();
  let redis = { ready: false, isMock: Boolean(redisClient.isMock) };
  try {
    const pong = await redisClient.ping();
    redis = { ready: pong === 'PONG' && !redisClient.isMock, isMock: Boolean(redisClient.isMock) };
  } catch (err) {
    redis = { ready: false, isMock: Boolean(redisClient.isMock), reason: err.message };
  }
  const spatialAssets = checkRequiredSpatialAssets();

  const ready = mongo.ready && redis.ready && spatialAssets.ready;
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    mongo,
    redis,
    spatialAssets,
    timestamp: new Date().toISOString(),
  });
};

router.get('/health', handleHealth);
router.get('/api/health', handleHealth);
router.get('/ready', handleReady);
router.get('/api/ready', handleReady);

module.exports = router;
