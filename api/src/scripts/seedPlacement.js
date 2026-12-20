/**
 * Seed script: Insert placement questions for the onboarding diagnostic test.
 * 
 * Run: node src/scripts/seedPlacement.js
 * Requires MongoDB to be running (uses MONGO_URI from .env or defaults to docker-compose URI).
 */

require('dotenv').config();
const mongoose = require('mongoose');
const PlacementQuestion = require('../models/PlacementQuestion');

const MONGO_URI = process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';

const PLACEMENT_QUESTIONS = [
  {
    skill: 'verbal',
    prompt: 'Choose the word that is most nearly OPPOSITE in meaning to "Ephemeral":',
    options: ['Transient', 'Permanent', 'Fleeting', 'Momentary'],
    correctIndex: 1,
    difficulty: 5,
  },
  {
    skill: 'quantitative',
    prompt: 'A shopkeeper sells an item at 20% profit. If he had bought it for 10% less and sold it for ₹18 less, he would have gained 25%. Find the original cost price.',
    options: ['₹180', '₹200', '₹150', '₹160'],
    correctIndex: 1,
    difficulty: 5,
  },
  {
    skill: 'logical',
    prompt: 'In a row of 40 students, Ramesh is 7th from the left and Suresh is 12th from the right. How many students are between them?',
    options: ['20', '21', '22', '19'],
    correctIndex: 1,
    difficulty: 5,
  },
  {
    skill: 'spatial',
    prompt: 'A cube is painted red on all faces and then cut into 27 equal smaller cubes. How many smaller cubes have exactly two faces painted?',
    options: ['8', '12', '6', '1'],
    correctIndex: 1,
    difficulty: 5,
  },
  {
    skill: 'mixed',
    prompt: 'If 6 people can complete a project in 12 days, how many days will it take 9 people to complete the same project (assuming equal efficiency)?',
    options: ['6', '8', '9', '10'],
    correctIndex: 1,
    difficulty: 5,
  },
];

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
