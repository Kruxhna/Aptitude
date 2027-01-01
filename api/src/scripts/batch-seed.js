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

/**
 * Preserve and normalize Learn Mode scaffolding fields + core question payload for upserts.
 */
function normalizeQuestionForSeed(q, hash) {
  const doc = { ...q, contentHash: hash };
  if (q.conceptId !== undefined) doc.conceptId = q.conceptId;
  if (q.strategyTip !== undefined) {
    doc.strategyTip = typeof q.strategyTip === 'string' ? q.strategyTip.trim() : q.strategyTip;
  }
  if (q.hintLevels && typeof q.hintLevels === 'object') {
    doc.hintLevels = {
      level1: q.hintLevels.level1,
      level2: q.hintLevels.level2,
      level3: q.hintLevels.level3,
    };
  }
  if (q.wrongAnswerExplanations && typeof q.wrongAnswerExplanations === 'object') {
    doc.wrongAnswerExplanations =
      q.wrongAnswerExplanations instanceof Map
        ? Object.fromEntries(q.wrongAnswerExplanations)
        : { ...q.wrongAnswerExplanations };
  }
  if (q.parTimeSeconds !== undefined) {
    doc.parTimeSeconds = q.parTimeSeconds;
  }
  if (q.visualHash !== undefined) {
    doc.visualHash = q.visualHash;
  }
  return doc;
}

function isValidSpatialRecord(q) {
  if (!q || q.type !== 'spatial') return true;
  if (typeof q.imagePath !== 'string' || !q.imagePath.trim()) return false;
  if (
    !Array.isArray(q.imageOptions) ||
    q.imageOptions.length !== 4 ||
    q.imageOptions.some((opt) => typeof opt !== 'string' || !opt.trim())
  ) {
    return false;
  }
  return Number.isInteger(q.correctImageIndex) && q.correctImageIndex >= 0 && q.correctImageIndex <= 3;
}

function selectSeedFiles(inputDir) {
  const allJsonFiles = fs.readdirSync(inputDir).filter((f) => f.endsWith('.json'));
  // Prefer verified_* over source validated_*, validated_* over raw spatial_*, and include bank_* checkpoints.
  const isSuperseded = (prefix, fileName) => {
    const base = path.basename(fileName, '.json');
    return allJsonFiles.some((other) => other.startsWith(`${prefix}${base}_`) && other.endsWith('.json'));
  };
  return allJsonFiles.filter((f) => {
    if (f.startsWith('bank_') || f.startsWith('verified_')) return true;
    if (f.startsWith('validated_')) return !isSuperseded('verified_', f);
    if (f.startsWith('spatial_')) return !isSuperseded('validated_', f);
    return false;
  });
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
  const shouldManageConnection = !args['dry-run'] && mongoose.connection.readyState === 0;

  try {
    if (!fs.existsSync(inputDir)) {
      throw new Error(`Input directory does not exist: ${inputDir}`);
    }

    if (shouldManageConnection) {
      await mongoose.connect(uri);
      console.log('Connected to MongoDB');
    } else if (args['dry-run']) {
      console.log('DRY RUN: Database will not be modified.');
    }

    if (!args['dry-run']) require('./personal-database').refusePersonalDatabase();
    if (args.clear && !args['dry-run']) {
      await Question.deleteMany({});
      console.log('Cleared existing questions from DB.');
    }

    const files = selectSeedFiles(inputDir);

    let totalRead = 0;
    let totalInserted = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let totalRejected = 0;
    const stats = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
    const seenInBatch = new Set();

    for (const file of files) {
      const filePath = path.join(inputDir, file);
      const content = fs.readFileSync(filePath, 'utf8');
      const questions = JSON.parse(content);

      totalRead += questions.length;
      const toUpsert = [];

      for (const q of questions) {
        if (!isValidSpatialRecord(q)) {
          totalRejected++;
          continue;
        }
        const hash = computeContentHash(q);
        if (seenInBatch.has(hash)) {
          totalSkipped++;
          continue;
        }
        seenInBatch.add(hash);

        const doc = normalizeQuestionForSeed(q, hash);
        if (!args['dry-run']) {
          const exists = await Question.exists({ contentHash: hash });
          if (exists) {
            totalSkipped++;
            totalUpdated++;
            // Update scaffolding metadata non-destructively in case batch was enriched
            toUpsert.push({ doc, isExisting: true });
            continue;
          }
        }
        toUpsert.push({ doc, isExisting: false });
      }

      if (!args['dry-run'] && toUpsert.length > 0) {
        const bulkOps = toUpsert.map(({ doc }) => ({
          updateOne: {
            filter: { contentHash: doc.contentHash },
            update: { $set: doc },
            upsert: true,
          },
        }));
        const result = await Question.bulkWrite(bulkOps, { ordered: false });
        const insertedCount = result.upsertedCount ?? toUpsert.filter((item) => !item.isExisting).length;
        totalInserted += insertedCount;
      } else if (args['dry-run']) {
        totalInserted += toUpsert.length;
      }

      toUpsert.forEach(({ doc, isExisting }) => {
        if (!isExisting && stats[doc.skill] !== undefined) {
          stats[doc.skill]++;
        }
      });
    }

    console.log('\nBatch Seeding Complete!');
    console.log(`Total questions read: ${totalRead}`);
    console.log(`Total skipped (duplicates): ${totalSkipped}`);
    console.log(`Total updated (existing): ${totalUpdated}`);
    console.log(`Total rejected (invalid): ${totalRejected}`);
    console.log(`Total new questions inserted: ${totalInserted}`);
    console.log('Breakdown:');
    console.log(`  Verbal:       ${stats.verbal}`);
    console.log(`  Quantitative: ${stats.quantitative}`);
    console.log(`  Logical:      ${stats.logical}`);
    console.log(`  Spatial:      ${stats.spatial}`);

    if (shouldManageConnection) {
      await mongoose.disconnect();
    }
    if (!args['dry-run'] && require.main === module) {
      process.exit(0);
    }

    return { totalRead, totalInserted, totalUpdated, totalSkipped, totalRejected, stats };
  } catch (error) {
    console.error('Error in batch seeding:', error);
    if (shouldManageConnection && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    if (require.main === module) {
      process.exit(1);
    }
    throw error;
  }
}

if (require.main === module) {
  seed();
}

module.exports = {
  seed,
  selectSeedFiles,
  isValidSpatialRecord,
  computeContentHash,
  resolveInputPath,
  normalizeQuestionForSeed,
};
