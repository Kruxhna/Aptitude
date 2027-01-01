require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { Question } = require('../models');
const { ALL_CONCEPT_IDS } = require('../config/pathTopology');
const { validateQuestion, normalizeOptionText } = require('./validate-questions');
const { resolveInputPath, computeContentHash, selectSeedFiles } = require('./batch-seed');
const { getEloBandLevel } = require('./bankConfig');

function resolveSpatialAssetPath(assetUrl, publicDir) {
  const cleanRel = String(assetUrl || '')
    .replace(/^\/+assets\/spatial\/+/, '')
    .replace(/^\/+spatial\/+/, '')
    .replace(/^\/+/, '');
  return path.join(publicDir, cleanRel);
}

function toPlainQuestion(q) {
  if (!q || typeof q !== 'object') return q;
  const plain = q.toObject ? q.toObject() : { ...q };
  if (plain.wrongAnswerExplanations instanceof Map) {
    plain.wrongAnswerExplanations = Object.fromEntries(plain.wrongAnswerExplanations);
  }
  return plain;
}

function auditBank(
  rawQuestions,
  {
    minTotal = 400,
    maxTotal = 600,
    minPerSkill = 100,
    maxPerSkill = 150,
    minPerConcept = 15,
    checkSpatialFiles = true,
    publicDir = path.resolve(__dirname, '../../../public/spatial'),
  } = {}
) {
  const failures = [];
  const questions = (rawQuestions || []).map(toPlainQuestion);

  const bySkill = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
  const byConcept = {};
  for (const cid of ALL_CONCEPT_IDS) {
    byConcept[cid] = { total: 0, low: 0, mid: 0, high: 0, l5: 0 };
  }
  const byEloBand = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, outOfRange: 0 };

  const textHashes = new Map();
  const visualHashes = new Map();
  let invalidCount = 0;
  let duplicateTextCount = 0;
  let duplicateVisualCount = 0;
  let missingSpatialAssets = 0;

  questions.forEach((q, idx) => {
    const val = validateQuestion(q);
    if (!val.valid) {
      invalidCount++;
      if (invalidCount <= 5) {
        failures.push(`Invalid question[${idx}] (${q.conceptId || q.skill}): ${val.reasons.join('; ')}`);
      }
    }

    if (bySkill[q.skill] !== undefined) bySkill[q.skill]++;
    if (q.conceptId && byConcept[q.conceptId]) {
      byConcept[q.conceptId].total++;
      if (q.difficulty >= 800 && q.difficulty <= 999) byConcept[q.conceptId].low++;
      else if (q.difficulty >= 1000 && q.difficulty <= 1199) byConcept[q.conceptId].mid++;
      else if (q.difficulty >= 1200 && q.difficulty <= 1400) byConcept[q.conceptId].high++;
    }

    const bandLevel = getEloBandLevel(q.difficulty);
    if (bandLevel) {
      byEloBand[bandLevel]++;
      if (bandLevel === 5 && q.conceptId && byConcept[q.conceptId]) {
        byConcept[q.conceptId].l5++;
      }
    } else byEloBand.outOfRange++;

    if (q.skill === 'spatial') {
      const vh = q.visualHash ? String(q.visualHash) : computeContentHash(q);
      if (visualHashes.has(vh)) duplicateVisualCount++;
      visualHashes.set(vh, idx);

      if (checkSpatialFiles) {
        const assetPaths = [q.imagePath, ...(Array.isArray(q.imageOptions) ? q.imageOptions : [])];
        for (const url of assetPaths) {
          const fullPath = resolveSpatialAssetPath(url, publicDir);
          if (!fs.existsSync(fullPath) || fs.statSync(fullPath).size === 0) {
            missingSpatialAssets++;
            if (missingSpatialAssets <= 5) {
              failures.push(`Missing or empty spatial asset: ${url} (expected ${fullPath})`);
            }
          }
        }
      }
    } else {
      const th = `${q.skill}:${q.type}:${normalizeOptionText(q.text)}`;
      if (textHashes.has(th)) duplicateTextCount++;
      textHashes.set(th, idx);
    }
  });

  if (invalidCount > 0) failures.unshift(`Failed validateQuestion on ${invalidCount} question(s)`);
  if (duplicateTextCount > 0) failures.push(`Found ${duplicateTextCount} duplicate non-spatial question(s)`);
  if (duplicateVisualCount > 0) failures.push(`Found ${duplicateVisualCount} duplicate spatial visual question(s)`);
  if (missingSpatialAssets > 0) failures.push(`Found ${missingSpatialAssets} missing spatial asset file(s)`);

  const total = questions.length;
  if (total < minTotal || total > maxTotal) {
    failures.push(`Total question count (${total}) is outside required [${minTotal}, ${maxTotal}] range`);
  }

  for (const skill of ['quantitative', 'logical', 'verbal', 'spatial']) {
    if (bySkill[skill] < minPerSkill || bySkill[skill] > maxPerSkill) {
      failures.push(`Skill "${skill}" count (${bySkill[skill]}) outside [${minPerSkill}, ${maxPerSkill}]`);
    }
  }

  for (const cid of ALL_CONCEPT_IDS) {
    const cStats = byConcept[cid];
    if (cStats.total < minPerConcept) {
      failures.push(`Concept "${cid}" count (${cStats.total}) is below minimum ${minPerConcept}`);
    }
    if (cStats.low < 1 || cStats.mid < 1 || cStats.high < 1 || cStats.l5 < 1) {
      failures.push(
        `Concept "${cid}" lacks full ELO band coverage (low=${cStats.low}, mid=${cStats.mid}, high=${cStats.high}, L5=${cStats.l5})`
      );
    }
  }

  const lines = [
    `Question Bank Audit Report (${total} total)`,
    `  Skills: verbal=${bySkill.verbal}, quantitative=${bySkill.quantitative}, logical=${bySkill.logical}, spatial=${bySkill.spatial}`,
    `  ELO Bands: L1(800-919)=${byEloBand[1]}, L2(920-1039)=${byEloBand[2]}, L3(1040-1159)=${byEloBand[3]}, L4(1160-1279)=${byEloBand[4]}, L5(1280-1400)=${byEloBand[5]}, Out=${byEloBand.outOfRange}`,
    '  PATH_TOPOLOGY Concepts:',
    ...ALL_CONCEPT_IDS.map((cid) => {
      const c = byConcept[cid];
      return `    - ${cid.padEnd(28)} total=${String(c.total).padStart(3)} (low=${c.low}, mid=${c.mid}, high=${c.high})`;
    }),
  ];

  return {
    passed: failures.length === 0,
    failures,
    stats: {
      total,
      bySkill,
      byConcept,
      byEloBand,
      invalidCount,
      duplicateTextCount,
      duplicateVisualCount,
      missingSpatialAssets,
    },
    reportText: lines.join('\n'),
  };
}

function loadQuestionsFromFiles(inputDir) {
  const files = selectSeedFiles(inputDir);
  const all = [];
  const seenHashes = new Set();
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(path.join(inputDir, f), 'utf8'));
    for (const q of data) {
      const h = computeContentHash(q);
      if (seenHashes.has(h)) continue;
      seenHashes.add(h);
      all.push(q);
    }
  }
  return all;
}

async function runAuditCli(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        source: { type: 'string', default: 'db' },
        input: { type: 'string', default: 'generated' },
        min: { type: 'string', default: '400' },
        max: { type: 'string', default: '600' },
        profile: { type: 'string', default: 'full' },
      },
    }).values;

  const minTotal = parseInt(args.min, 10) || 400;
  const maxTotal = parseInt(args.max, 10) || 600;
  let questions = [];

  if (args.profile === 'starter' && args.source === 'files') {
    const starterFile = path.resolve(__dirname, '../../content/starter.json');
    questions = JSON.parse(fs.readFileSync(starterFile, 'utf8'));
  } else if (args.source === 'files') {
    const inputDir = resolveInputPath(args.input);
    if (!fs.existsSync(inputDir)) {
      throw new Error(`Input directory not found: ${inputDir}`);
    }
    questions = loadQuestionsFromFiles(inputDir);
  } else {
    const uri = process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    try {
      questions = await Question.find({ active: true }).lean();
    } finally {
      await mongoose.disconnect();
    }
  }

  if (args.profile === 'starter') {
    const starterConcepts = [
      'algebra-ratios',
      'vocabulary-synonyms',
      'deductive-syllogisms',
      '2d-rotations-mirrors',
    ];
    const starterPublicDir = path.resolve(__dirname, '../../content/spatial');
    const failures = [];
    const bySkill = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
    const byConcept = Object.fromEntries(starterConcepts.map((c) => [c, 0]));
    questions.forEach((q, idx) => {
      if (!q.itemId || !q.revision || !q.source || !q.reviewedAt) {
        failures.push(`Starter item[${idx}] missing revision/review metadata`);
      }
      if (bySkill[q.skill] !== undefined) bySkill[q.skill]++;
      if (byConcept[q.conceptId] !== undefined) byConcept[q.conceptId]++;
      if (q.type === 'spatial') {
        for (const url of [q.imagePath, ...(q.imageOptions || [])]) {
          const fullPath = resolveSpatialAssetPath(url, starterPublicDir);
          if (!fs.existsSync(fullPath) || fs.statSync(fullPath).size === 0) {
            failures.push(`Missing starter spatial asset: ${url}`);
          }
        }
      }
    });
    if (questions.length !== 40) failures.push(`Expected 40 starter items, got ${questions.length}`);
    for (const s of ['verbal', 'quantitative', 'logical', 'spatial']) {
      if (bySkill[s] !== 10) failures.push(`Expected 10 ${s} items, got ${bySkill[s]}`);
    }
    for (const c of starterConcepts) {
      if (byConcept[c] !== 10) failures.push(`Expected 10 ${c} items, got ${byConcept[c]}`);
    }
    const result = {
      passed: failures.length === 0,
      failures,
      stats: { total: questions.length, bySkill, byConcept },
      reportText: `Starter Bank Audit (${questions.length} total): ${JSON.stringify(bySkill)}`,
    };
    console.log(result.reportText);
    return result;
  }

  const result = auditBank(questions, { minTotal, maxTotal });
  console.log(result.reportText);
  if (!result.passed) {
    console.error('\nAudit FAILED:\n' + result.failures.map((f) => `  ✗ ${f}`).join('\n'));
  } else {
    console.log('\n✓ Audit PASSED: All bank invariants satisfied.');
  }
  return result;
}

if (require.main === module) {
  runAuditCli()
    .then((res) => {
      if (!res.passed) process.exit(1);
    })
    .catch((err) => {
      console.error('Audit error:', err.message);
      process.exit(1);
    });
}

module.exports = {
  auditBank,
  resolveSpatialAssetPath,
  loadQuestionsFromFiles,
  runAuditCli,
};
