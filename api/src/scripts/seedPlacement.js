/**
 * Seed script: Insert placement questions for the onboarding diagnostic test.
 * 
 * Run: node src/scripts/seedPlacement.js
 * Requires MongoDB to be running (uses MONGO_URI from .env or defaults to docker-compose URI).
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const PlacementQuestion = require('../models/PlacementQuestion');

const MONGO_URI = process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';
const PLACEMENT_FILE = path.resolve(__dirname, '../../content/placement.json');

const PLACEMENT_QUESTIONS = JSON.parse(fs.readFileSync(PLACEMENT_FILE, 'utf8')).map(
  ({ skill, prompt, options, correctIndex, difficulty }) => ({
    skill,
    prompt,
    options,
    correctIndex,
    difficulty,
  })
);

async function seedPlacement(options = {}) {
  const isReset =
    typeof options.reset === 'boolean' ? options.reset : process.argv.includes('--reset');
  const shouldManageConnection = mongoose.connection.readyState === 0;

  try {
    if (shouldManageConnection) {
      await mongoose.connect(MONGO_URI);
      console.log('✓ Connected to MongoDB');
    }

    if (isReset) {
      const deleted = await PlacementQuestion.deleteMany({ isPlacement: true });
      console.log(`  Cleared ${deleted.deletedCount} existing placement questions (--reset)`);
    }

    const bulkOps = PLACEMENT_QUESTIONS.map((q) => ({
      updateOne: {
        filter: { skill: q.skill, prompt: q.prompt, isPlacement: true },
        update: { $set: { ...q, isPlacement: true } },
        upsert: true,
      },
    }));

    const result = await PlacementQuestion.bulkWrite(bulkOps, { ordered: false });
    const inserted = result.upsertedCount || 0;
    const updated = result.matchedCount || 0;
    const skipped = Math.max(0, PLACEMENT_QUESTIONS.length - inserted - updated);

    console.log(
      `✓ Placement seed complete (inserted: ${inserted}, updated: ${updated}, skipped: ${skipped})`
    );
    return { inserted, updated, skipped, total: PLACEMENT_QUESTIONS.length };
  } catch (err) {
    console.error('✗ Seed failed:', err.message);
    if (require.main === module) {
      process.exit(1);
    }
    throw err;
  } finally {
    if (shouldManageConnection && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

if (require.main === module) {
  seedPlacement();
}

module.exports = { seedPlacement, PLACEMENT_QUESTIONS };
