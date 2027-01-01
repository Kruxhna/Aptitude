require('dotenv').config();

const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');

const { connectDB } = require('./config/db');
const redis = require('./config/redis');
const { initQueue, registerRepeatableJobs, closeQueue } = require('./config/queue');
const { initWorkerHandlers } = require('./services/workerHandlers');
const { initBattleEngine } = require('./services/battleEngine');
const { retryPendingSprintEffects } = require('./services/sprintEffects');
const authMiddleware = require('./middleware/auth');

// Route imports
const healthRoutes = require('./routes/health');
const sprintRoutes = require('./routes/sprint');
const userRoutes = require('./routes/users');
const leaderboardRoutes = require('./routes/leaderboard');
const analyticsRoutes = require('./routes/analytics');
const onboardingRoutes = require('./routes/onboarding');
const friendRoutes = require('./routes/friends');
const leagueRoutes = require('./routes/leagues');
const pathRoutes = require('./routes/path');
const mascotRoutes = require('./routes/mascot');
const shopRoutes = require('./routes/shop');
const notificationRoutes = require('./routes/notifications');
const authRoutes = require('./routes/auth');
const reviewRoutes = require('./routes/review');

const app = express();
const PORT = process.env.API_PORT || 3000;

// --- Middleware ---
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const corsOrigins = (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: process.env.NODE_ENV === 'production' ? corsOrigins : true }));
app.use(express.json());
app.use((req, res, next) => req.path.startsWith('/api/') ? authMiddleware(req, res, next) : next());

// --- Static Assets (Spatial Images with 7-day immutable caching) ---
const publicDir = fs.existsSync(path.join(__dirname, '../../public'))
  ? path.join(__dirname, '../../public')
  : path.join(__dirname, '../public');
const staticConfig = {
  maxAge: '7d',
  immutable: true,
  etag: true,
  lastModified: true,
};
const contentSpatialDir = path.join(__dirname, '../content/spatial');
if (fs.existsSync(contentSpatialDir)) {
  app.use('/spatial', express.static(contentSpatialDir, staticConfig));
  app.use('/assets/spatial', express.static(contentSpatialDir, staticConfig));
}
app.use(express.static(publicDir, staticConfig));
app.use('/spatial', express.static(path.join(publicDir, 'spatial'), staticConfig));
app.use('/assets/spatial', express.static(path.join(publicDir, 'spatial'), staticConfig));

// --- Routes ---
app.use(healthRoutes);
app.use(authRoutes);
app.use(sprintRoutes);
app.use(userRoutes);
app.use(leaderboardRoutes);
app.use(analyticsRoutes.router);
app.use(onboardingRoutes);
app.use(friendRoutes);
app.use(leagueRoutes);
app.use(pathRoutes);
app.use(mascotRoutes);
app.use(shopRoutes);
app.use(notificationRoutes);
app.use(reviewRoutes);

// --- Error Handler ---
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
    ...(err.code ? { code: err.code } : {}),
  });
});

const server = http.createServer(app);

// --- Start Server ---
async function start() {
  if (process.env.NODE_ENV === 'production') {
    require('./config/auth').signAccessToken('startup-validation');
    if (!process.env.CORS_ORIGINS) throw new Error('CORS_ORIGINS is required in production');
  }
  await connectDB();
  void retryPendingSprintEffects().catch((err) => {
    console.warn('[SprintEffects] Startup retry failed:', err.message);
  });
  const effectsTimer = setInterval(() => {
    void retryPendingSprintEffects().catch(() => {});
  }, 60_000);
  if (typeof effectsTimer.unref === 'function') effectsTimer.unref();

  // Initialize BullMQ Queue & Worker Handlers
  initQueue();
  initWorkerHandlers();

  // Register repeatable UTC schedules (no-op in test/mock mode)
  try {
    const repeatableResult = await registerRepeatableJobs();
    if (repeatableResult.skipped) {
      console.log('✓ BullMQ repeatable jobs skipped (test/mock mode or disabled)');
    } else {
      console.log(
        `✓ BullMQ repeatable jobs registered: ${repeatableResult.registered
          .map((r) => r.name)
          .join(', ')}`
      );
    }
  } catch (err) {
    console.error('[Startup] Failed to register repeatable jobs:', err.message);
  }

  // Initialize 1v1 WebSocket Battle Engine
  initBattleEngine(server);

  server.listen(PORT, () => {
    console.log(`✓ API server & WebSockets running on port ${PORT}`);
  });
}

// Graceful shutdown: close BullMQ Worker/Queue connections cleanly.
let isShuttingDown = false;
async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n${signal} received. Shutting down gracefully...`);

  try {
    await closeQueue();
  } catch (err) {
    console.error('[Shutdown] Error closing BullMQ queue:', err.message);
  }

  server.close(() => {
    process.exit(0);
  });
  // Force-exit safety net if open connections keep the server alive.
  setTimeout(() => process.exit(0), 5000).unref();
}

if (process.env.NODE_ENV !== 'test') {
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

// In test mode we export app without binding port
if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('Failed to start API server:', err);
    process.exit(1);
  });
}

module.exports = app;
module.exports.server = server;
