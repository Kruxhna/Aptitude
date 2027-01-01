require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const { getModel, getLabel } = require('./model-router');
const { callApi, normalizeGeneratedQuestion } = require('./generate-questions');
const { generateSpatial } = require('./generate-spatial');
const { validateQuestions, normalizeOptionText } = require('./validate-questions');
const { verifyBatch } = require('./verify-quantitative');
const { resolveInputPath, computeContentHash, selectSeedFiles } = require('./batch-seed');
const { buildTargetQuotaMatrix, getEloBandLevel, TARGET_PER_SKILL } = require('./bankConfig');

function checkpointFilename(skill, conceptId) {
  return `bank_${skill}_${conceptId}.json`;
}

function loadExistingInventory(outputDir) {
  if (!fs.existsSync(outputDir)) return [];
  const files = selectSeedFiles(outputDir);
  const byHash = new Map();

  for (const file of files) {
    try {
      const content = JSON.parse(fs.readFileSync(path.join(outputDir, file), 'utf8'));
      if (!Array.isArray(content)) continue;
      for (const q of content) {
        const hash = computeContentHash(q);
        if (!byHash.has(hash)) byHash.set(hash, q);
      }
    } catch (_) {
      // Skip malformed partial JSON cleanly
    }
  }
  return [...byHash.values()];
}

function computeDeficits(existingQuestions, quotaMatrix) {
  const bucketCounts = new Map();
  for (const q of existingQuestions) {
    const level = getEloBandLevel(q.difficulty);
    if (!level || !q.conceptId || !q.skill) continue;
    const key = `${q.skill}:${q.conceptId}:${level}`;
    bucketCounts.set(key, (bucketCounts.get(key) || 0) + 1);
  }

  const deficits = [];
  for (const slot of quotaMatrix) {
    const key = `${slot.skill}:${slot.conceptId}:${slot.level}`;
    const have = bucketCounts.get(key) || 0;
    const missing = Math.max(0, slot.targetCount - have);
    if (missing > 0) {
      deficits.push({ ...slot, have, missing });
    }
  }
  return deficits;
}

function readCheckpoint(outputDir, skill, conceptId) {
  const filePath = path.join(outputDir, checkpointFilename(skill, conceptId));
  if (!fs.existsSync(filePath)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

function writeCheckpoint(outputDir, skill, conceptId, questions) {
  const filePath = path.join(outputDir, checkpointFilename(skill, conceptId));
  fs.writeFileSync(filePath, JSON.stringify(questions, null, 2));
}

function sleep(ms) {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

function createDefaultLlmBatchGenerator() {
  let openai = null;

  return async function generateTextBatch({ skill, conceptId, level, count, attempt = 0, existingStems = [] }) {
    if (!openai) {
      if (!process.env.OPENROUTER_API_KEY) {
        throw new Error('OPENROUTER_API_KEY is missing in environment');
      }
      openai = new OpenAI({
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: process.env.OPENROUTER_API_KEY,
      });
    }

    const promptModule = require(`./prompts/${skill}`);
    const useFallback = attempt >= 3;
    const model = getModel(skill, useFallback);
    const avoidClause =
      existingStems.length > 0
        ? `\nAvoid duplicating or closely paraphrasing any of these existing questions:\n- ${existingStems.slice(-6).join('\n- ')}`
        : '';
    const messages = [
      { role: 'system', content: promptModule.systemPrompt },
      { role: 'user', content: promptModule.userPrompt(count, level, conceptId) + avoidClause },
    ];

    const completion = await callApi(openai, messages, model, { skill });
    const rawContent = String(completion?.choices?.[0]?.message?.content || '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(rawContent);
    if (!parsed.questions || !Array.isArray(parsed.questions)) {
      throw new Error(`Model ${model} returned JSON without a questions array`);
    }

    return parsed.questions.map((q) =>
      normalizeGeneratedQuestion(q, {
        skill,
        model,
        fallbackConceptId: conceptId,
        targetLevel: level,
      })
    );
  };
}

/**
 * Archive or remove pre-learn-mode legacy spatial files so batch-seed.js only imports clean questions.
 */
function cleanStalePreFixSpatialFiles(outputDir, publicSpatialDir) {
  if (!fs.existsSync(outputDir)) return { removedJson: 0, removedPng: 0 };

  let removedJson = 0;
  let removedPng = 0;

  for (const file of fs.readdirSync(outputDir)) {
    if (!file.endsWith('.json')) continue;
    if (file.startsWith('bank_') || file.startsWith('verified_')) continue;
    const fullPath = path.join(outputDir, file);
    try {
      const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const first = Array.isArray(data) ? data[0] : null;
      const isStaleSpatial =
        (file.startsWith('spatial_') || file.startsWith('validated_spatial_')) &&
        first &&
        (!first.conceptId || !first.strategyTip);
      if (isStaleSpatial) {
        fs.unlinkSync(fullPath);
        removedJson++;
      }
    } catch (_) {
      // Leave unreadable files untouched
    }
  }

  // Sweep orphaned spatial PNGs in public/spatial not referenced by any surviving generated JSON
  if (fs.existsSync(publicSpatialDir)) {
    const referencedFiles = new Set();
    for (const file of fs.readdirSync(outputDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(outputDir, file), 'utf8'));
        if (!Array.isArray(data)) continue;
        for (const q of data) {
          if (q.imagePath) referencedFiles.add(path.basename(q.imagePath));
          if (Array.isArray(q.imageOptions)) {
            q.imageOptions.forEach((opt) => referencedFiles.add(path.basename(opt)));
          }
        }
      } catch (_) {}
    }

    for (const png of fs.readdirSync(publicSpatialDir)) {
      if (png.endsWith('.png') && !referencedFiles.has(png)) {
        fs.unlinkSync(path.join(publicSpatialDir, png));
        removedPng++;
      }
    }
  }

  return { removedJson, removedPng };
}

async function buildQuestionBank(options = {}) {
  const perSkill = Number(options.perSkill) || TARGET_PER_SKILL;
  const maxAttempts = Number(options.maxAttempts) || 6;
  const batchCap = Number(options.batchCap) || 4;
  const concurrency = Math.max(1, Number(options.concurrency) || 3);
  const retryDelayMs = options.retryDelayMs !== undefined ? options.retryDelayMs : 1500;
  const outputDir = options.outputDir || resolveInputPath('generated');
  const imagesDir = options.imagesDir || resolveInputPath('public/spatial');
  const runSpatial = options.generateSpatialBatch || generateSpatial;

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const quotaMatrix = buildTargetQuotaMatrix({ perSkill });
  const existing = loadExistingInventory(outputDir);
  const seenHashes = new Set(existing.map((q) => computeContentHash(q)));
  const seenNormalizedText = new Set(
    existing
      .filter((q) => q.skill !== 'spatial')
      .map((q) => `${q.skill}:${q.type}:${normalizeOptionText(q.text)}`)
  );

  // Seed per-concept checkpoint maps from any existing files so resumes accumulate cleanly
  const conceptBuffers = new Map();
  for (const q of existing) {
    if (!q.skill || !q.conceptId) continue;
    const cpKey = `${q.skill}:${q.conceptId}`;
    if (!conceptBuffers.has(cpKey)) {
      conceptBuffers.set(cpKey, [...readCheckpoint(outputDir, q.skill, q.conceptId)]);
    }
    const existingHashesInBuf = new Set(conceptBuffers.get(cpKey).map((x) => computeContentHash(x)));
    const h = computeContentHash(q);
    if (!existingHashesInBuf.has(h)) conceptBuffers.get(cpKey).push(q);
  }

  const deficits = computeDeficits(existing, quotaMatrix);
  console.log(
    `[BankBuilder] Target=${quotaMatrix.reduce((s, x) => s + x.targetCount, 0)}, Existing=${existing.length}, Deficit slots=${deficits.length}`
  );

  // 1. Fill spatial deficits programmatically
  const spatialDeficits = deficits.filter((d) => d.skill === 'spatial');
  if (spatialDeficits.length > 0) {
    const existingVisualHashes = existing
      .filter((q) => q.skill === 'spatial' && q.visualHash)
      .map((q) => q.visualHash);

    const { questions: spatialGenerated } = await runSpatial({
      count: String(spatialDeficits.reduce((s, d) => s + d.missing, 0)),
      output: outputDir,
      'images-dir': imagesDir,
      slots: spatialDeficits.map((d) => ({
        conceptId: d.conceptId,
        level: d.level,
        count: d.missing,
      })),
      existingVisualHashes,
      skipJsonWrite: true,
    });

    const { validQuestions } = validateQuestions(spatialGenerated);
    const touchedConcepts = new Set();
    for (const q of validQuestions) {
      const h = computeContentHash(q);
      if (seenHashes.has(h)) continue;
      seenHashes.add(h);
      const cpKey = `${q.skill}:${q.conceptId}`;
      if (!conceptBuffers.has(cpKey)) conceptBuffers.set(cpKey, readCheckpoint(outputDir, q.skill, q.conceptId));
      conceptBuffers.get(cpKey).push(q);
      touchedConcepts.add(cpKey);
    }
    for (const cpKey of touchedConcepts) {
      const [sk, cid] = cpKey.split(':');
      writeCheckpoint(outputDir, sk, cid, conceptBuffers.get(cpKey));
    }
  }

  // 2. Fill text/math deficits grouped by (skill, conceptId) so parallel workers own isolated checkpoints
  const textDeficits = deficits.filter((d) => d.skill !== 'spatial');
  const generateTextBatch = options.generateTextBatch || createDefaultLlmBatchGenerator();
  const verifyQuantBatch =
    options.verifyQuantBatch ||
    (async (qs) => {
      const res = await verifyBatch(qs, { concurrency: 2, verifySkills: ['quantitative', 'logical'] });
      return res.verifiedQuestions;
    });

  const conceptGroupsMap = new Map();
  for (const slot of textDeficits) {
    const key = `${slot.skill}:${slot.conceptId}`;
    if (!conceptGroupsMap.has(key)) conceptGroupsMap.set(key, []);
    conceptGroupsMap.get(key).push(slot);
  }
  const conceptGroups = [...conceptGroupsMap.values()];
  const unresolvedDeficits = [];
  let groupCursor = 0;

  async function processConceptGroup(slots) {
    for (const slot of slots) {
      let remaining = slot.missing;
      let attempts = 0;
      let consecutiveFailures = 0;
      const cpKey = `${slot.skill}:${slot.conceptId}`;
      if (!conceptBuffers.has(cpKey)) {
        conceptBuffers.set(cpKey, readCheckpoint(outputDir, slot.skill, slot.conceptId));
      }

      while (remaining > 0 && attempts < maxAttempts) {
        attempts++;
        const requestCount = Math.min(batchCap, remaining);
        console.log(
          `[BankBuilder] ${slot.skill}/${slot.conceptId} L${slot.level}: need ${remaining} (attempt ${attempts}/${maxAttempts}, ${getLabel(slot.skill)})...`
        );

        try {
          const existingStems = conceptBuffers.get(cpKey).map((q) => String(q.text || '').slice(0, 120));
          const rawBatch = await generateTextBatch({
            skill: slot.skill,
            conceptId: slot.conceptId,
            level: slot.level,
            eloMin: slot.eloMin,
            eloMax: slot.eloMax,
            count: requestCount,
            attempt: consecutiveFailures + 1,
            existingStems,
          });

          const aligned = rawBatch.map((q) => ({
            ...q,
            skill: slot.skill,
            conceptId: q.conceptId || slot.conceptId,
          }));
          const { validQuestions, rejectedQuestions } = validateQuestions(aligned);

          const accepted =
            (slot.skill === 'quantitative' || slot.skill === 'logical') && validQuestions.length > 0
              ? await verifyQuantBatch(validQuestions)
              : validQuestions;

          let addedThisRound = 0;
          for (const q of accepted) {
            if (addedThisRound >= remaining) break;
            if (q.conceptId !== slot.conceptId) continue;
            const h = computeContentHash(q);
            const normKey = `${q.skill}:${q.type}:${normalizeOptionText(q.text)}`;
            if (seenHashes.has(h) || seenNormalizedText.has(normKey)) continue;
            seenHashes.add(h);
            seenNormalizedText.add(normKey);
            conceptBuffers.get(cpKey).push(q);
            addedThisRound++;
          }

          if (addedThisRound > 0) {
            writeCheckpoint(outputDir, slot.skill, slot.conceptId, conceptBuffers.get(cpKey));
            remaining -= addedThisRound;
            consecutiveFailures = 0;
            // Successful partial batch should not consume retry budget against remaining batches
            if (remaining > 0) attempts = Math.max(0, attempts - 1);
            console.log(`  ✓ ${slot.skill}/${slot.conceptId} L${slot.level}: +${addedThisRound} saved (${remaining} left).`);
          } else {
            consecutiveFailures++;
            const sampleReasons = rejectedQuestions[0]?.reasons?.slice(0, 2).join('; ') || 'duplicate/quarantined';
            console.warn(`  ! ${slot.skill}/${slot.conceptId} L${slot.level}: 0 usable questions (${sampleReasons}); backing off.`);
            await sleep(retryDelayMs * consecutiveFailures);
          }
        } catch (err) {
          consecutiveFailures++;
          console.warn(`  ✗ ${slot.skill}/${slot.conceptId} L${slot.level} error (${err.message}); backing off...`);
          await sleep(retryDelayMs * Math.pow(2, consecutiveFailures - 1));
        }
      }

      if (remaining > 0) {
        unresolvedDeficits.push({ ...slot, remaining });
      }
    }
  }

  async function conceptWorker() {
    while (true) {
      const idx = groupCursor++;
      if (idx >= conceptGroups.length) break;
      await processConceptGroup(conceptGroups[idx]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(conceptGroups.length, 1)) }, () =>
      conceptWorker()
    )
  );

  const finalInventory = loadExistingInventory(outputDir);
  return {
    totalValid: finalInventory.length,
    unresolvedDeficits,
    outputDir,
  };
}

async function runCli() {
  const args = require('util').parseArgs({
    options: {
      'per-skill': { type: 'string', default: String(TARGET_PER_SKILL) },
      output: { type: 'string', default: 'generated' },
      'images-dir': { type: 'string', default: 'public/spatial' },
      'max-attempts': { type: 'string', default: '6' },
      'batch-cap': { type: 'string', default: '4' },
      concurrency: { type: 'string', default: '2' },
      'skip-clean': { type: 'boolean', default: false },
    },
  }).values;

  const outputDir = resolveInputPath(args.output);
  const imagesDir = resolveInputPath(args['images-dir']);

  if (!args['skip-clean']) {
    const cleaned = cleanStalePreFixSpatialFiles(outputDir, imagesDir);
    if (cleaned.removedJson > 0 || cleaned.removedPng > 0) {
      console.log(
        `[BankBuilder] Cleaned stale pre-fix spatial artifacts: ${cleaned.removedJson} JSON(s), ${cleaned.removedPng} orphaned PNG(s).`
      );
    }
  }

  const result = await buildQuestionBank({
    perSkill: parseInt(args['per-skill'], 10) || TARGET_PER_SKILL,
    outputDir,
    imagesDir,
    maxAttempts: parseInt(args['max-attempts'], 10) || 6,
    batchCap: parseInt(args['batch-cap'], 10) || 4,
    concurrency: parseInt(args.concurrency, 10) || 2,
  });

  console.log(`\n[BankBuilder] Build complete. Valid bank total: ${result.totalValid}`);
  if (result.unresolvedDeficits.length > 0) {
    console.warn('[BankBuilder] Unresolved deficits remain:', result.unresolvedDeficits);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[BankBuilder] Fatal error:', err.message);
    process.exit(1);
  });
}

module.exports = {
  checkpointFilename,
  loadExistingInventory,
  computeDeficits,
  cleanStalePreFixSpatialFiles,
  buildQuestionBank,
};
