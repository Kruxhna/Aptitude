const fs = require('fs');
const path = require('path');
const { getVerifierModel } = require('./model-router');
const { resolveInputPath } = require('./batch-seed');
const { scoreAnswer } = require('../utils/scorer');

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MAX_RETRIES = 2;

function buildBlindVerifierPrompt(question) {
  if (question.type === 'mcq' && Array.isArray(question.options)) {
    const formattedOptions = question.options
      .map((opt, idx) => `${OPTION_LETTERS[idx]}) ${opt}`)
      .join('\n');

    return [
      `Solve this GATE ${question.skill || 'quantitative'} aptitude multiple-choice question independently from scratch.`,
      'Return ONLY a strict JSON object with no markdown or extra prose: {"answerIndex": <integer 0-3>}',
      'Mapping: A=0, B=1, C=2, D=3.',
      '',
      `Question: ${question.text}`,
      'Options:',
      formattedOptions,
    ].join('\n');
  }

  return [
    'Solve this GATE quantitative aptitude numerical question independently from scratch.',
    'Return ONLY a strict JSON object with no markdown or extra prose: {"answer": <number>}',
    '',
    `Question: ${question.text}`,
  ].join('\n');
}

function parseSolverPayload(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(cleaned);
}

function extractCandidateAnswer(question, solverResult) {
  if (solverResult === null || typeof solverResult !== 'object') {
    return null;
  }

  if (question.type === 'mcq') {
    const raw =
      solverResult.answerIndex !== undefined
        ? solverResult.answerIndex
        : solverResult.answer;

    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3) {
      return raw;
    }
    if (typeof raw === 'string') {
      const upper = raw.trim().toUpperCase();
      const letterIdx = OPTION_LETTERS.indexOf(upper);
      if (letterIdx !== -1) return letterIdx;
      const numeric = Number(upper);
      if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 3) return numeric;
    }
    return null;
  }

  if (question.type === 'numerical') {
    const raw =
      solverResult.answer !== undefined
        ? solverResult.answer
        : solverResult.value;
    const numeric = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(numeric) ? numeric : null;
  }

  return null;
}

function createOpenRouterSolver() {
  let client = null;

  return async function openRouterSolve(question, prompt) {
    if (!process.env.OPENROUTER_API_KEY) {
      throw new Error('OPENROUTER_API_KEY is required for live quantitative verification');
    }
    if (!client) {
      const OpenAI = require('openai');
      client = new OpenAI({
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: process.env.OPENROUTER_API_KEY,
      });
    }

    const model = getVerifierModel(question.skill || 'quantitative');
    const reqPayload = {
      model,
      temperature: 0,
      max_tokens: 1600,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'You are an independent GATE aptitude solver. Verify constraints and return strict JSON only.',
        },
        { role: 'user', content: prompt },
      ],
    };
    if (model.includes('qwen3.7')) {
      reqPayload.reasoning = { effort: 'low' };
    }
    const completion = await client.chat.completions.create(reqPayload);

    const content = completion?.choices?.[0]?.message?.content;
    return parseSolverPayload(content);
  };
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

async function solveWithRetry(question, solveFn, retryDelayMs) {
  const prompt = buildBlindVerifierPrompt(question);
  let lastErr = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const raw = await solveFn(question, prompt);
      const parsed = typeof raw === 'string' ? parseSolverPayload(raw) : raw;
      return { ok: true, result: parsed };
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_RETRIES) {
        await sleep(retryDelayMs * Math.pow(2, attempt));
      }
    }
  }

  return { ok: false, error: lastErr ? lastErr.message : 'Solver failed' };
}

async function verifyQuantitativeQuestion(question, options = {}) {
  const verifySkills = Array.isArray(options.verifySkills)
    ? options.verifySkills
    : ['quantitative'];

  if (!question || !verifySkills.includes(question.skill)) {
    return {
      verified: true,
      skipped: true,
      reason: 'Pass-through skill',
      question,
    };
  }

  const solveFn = options.solveFn;
  const retryDelayMs =
    typeof options.retryDelayMs === 'number' ? options.retryDelayMs : 500;

  if (options.dryRun && !solveFn) {
    // Validate prompt construction locally without triggering remote LLM calls.
    buildBlindVerifierPrompt(question);
    return {
      verified: true,
      skipped: true,
      reason: 'Dry run check',
      question,
    };
  }

  const activeSolver = solveFn || createOpenRouterSolver();
  const attempt = await solveWithRetry(question, activeSolver, retryDelayMs);

  if (!attempt.ok) {
    return {
      verified: false,
      skipped: false,
      candidateAnswer: null,
      reason: `Verifier error after ${MAX_RETRIES + 1} attempts: ${attempt.error}`,
      question,
    };
  }

  const candidateAnswer = extractCandidateAnswer(question, attempt.result);
  if (candidateAnswer === null) {
    return {
      verified: false,
      skipped: false,
      candidateAnswer: null,
      reason: 'Verifier returned an unparseable or out-of-range answer',
      question,
    };
  }

  const { correct, correctAnswer } = scoreAnswer(question, candidateAnswer);
  if (!correct) {
    return {
      verified: false,
      skipped: false,
      candidateAnswer,
      expectedAnswer: correctAnswer,
      reason: `Answer mismatch: verifier solved ${candidateAnswer}, expected ${correctAnswer}`,
      question,
    };
  }

  return {
    verified: true,
    skipped: false,
    candidateAnswer,
    question,
  };
}

async function verifyBatch(questions, options = {}) {
  const concurrency = Math.max(1, Number(options.concurrency) || 3);
  const sharedSolver =
    options.solveFn || (options.dryRun ? null : createOpenRouterSolver());

  const results = new Array(questions.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= questions.length) break;
      results[idx] = await verifyQuantitativeQuestion(questions[idx], {
        ...options,
        solveFn: sharedSolver,
      });
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(questions.length, 1)) }, () =>
    worker()
  );
  await Promise.all(workers);

  const verifiedQuestions = [];
  const rejectedQuestions = [];
  let passed = 0;
  let skipped = 0;

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (res.verified) {
      verifiedQuestions.push(res.question);
      if (res.skipped) skipped++;
      else passed++;
    } else {
      rejectedQuestions.push({
        index: i,
        question: res.question,
        candidateAnswer: res.candidateAnswer,
        reason: res.reason,
      });
    }
  }

  return {
    verifiedQuestions,
    rejectedQuestions,
    stats: {
      total: questions.length,
      passed,
      skipped,
      quarantined: rejectedQuestions.length,
    },
  };
}

function collectInputFiles(inputPath) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input path does not exist: ${inputPath}`);
  }
  const stat = fs.statSync(inputPath);
  if (!stat.isDirectory()) {
    return [inputPath];
  }

  const jsonFiles = fs
    .readdirSync(inputPath)
    .filter((f) => f.endsWith('.json') && !f.startsWith('rejected_') && !f.startsWith('verified_'));

  const validatedFiles = jsonFiles.filter((f) => f.startsWith('validated_'));
  const targetFiles = validatedFiles.length > 0 ? validatedFiles : jsonFiles;
  return targetFiles.map((f) => path.join(inputPath, f));
}

async function runCli(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        input: { type: 'string', default: 'generated' },
        output: { type: 'string' },
        rejected: { type: 'string' },
        concurrency: { type: 'string', default: '3' },
        'dry-run': { type: 'boolean', default: false },
      },
    }).values;

  const dryRun = Boolean(args['dry-run']);
  const concurrency = Math.max(1, parseInt(args.concurrency, 10) || 3);
  const inputPath = resolveInputPath(args.input);
  const filesToProcess = collectInputFiles(inputPath);

  const summary = {
    files: filesToProcess.length,
    total: 0,
    passed: 0,
    skipped: 0,
    quarantined: 0,
    dryRun,
  };

  for (const file of filesToProcess) {
    const questions = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(questions)) {
      throw new Error(`JSON root is not an array in ${file}`);
    }

    const batch = await verifyBatch(questions, { concurrency, dryRun });
    summary.total += batch.stats.total;
    summary.passed += batch.stats.passed;
    summary.skipped += batch.stats.skipped;
    summary.quarantined += batch.stats.quarantined;

    if (!dryRun) {
      const ts = Date.now();
      const dir = path.dirname(file);
      const base = path.basename(file, '.json');

      if (batch.verifiedQuestions.length > 0 || batch.rejectedQuestions.length > 0) {
        const outPath =
          args.output && filesToProcess.length === 1
            ? path.resolve(process.cwd(), args.output)
            : path.join(dir, `verified_${base}_${ts}.json`);
        fs.writeFileSync(outPath, JSON.stringify(batch.verifiedQuestions, null, 2));
      }

      if (batch.rejectedQuestions.length > 0) {
        const rejPath =
          args.rejected && filesToProcess.length === 1
            ? path.resolve(process.cwd(), args.rejected)
            : path.join(dir, `rejected_quant_${base}_${ts}.json`);
        fs.writeFileSync(rejPath, JSON.stringify(batch.rejectedQuestions, null, 2));
      }
    }

    console.log(
      `${dryRun ? '[DRY RUN] ' : ''}Processed ${file}: ${batch.verifiedQuestions.length} verified (${batch.stats.passed} solved, ${batch.stats.skipped} pass-through), ${batch.stats.quarantined} quarantined`
    );
  }

  console.log(
    `\nQuantitative Verification Complete (${getVerifierModel('quantitative')}). Total: ${summary.total}, Verified: ${summary.passed + summary.skipped}, Quarantined: ${summary.quarantined}`
  );
  return summary;
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Quantitative verification failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  MAX_RETRIES,
  buildBlindVerifierPrompt,
  parseSolverPayload,
  verifyQuantitativeQuestion,
  verifyBatch,
  runCli,
};
