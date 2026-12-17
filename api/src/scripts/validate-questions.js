const fs = require('fs');
const path = require('path');
const { CONCEPT_IDS_BY_SKILL, ALL_CONCEPT_IDS } = require('../config/pathTopology');
const { resolveInputPath } = require('./batch-seed');

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const PAR_TIME_BOUNDS = {
  verbal: [15, 60],
  logical: [20, 90],
  quantitative: [25, 120],
  spatial: [15, 90],
};

const MALFORMED_TOKEN_RE = /\b(?:NaN|Infinity|undefined)\b|\[object Object\]/;
const SCRATCHPAD_RE = /\b(?:revised:|final question:|my option index|this is ambiguous|let['’]?s re-?(?:read|evaluate|check)|let me re-?(?:read|check)|wait,)\b/i;
// Matches division by zero (e.g. "10/0" or "10 / 0") while ignoring URLs ("//") and decimals ("/0.5") or zero-padded codes ("/02").
const DIV_BY_ZERO_RE = /(?<!\/)\/\s*0+(?![.\d])/;

function normalizeOptionText(text) {
  return String(text).trim().toLowerCase().replace(/\s+/g, ' ');
}

function hasBalancedDelimiters(text) {
  if (typeof text !== 'string') return true;
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  let unescapedDollarCount = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '$') {
      unescapedDollarCount++;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push(ch);
    } else if (pairs[ch]) {
      if (stack.length === 0 || stack.pop() !== pairs[ch]) {
        return false;
      }
    }
  }

  return stack.length === 0 && unescapedDollarCount % 2 === 0;
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function checkTextIntegrity(value, label, reasons) {
  if (typeof value !== 'string') return;
  if (MALFORMED_TOKEN_RE.test(value)) {
    reasons.push(`Malformed math/template token in ${label}`);
  }
  if (SCRATCHPAD_RE.test(value)) {
    reasons.push(`LLM draft/scratchpad leakage in ${label}`);
  }
  if (!hasBalancedDelimiters(value)) {
    reasons.push(`Unbalanced delimiters in ${label}`);
  }
  if (DIV_BY_ZERO_RE.test(value)) {
    reasons.push(`Division by zero detected in ${label}`);
  }
}

function validateQuestion(q) {
  const reasons = [];
  if (!isPlainObject(q)) {
    return { valid: false, reasons: ['Question must be an object'] };
  }

  // Core schema compliance
  if (!q.text || typeof q.text !== 'string' || q.text.trim().length <= 10) {
    reasons.push('Missing or short text');
  }
  if (!['mcq', 'numerical', 'spatial'].includes(q.type)) {
    reasons.push(`Invalid type: ${q.type}`);
  }
  if (!['verbal', 'quantitative', 'logical', 'spatial'].includes(q.skill)) {
    reasons.push(`Invalid skill: ${q.skill}`);
  }
  if (typeof q.difficulty !== 'number' || !Number.isFinite(q.difficulty) || q.difficulty < 800 || q.difficulty > 1400) {
    reasons.push(`Difficulty out of range: ${q.difficulty}`);
  }
  if (!q.explanation || typeof q.explanation !== 'string' || q.explanation.trim().length <= 20) {
    reasons.push('Missing or short explanation');
  }

  // Path topology concept mapping
  if (!q.conceptId || typeof q.conceptId !== 'string' || !ALL_CONCEPT_IDS.includes(q.conceptId)) {
    reasons.push(`Missing or unknown conceptId: ${q.conceptId}`);
  } else if (
    Array.isArray(CONCEPT_IDS_BY_SKILL[q.skill]) &&
    !CONCEPT_IDS_BY_SKILL[q.skill].includes(q.conceptId)
  ) {
    reasons.push(`conceptId "${q.conceptId}" does not belong to skill "${q.skill}"`);
  }

  // Learn mode scaffolding
  if (typeof q.strategyTip !== 'string' || q.strategyTip.trim().length === 0 || q.strategyTip.length > 200) {
    reasons.push('strategyTip must be a non-empty string up to 200 characters');
  }

  if (!isPlainObject(q.hintLevels)) {
    reasons.push('hintLevels must be an object');
  } else {
    const hints = [q.hintLevels.level1, q.hintLevels.level2, q.hintLevels.level3];
    if (hints.some((h) => typeof h !== 'string' || h.trim().length === 0)) {
      reasons.push('hintLevels must define non-empty level1, level2, and level3 strings');
    } else if (new Set(hints.map(normalizeOptionText)).size !== 3) {
      reasons.push('hintLevels level1, level2, and level3 must be distinct');
    }
  }

  // GATE parTimeSeconds range check
  const bounds = PAR_TIME_BOUNDS[q.skill];
  if (bounds) {
    if (
      typeof q.parTimeSeconds !== 'number' ||
      !Number.isInteger(q.parTimeSeconds) ||
      q.parTimeSeconds < bounds[0] ||
      q.parTimeSeconds > bounds[1]
    ) {
      reasons.push(`parTimeSeconds (${q.parTimeSeconds}) must be an integer within [${bounds[0]}, ${bounds[1]}] for ${q.skill}`);
    }
  }

  // Type-specific validation
  if (q.type === 'mcq') {
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      reasons.push('MCQ must have exactly 4 options');
    } else {
      if (q.options.some((o) => typeof o !== 'string' || o.trim().length === 0)) {
        reasons.push('MCQ options must all be non-empty strings');
      }
      const uniqueOptions = new Set(q.options.map(normalizeOptionText));
      if (uniqueOptions.size !== 4) {
        reasons.push('MCQ options must be distinct');
      }
    }
    if (!Number.isInteger(q.correctOptionIndex) || q.correctOptionIndex < 0 || q.correctOptionIndex > 3) {
      reasons.push('Invalid correctOptionIndex');
    } else if (q.skill === 'logical' && Array.isArray(q.options) && typeof q.text === 'string') {
      for (const opt of q.options) {
        const trimmedOpt = String(opt || '').trim();
        if (/^[A-Z]$/.test(trimmedOpt) && !new RegExp(`\\b${trimmedOpt}\\b`).test(q.text)) {
          reasons.push(`Logical option references missing entity "${trimmedOpt}" absent from question text`);
        }
      }
      const oppositeMatch = q.text.match(/\bopposite\s+(?:to\s+)?([A-Z])\b/i);
      const correctText = String(q.options[q.correctOptionIndex] || '').trim();
      if (oppositeMatch && correctText.toUpperCase() === oppositeMatch[1].toUpperCase()) {
        reasons.push(`Logical self-contradiction: correct option "${correctText}" matches target entity`);
      }
    }
  } else if (q.type === 'numerical') {
    if (typeof q.correctAnswer !== 'number' || !Number.isFinite(q.correctAnswer)) {
      reasons.push('Numerical must have a valid correctAnswer');
    }
    if (q.tolerance !== undefined && (typeof q.tolerance !== 'number' || !Number.isFinite(q.tolerance) || q.tolerance < 0)) {
      reasons.push('Numerical tolerance must be a non-negative finite number');
    }
  } else if (q.type === 'spatial') {
    if (!q.imagePath || typeof q.imagePath !== 'string' || q.imagePath.trim().length === 0) {
      reasons.push('Spatial must have imagePath');
    }
    if (!Array.isArray(q.imageOptions) || q.imageOptions.length !== 4 || q.imageOptions.some((o) => typeof o !== 'string' || o.trim().length === 0)) {
      reasons.push('Spatial must have exactly 4 imageOptions');
    }
    if (!Number.isInteger(q.correctImageIndex) || q.correctImageIndex < 0 || q.correctImageIndex > 3) {
      reasons.push('Invalid correctImageIndex');
    }
  }

  // wrongAnswerExplanations verification
  if (!isPlainObject(q.wrongAnswerExplanations)) {
    reasons.push('wrongAnswerExplanations must be a plain object');
  } else if (q.type === 'mcq' || q.type === 'spatial') {
    const correctIdx = q.type === 'mcq' ? q.correctOptionIndex : q.correctImageIndex;
    const keys = Object.keys(q.wrongAnswerExplanations);
    if (Number.isInteger(correctIdx) && correctIdx >= 0 && correctIdx <= 3) {
      const expectedKeys = OPTION_LETTERS.filter((_, idx) => idx !== correctIdx);
      const unknownKeys = keys.filter((k) => !expectedKeys.includes(k));
      const missingKeys = expectedKeys.filter((k) => !Object.prototype.hasOwnProperty.call(q.wrongAnswerExplanations, k));
      if (unknownKeys.length > 0) {
        reasons.push(`wrongAnswerExplanations contains invalid or correct-option keys: ${unknownKeys.join(', ')}`);
      }
      if (missingKeys.length > 0) {
        reasons.push(`wrongAnswerExplanations missing wrong option keys: ${missingKeys.join(', ')}`);
      }
      for (const k of expectedKeys) {
        const val = q.wrongAnswerExplanations[k];
        if (Object.prototype.hasOwnProperty.call(q.wrongAnswerExplanations, k) && (typeof val !== 'string' || val.trim().length === 0)) {
          reasons.push(`wrongAnswerExplanations.${k} must be a non-empty string`);
        }
      }
    }
  } else if (q.type === 'numerical') {
    for (const [k, val] of Object.entries(q.wrongAnswerExplanations)) {
      if (typeof val !== 'string' || val.trim().length === 0) {
        reasons.push(`wrongAnswerExplanations.${k} must be a non-empty string`);
      }
    }
  }

  // Malformed math / text integrity checks
  checkTextIntegrity(q.text, 'text', reasons);
  checkTextIntegrity(q.explanation, 'explanation', reasons);
  checkTextIntegrity(q.strategyTip, 'strategyTip', reasons);
  if (Array.isArray(q.options)) {
    q.options.forEach((opt, idx) => checkTextIntegrity(opt, `options[${idx}]`, reasons));
  }
  if (isPlainObject(q.hintLevels)) {
    ['level1', 'level2', 'level3'].forEach((lvl) => checkTextIntegrity(q.hintLevels[lvl], `hintLevels.${lvl}`, reasons));
  }
  if (isPlainObject(q.wrongAnswerExplanations)) {
    Object.entries(q.wrongAnswerExplanations).forEach(([k, val]) => checkTextIntegrity(val, `wrongAnswerExplanations.${k}`, reasons));
  }

  return { valid: reasons.length === 0, reasons };
}

function validateQuestions(questions) {
  const validQuestions = [];
  const rejectedQuestions = [];

  questions.forEach((q, index) => {
    const result = validateQuestion(q);
    if (result.valid) {
      validQuestions.push(q);
    } else {
      rejectedQuestions.push({ question: q, index, reasons: result.reasons });
    }
  });

  return { validQuestions, rejectedQuestions };
}

function runCli(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        input: { type: 'string', required: true },
      },
    }).values;

  const inputPath = resolveInputPath(args.input);
  let filesToProcess = [];

  if (fs.existsSync(inputPath)) {
    const stat = fs.statSync(inputPath);
    if (stat.isDirectory()) {
      const allFiles = fs
        .readdirSync(inputPath)
        .filter(
          (f) =>
            f.endsWith('.json') &&
            !f.startsWith('validated_') &&
            !f.startsWith('rejected_') &&
            !f.startsWith('verified_') &&
            !f.startsWith('bank_')
        );
      filesToProcess = allFiles.map((f) => path.join(inputPath, f));
    } else {
      filesToProcess = [inputPath];
    }
  } else {
    console.error(`Input path does not exist: ${inputPath}`);
    process.exit(1);
  }

  let totalValid = 0;
  let totalInvalid = 0;

  for (const file of filesToProcess) {
    let questions = [];
    try {
      const content = fs.readFileSync(file, 'utf8');
      questions = JSON.parse(content);
      if (!Array.isArray(questions)) {
        throw new Error('JSON root is not an array');
      }
    } catch (e) {
      console.error(`Failed to parse ${file}: ${e.message}`);
      continue;
    }

    const { validQuestions, rejectedQuestions } = validateQuestions(questions);
    totalValid += validQuestions.length;
    totalInvalid += rejectedQuestions.length;

    const timestamp = Date.now();
    const dir = path.dirname(file);
    const baseName = path.basename(file, '.json');

    if (validQuestions.length > 0) {
      const validPath = path.join(dir, `validated_${baseName}_${timestamp}.json`);
      fs.writeFileSync(validPath, JSON.stringify(validQuestions, null, 2));
    }

    if (rejectedQuestions.length > 0) {
      const rejectedPath = path.join(dir, `rejected_${baseName}_${timestamp}.json`);
      fs.writeFileSync(rejectedPath, JSON.stringify(rejectedQuestions, null, 2));
    }

    console.log(`Processed ${file}: ${validQuestions.length} valid, ${rejectedQuestions.length} rejected`);
  }

  console.log(`\nValidation Complete. Total Valid: ${totalValid}, Total Invalid: ${totalInvalid}`);
  return { totalValid, totalInvalid };
}

if (require.main === module) {
  runCli();
}

module.exports = {
  PAR_TIME_BOUNDS,
  normalizeOptionText,
  hasBalancedDelimiters,
  validateQuestion,
  validateQuestions,
  runCli,
};
