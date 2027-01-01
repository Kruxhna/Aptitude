const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { User, Question, QuizSession, ReviewItem } = require('../models');

function extractMediaName(urlOrPath) {
  if (!urlOrPath || typeof urlOrPath !== 'string') return null;
  const cleaned = urlOrPath.split('?')[0].trim();
  if (!cleaned) return null;
  return path.basename(cleaned);
}

/**
 * Exports study-only learner data (never email, passwordHash, authId, or tokens).
 */
async function exportStudyData({ conn, userId, mediaDir }) {
  const dbConn = conn || mongoose.connection;
  const UserModel = dbConn.models.User || dbConn.model('User', User.schema);
  const QuestionModel = dbConn.models.Question || dbConn.model('Question', Question.schema);
  const SessionModel = dbConn.models.QuizSession || dbConn.model('QuizSession', QuizSession.schema);
  const ReviewModel = dbConn.models.ReviewItem || dbConn.model('ReviewItem', ReviewItem.schema);

  const user = await UserModel.findById(userId)
    .select('dailyGoal dailyXPTarget goalSetAt timezone streak pathProgress elo')
    .lean();
  if (!user) {
    throw new Error(`User not found: ${userId}`);
  }

  const [sessions, reviewItems, questions] = await Promise.all([
    SessionModel.find({ userId })
      .select('sprintId sprintType mode nodeId rated timezone studyDay accuracy totalTimeMs xpEarned ratingsAfter completedAt responses')
      .sort({ completedAt: 1 })
      .lean(),
    ReviewModel.find({ userId })
      .select('itemId revision lastSprintId skill conceptId reason saved reported missed retired dueDay correctDays snapshot')
      .lean(),
    QuestionModel.find({ active: true }).select('imagePath imageOptions').lean(),
  ]);

  const mediaSet = new Set();
  const collectMedia = (obj) => {
    const p = extractMediaName(obj?.imagePath);
    if (p) mediaSet.add(p);
    if (Array.isArray(obj?.imageOptions)) {
      for (const opt of obj.imageOptions) {
        const name = extractMediaName(opt);
        if (name) mediaSet.add(name);
      }
    }
  };
  questions.forEach(collectMedia);
  sessions.forEach((s) => (s.responses || []).forEach(collectMedia));
  reviewItems.forEach((r) => collectMedia(r.snapshot));

  const mediaManifest = Array.from(mediaSet).sort();
  const missingMedia = mediaDir
    ? mediaManifest.filter((file) => !fs.existsSync(path.join(mediaDir, file)))
    : [];

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    goal: {
      dailyGoal: user.dailyGoal ?? 20,
      dailyXPTarget: user.dailyXPTarget ?? 50,
      goalSetAt: user.goalSetAt || null,
      timezone: user.timezone || 'UTC',
    },
    streak: {
      current: user.streak?.current ?? 0,
      freezesAvailable: user.streak?.freezesAvailable ?? 0,
      lastStudyDay: user.streak?.lastStudyDay || null,
    },
    progress: Array.isArray(user.pathProgress) ? user.pathProgress : [],
    elo: user.elo || {},
    attempts: sessions,
    reviewItems,
    mediaManifest,
    missingMedia,
  };
}

if (require.main === module) {
  (async () => {
    const uri = process.env.MONGO_URI || process.argv[2];
    const userId = process.argv[3];
    const outFile = process.argv[4] || 'study-export.json';
    const mediaDir = process.argv[5] || path.join(__dirname, '../../content/spatial');
    if (!uri || !userId) {
      console.error('Usage: node export-study.js <mongoUri> <userId> [outFile] [mediaDir]');
      process.exit(1);
    }
    const conn = await mongoose.createConnection(uri).asPromise();
    try {
      const payload = await exportStudyData({ conn, userId, mediaDir });
      fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
      console.log(`Exported study data v${payload.version} to ${outFile} (${payload.attempts.length} attempts, ${payload.mediaManifest.length} media files).`);
      if (payload.missingMedia.length > 0) {
        console.error(`Missing media files (${payload.missingMedia.length}): ${payload.missingMedia.join(', ')}`);
        process.exitCode = 1;
      }
    } finally {
      await conn.close();
    }
  })().catch((err) => {
    console.error('Export failed:', err.message);
    process.exit(1);
  });
}

module.exports = { exportStudyData };
