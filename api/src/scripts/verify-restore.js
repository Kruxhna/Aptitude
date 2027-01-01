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

async function readCounts(conn) {
  const UserModel = conn.models.User || conn.model('User', User.schema);
  const QuestionModel = conn.models.Question || conn.model('Question', Question.schema);
  const SessionModel = conn.models.QuizSession || conn.model('QuizSession', QuizSession.schema);
  const ReviewModel = conn.models.ReviewItem || conn.model('ReviewItem', ReviewItem.schema);

  const [users, questions, quizSessions, reviewItems] = await Promise.all([
    UserModel.countDocuments(),
    QuestionModel.countDocuments(),
    SessionModel.countDocuments(),
    ReviewModel.countDocuments(),
  ]);
  return { users, questions, quizSessions, reviewItems };
}

/**
 * Compares collection counts across source and restored databases and checks
 * that every spatial diagram referenced by active questions exists in mediaDir.
 */
async function verifyRestore({ sourceConn, restoredConn, mediaDir }) {
  const [originalCounts, restoredCounts] = await Promise.all([
    readCounts(sourceConn),
    readCounts(restoredConn),
  ]);

  const QuestionModel =
    restoredConn.models.Question || restoredConn.model('Question', Question.schema);
  const SessionModel =
    restoredConn.models.QuizSession || restoredConn.model('QuizSession', QuizSession.schema);
  const ReviewModel =
    restoredConn.models.ReviewItem || restoredConn.model('ReviewItem', ReviewItem.schema);

  const [questions, sessions, reviews] = await Promise.all([
    QuestionModel.find({ active: true }).select('imagePath imageOptions').lean(),
    SessionModel.find({}).select('responses.imagePath responses.imageOptions').lean(),
    ReviewModel.find({}).select('snapshot.imagePath snapshot.imageOptions').lean(),
  ]);

  const referenced = new Set();
  const collectMedia = (obj) => {
    const promptName = extractMediaName(obj?.imagePath);
    if (promptName) referenced.add(promptName);
    if (Array.isArray(obj?.imageOptions)) {
      for (const opt of obj.imageOptions) {
        const name = extractMediaName(opt);
        if (name) referenced.add(name);
      }
    }
  };
  questions.forEach(collectMedia);
  sessions.forEach((s) => (s.responses || []).forEach(collectMedia));
  reviews.forEach((r) => collectMedia(r.snapshot));

  const missingImages = mediaDir
    ? Array.from(referenced)
        .sort()
        .filter((file) => !fs.existsSync(path.join(mediaDir, file)))
    : [];

  const countsMatch = Object.keys(originalCounts).every(
    (key) => originalCounts[key] === restoredCounts[key]
  );

  return {
    ok: countsMatch && missingImages.length === 0,
    originalCounts,
    restoredCounts,
    missingImages,
    checkedImages: referenced.size,
  };
}

if (require.main === module) {
  (async () => {
    const sourceUri = process.argv[2];
    const restoredUri = process.argv[3];
    const mediaDir = process.argv[4] || path.join(__dirname, '../../content/spatial');
    if (!sourceUri || !restoredUri) {
      console.error('Usage: node verify-restore.js <sourceMongoUri> <restoredMongoUri> [mediaDir]');
      process.exit(1);
    }
    const [sourceConn, restoredConn] = await Promise.all([
      mongoose.createConnection(sourceUri).asPromise(),
      mongoose.createConnection(restoredUri).asPromise(),
    ]);
    try {
      const report = await verifyRestore({ sourceConn, restoredConn, mediaDir });
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) process.exitCode = 1;
    } finally {
      await Promise.all([sourceConn.close(), restoredConn.close()]);
    }
  })().catch((err) => {
    console.error('Verify restore failed:', err.message);
    process.exit(1);
  });
}

module.exports = { verifyRestore };
