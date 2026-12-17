require('dotenv').config({ path: require('path').resolve(__dirname, '../../../.env') });
const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const { getModel, getLabel } = require('./model-router');
const { CONCEPT_IDS_BY_SKILL } = require('../config/pathTopology');
const { getEloBand, randomEloForLevel } = require('./bankConfig');

function mapToElo(level) {
  return randomEloForLevel(level);
}

function normalizeGeneratedQuestion(q, { skill, model, fallbackConceptId, targetLevel }) {
  const conceptPool = CONCEPT_IDS_BY_SKILL[skill] || [];
  const normalizedConcept =
    typeof q.conceptId === 'string' && conceptPool.includes(q.conceptId.trim())
      ? q.conceptId.trim()
      : fallbackConceptId || conceptPool[0] || null;

  let normalizedDifficulty;
  if (targetLevel) {
    const band = getEloBand(targetLevel);
    normalizedDifficulty =
      typeof q.difficulty === 'number' && q.difficulty >= band.min && q.difficulty <= band.max
        ? Math.round(q.difficulty)
        : randomEloForLevel(targetLevel);
  } else {
    normalizedDifficulty =
      typeof q.difficulty === 'number' && q.difficulty >= 800 && q.difficulty <= 1400
        ? Math.round(q.difficulty)
        : mapToElo(q.difficulty);
  }

  const out = {
    ...q,
    skill,
    difficulty: normalizedDifficulty,
    active: true,
    _model: model,
    conceptId: normalizedConcept,
  };

  if (typeof q.strategyTip === 'string') {
    out.strategyTip = q.strategyTip.trim();
  }
  if (q.hintLevels && typeof q.hintLevels === 'object') {
    out.hintLevels = {
      level1: typeof q.hintLevels.level1 === 'string' ? q.hintLevels.level1.trim() : q.hintLevels.level1,
      level2: typeof q.hintLevels.level2 === 'string' ? q.hintLevels.level2.trim() : q.hintLevels.level2,
      level3: typeof q.hintLevels.level3 === 'string' ? q.hintLevels.level3.trim() : q.hintLevels.level3,
    };
  }
  if (q.wrongAnswerExplanations && typeof q.wrongAnswerExplanations === 'object') {
    out.wrongAnswerExplanations = { ...q.wrongAnswerExplanations };
  } else if (q.type === 'numerical') {
    out.wrongAnswerExplanations = {};
  }
  if (q.type === 'numerical') {
    delete out.options;
    delete out.correctOptionIndex;
  }
  if (q.parTimeSeconds !== undefined) {
    const parsedPar = Number(q.parTimeSeconds);
    if (Number.isFinite(parsedPar)) out.parTimeSeconds = Math.round(parsedPar);
  }
  return out;
}

async function callApi(openai, messages, model, options = {}) {
  const payload = {
    model,
    messages,
    response_format: { type: 'json_object' },
    max_tokens: model.endsWith(':free') ? 10000 : 3000,
  };
  // Only disable reasoning on verbal calls where creative/language tasks don't trigger CoT scratchpad leaks
  if (options.skill === 'verbal' && model.includes('qwen3.7')) {
    payload.reasoning = { effort: 'none' };
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request timed out after 120s')), 120000);
    openai.chat.completions
      .create(payload)
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

async function generateBatch(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        skill: { type: 'string' },
        count: { type: 'string', default: '10' },
        difficulty: { type: 'string' },
        concept: { type: 'string' },
        output: { type: 'string', default: 'generated' },
      },
    }).values;

  if (!args.skill || !['verbal', 'quantitative', 'logical'].includes(args.skill)) {
    console.error(
      'Usage: node generate-questions.js --skill <verbal|quantitative|logical> [--count N] [--difficulty 1-5] [--concept slug] [--output dir]'
    );
    process.exit(1);
  }

  const count = parseInt(args.count, 10);
  const difficulty = args.difficulty ? parseInt(args.difficulty, 10) : null;
  const outputDir = path.resolve(__dirname, '../../..', args.output);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const promptModule = require(`./prompts/${args.skill}`);
  const openai = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY,
  });

  const primaryModel = getModel(args.skill, false);
  const fallbackModel = getModel(args.skill, true);
  const modelLabel = getLabel(args.skill);
  const conceptPool = CONCEPT_IDS_BY_SKILL[args.skill] || [];

  console.log('\n🤖 Model Router');
  console.log(`  Skill:    ${args.skill}`);
  console.log(`  Primary:  ${primaryModel} (${modelLabel})`);
  console.log(`  Fallback: ${fallbackModel}`);
  console.log(`  Target:   ${count} questions in batches of 5\n`);

  const batchSize = 5;
  const allQuestions = [];
  const totalBatches = Math.ceil(count / batchSize);

  for (let i = 0; i < count; i += batchSize) {
    const currentBatchSize = Math.min(batchSize, count - i);
    const batchNum = Math.floor(i / batchSize) + 1;
    const targetConcept =
      args.concept ||
      (conceptPool.length > 0 ? conceptPool[(batchNum - 1) % conceptPool.length] : undefined);

    console.log(
      `Batch ${batchNum}/${totalBatches} — ${currentBatchSize} questions (${targetConcept || 'all'})...`
    );

    const messages = [
      { role: 'system', content: promptModule.systemPrompt },
      { role: 'user', content: promptModule.userPrompt(currentBatchSize, difficulty, targetConcept) },
    ];

    let success = false;

    try {
      console.log(`  → ${primaryModel}`);
      const completion = await callApi(openai, messages, primaryModel, { skill: args.skill });
      const data = JSON.parse(completion.choices[0].message.content);
      if (!data.questions || !Array.isArray(data.questions)) {
        throw new Error('Missing "questions" array');
      }
      allQuestions.push(
        ...data.questions.map((q) =>
          normalizeGeneratedQuestion(q, {
            skill: args.skill,
            model: primaryModel,
            fallbackConceptId: targetConcept,
          })
        )
      );
      console.log(`  ✓ Primary succeeded. Total: ${allQuestions.length}/${count}`);
      success = true;
    } catch (primaryErr) {
      console.error(`  ✗ Primary failed: ${primaryErr.message}`);
    }

    if (!success && fallbackModel) {
      try {
        console.log(`  → Fallback: ${fallbackModel}`);
        const completion = await callApi(openai, messages, fallbackModel, { skill: args.skill });
        const data = JSON.parse(completion.choices[0].message.content);
        if (!data.questions || !Array.isArray(data.questions)) {
          throw new Error('Missing "questions" array');
        }
        allQuestions.push(
          ...data.questions.map((q) =>
            normalizeGeneratedQuestion(q, {
              skill: args.skill,
              model: fallbackModel,
              fallbackConceptId: targetConcept,
            })
          )
        );
        console.log(`  ✓ Fallback succeeded. Total: ${allQuestions.length}/${count}`);
      } catch (fallbackErr) {
        console.error(`  ✗ Fallback also failed: ${fallbackErr.message}. Skipping batch.`);
      }
    }
  }

  const timestamp = Date.now();
  const diffLabel = difficulty ? `diff${difficulty}` : 'bellcurve';
  const filePath = path.join(outputDir, `${args.skill}_${diffLabel}_${timestamp}.json`);

  if (allQuestions.length > 0) {
    fs.writeFileSync(filePath, JSON.stringify(allQuestions, null, 2));
    const modelStats = allQuestions.reduce((acc, q) => {
      acc[q._model || 'unknown'] = (acc[q._model || 'unknown'] || 0) + 1;
      return acc;
    }, {});
    console.log(`\n✅ Done! Wrote ${allQuestions.length} questions → ${filePath}`);
    console.log('📊 Model usage:');
    Object.entries(modelStats).forEach(([m, n]) => console.log(`   ${m}: ${n} questions`));
  } else {
    console.log('No questions generated.');
  }
}

if (require.main === module) {
  generateBatch();
}

module.exports = {
  generateBatch,
  normalizeGeneratedQuestion,
  callApi,
  mapToElo,
};
