/**
 * Non-destructive importer for the reviewed personal practice bank and placement test.
 * Refuses to import into a database containing mixed demo / unreviewed questions.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Question, PlacementQuestion } = require('../models');
const { computeContentHash, normalizeQuestionForSeed } = require('./batch-seed');

const CONTENT_DIR = path.resolve(__dirname, '../../content');
const MONGO_URI =
  process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude_personal';

function assertApprovedRecord(record, idx) {
  for (const field of ['itemId', 'revision', 'source', 'reviewedAt']) {
    if (!record[field]) {
      throw new Error(`Approved content record [${idx}] is missing required field "${field}"`);
    }
  }
  if (typeof record.active !== 'boolean') {
    throw new Error(`Approved content record [${idx}] (${record.itemId}) must explicitly set boolean "active"`);
  }
}

async function seedPersonal(options = {}) {
  const packName = options.pack || 'starter';
  const replaceRevisions = Boolean(
    options.replaceRevisions ?? process.argv.includes('--replace-revisions')
  );
  const packPath = path.join(CONTENT_DIR, `${packName}.json`);
  const placementPath = path.join(CONTENT_DIR, 'placement.json');
  const spatialDir = path.join(CONTENT_DIR, 'spatial');

  if (!fs.existsSync(packPath)) {
    throw new Error(`Personal content pack not found: ${packPath}`);
  }
  if (!fs.existsSync(placementPath)) {
    throw new Error(`Placement pack not found: ${placementPath}`);
  }

  const records = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  const placementRecords = JSON.parse(fs.readFileSync(placementPath, 'utf8'));

  records.forEach((rec, idx) => {
    assertApprovedRecord(rec, idx);
    if (rec.type === 'spatial') {
      const assets = [rec.imagePath, ...(rec.imageOptions || [])];
      if (assets.length !== 5) {
        throw new Error(`Spatial item ${rec.itemId} must specify prompt + 4 option images`);
      }
      for (const url of assets) {
        const full = path.join(spatialDir, path.basename(String(url)));
        if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
          throw new Error(`Missing or empty spatial media file for ${rec.itemId}: ${full}`);
        }
      }
    }
  });

  const shouldManageConnection = mongoose.connection.readyState === 0;
  try {
    if (shouldManageConnection) {
      await mongoose.connect(options.mongoUri || MONGO_URI);
    }

    // Refuse mixed demo / unreviewed databases before writing anything.
    const unreviewedCount = await Question.countDocuments({
      $or: [{ itemId: { $exists: false } }, { itemId: null }, { source: /demo/i }],
    });
    if (unreviewedCount > 0) {
      throw new Error(
        `Refusing to import into a database with ${unreviewedCount} mixed/demo/unreviewed question(s). Use a dedicated practice database.`
      );
    }

    let inserted = 0;
    let skipped = 0;
    let replaced = 0;

    for (const raw of records) {
      if (!raw.active) {
        skipped += 1;
        continue;
      }
      const hash = computeContentHash(raw);
      const exactExisting = await Question.findOne({ contentHash: hash }).lean();
      if (exactExisting) {
        skipped += 1;
        continue;
      }

      const priorByItem = await Question.findOne({ itemId: raw.itemId, active: true }).lean();
      if (priorByItem && priorByItem.revision !== raw.revision) {
        if (!replaceRevisions) {
          throw new Error(
            `Revision conflict for itemId "${raw.itemId}" (db rev=${priorByItem.revision}, pack rev=${raw.revision}). Pass --replace-revisions to retire the prior revision.`
          );
        }
        await Question.updateMany(
          { itemId: raw.itemId, active: true },
          { $set: { active: false } }
        );
        replaced += 1;
      }

      const doc = normalizeQuestionForSeed(
        {
          ...raw,
          reviewedAt: new Date(raw.reviewedAt),
        },
        hash
      );
      await Question.create(doc);
      inserted += 1;
    }

    const placementOps = placementRecords.map((q) => ({
      updateOne: {
        filter: { skill: q.skill, prompt: q.prompt, isPlacement: true },
        update: {
          $set: {
            skill: q.skill,
            prompt: q.prompt,
            options: q.options,
            correctIndex: q.correctIndex,
            difficulty: q.difficulty,
            isPlacement: true,
          },
        },
        upsert: true,
      },
    }));
    if (placementOps.length > 0) {
      await PlacementQuestion.bulkWrite(placementOps, { ordered: false });
    }

    return {
      pack: packName,
      inserted,
      skipped,
      replaced,
      placementCount: placementRecords.length,
    };
  } finally {
    if (shouldManageConnection && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

if (require.main === module) {
  const args = require('util').parseArgs({
    options: {
      pack: { type: 'string', default: 'starter' },
      'replace-revisions': { type: 'boolean', default: false },
    },
  }).values;
  seedPersonal({ pack: args.pack, replaceRevisions: args['replace-revisions'] })
    .then((res) => {
      console.log(`✓ Personal seed (${res.pack}) complete:`, res);
    })
    .catch((err) => {
      console.error('✗ Personal seed failed:', err.message);
      process.exit(1);
    });
}

module.exports = { seedPersonal, CONTENT_DIR };
