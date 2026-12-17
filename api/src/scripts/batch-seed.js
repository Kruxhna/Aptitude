require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Question } = require('../models');

/**
 * Resolve --input relative to cwd first, falling back to repository root (where generated/ lives).
 */
function resolveInputPath(inputArg) {
  const fromCwd = path.resolve(process.cwd(), inputArg);
  if (fs.existsSync(fromCwd)) {
    return fromCwd;
  }
  return path.resolve(__dirname, '../../..', inputArg);
}

/**
 * Compute deterministic deduplication MD5 hash for text or visual questions.
 * Visual questions include visual identity (visualHash or imagePath + option assets)
 * so distinct puzzles with similar/identical prompts do not collide.
 */
function computeContentHash(q) {
  const optionTokens = [
    ...(Array.isArray(q.imageOptions) ? q.imageOptions : []),
    ...(Array.isArray(q.options) ? q.options : []),
  ].map((opt) => (typeof opt === 'string' ? opt : opt?.imagePath || opt?.text || ''));

  const visualIdentity = q.visualHash
    ? String(q.visualHash)
    : [q.imagePath || '', ...optionTokens].join('|');

  const isVisualQuestion = Boolean(
    q.imagePath ||
      q.visualHash ||
      q.skill === 'spatial' ||
      (Array.isArray(q.imageOptions) && q.imageOptions.length > 0) ||
      (optionTokens.some(Boolean) && q.type === 'spatial')
  );

  const hashInput = isVisualQuestion
    ? `${q.skill}_${q.type}_${q.text}_${visualIdentity}`
    : `${q.skill}_${q.type}_${q.text}`;

  return crypto.createHash('md5').update(hashInput).digest('hex');
}

async function seed(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        input: { type: 'string', required: true },
        clear: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    }).values;

  const inputDir = resolveInputPath(args.input);
  const uri = process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';

  try {
    if (!fs.existsSync(inputDir)) {
      throw new Error(`Input directory does not exist: ${inputDir}`);
    }

    if (!args['dry-run']) {
      await mongoose.connect(uri);
      console.log(`Connected to MongoDB at ${uri}`);
    } else {
      console.log('DRY RUN: Database will not be modified.');
    }

    if (args.clear && !args['dry-run']) {
      await Question.deleteMany({});
      console.log('Cleared existing questions from DB.');
    }

    const files = fs
      .readdirSync(inputDir)
      .filter((f) => (f.startsWith('validated_') || f.startsWith('spatial_')) && f.endsWith('.json'));

    let totalRead = 0;
    let totalInserted = 0;
    let totalSkipped = 0;
    const stats = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
    const seenInBatch = new Set();

    for (const file of files) {
      const filePath = path.join(inputDir, file);
      const content = fs.readFileSync(filePath, 'utf8');
      const questions = JSON.parse(content);

      totalRead += questions.length;
      const toInsert = [];

      for (const q of questions) {
        const hash = computeContentHash(q);
        q.contentHash = hash;

        if (seenInBatch.has(hash)) {
          totalSkipped++;
          continue;
        }
        seenInBatch.add(hash);

        if (!args['dry-run']) {
          const exists = await Question.findOne({ contentHash: hash });
          if (exists) {
            totalSkipped++;
            continue;
          }
        }
        toInsert.push(q);
      }

      if (!args['dry-run'] && toInsert.length > 0) {
        try {
          const result = await Question.insertMany(toInsert, { ordered: false });
          totalInserted += result.length;
        } catch (bulkErr) {
          if (bulkErr.insertedDocs) {
            totalInserted += bulkErr.insertedDocs.length;
            totalSkipped += toInsert.length - bulkErr.insertedDocs.length;
          }
        }
      } else if (args['dry-run']) {
        totalInserted += toInsert.length;
      }

      toInsert.forEach((q) => {
        if (stats[q.skill] !== undefined) {
          stats[q.skill]++;
        }
      });
    }

    console.log('\nBatch Seeding Complete!');
    console.log(`Total questions read: ${totalRead}`);
    console.log(`Total skipped (duplicates): ${totalSkipped}`);
    console.log(`Total new questions inserted: ${totalInserted}`);
    console.log('Breakdown:');
    console.log(`  Verbal:       ${stats.verbal}`);
    console.log(`  Quantitative: ${stats.quantitative}`);
    console.log(`  Logical:      ${stats.logical}`);
    console.log(`  Spatial:      ${stats.spatial}`);

    if (!args['dry-run']) {
      await mongoose.disconnect();
      process.exit(0);
    }
  } catch (error) {
    console.error('Error in batch seeding:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  seed();
}

module.exports = {
  seed,
  computeContentHash,
  resolveInputPath,
};
