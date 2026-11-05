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

module.exports = router;
