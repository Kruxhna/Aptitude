const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { User, Question } = require('../src/models');
const { CONCEPT_IDS_BY_SKILL, ALL_CONCEPT_IDS } = require('../src/config/pathTopology');
const verbalPrompt = require('../src/scripts/prompts/verbal');
const quantitativePrompt = require('../src/scripts/prompts/quantitative');
const logicalPrompt = require('../src/scripts/prompts/logical');
const { getModel, getVerifierModel } = require('../src/scripts/model-router');
const { buildSpatialScaffolding } = require('../src/scripts/generate-spatial');
const {
  PAR_TIME_BOUNDS,
  normalizeOptionText,
  hasBalancedDelimiters,
  validateQuestion,
  validateQuestions,
} = require('../src/scripts/validate-questions');
const {
  buildBlindVerifierPrompt,
  verifyQuantitativeQuestion,
  verifyBatch,
  runCli: runVerifyCli,
} = require('../src/scripts/verify-quantitative');
const { seed } = require('../src/scripts/batch-seed');

jest.setTimeout(60_000);

function makeValidMcq(overrides = {}) {
  return {
    text: 'If the ratio of boys to girls in a class is 3:5 and there are 40 students, how many girls are there?',
    type: 'mcq',
    skill: 'quantitative',
    conceptId: 'algebra-ratios',
    difficulty: 950,
    explanation: 'Total ratio parts = 3 + 5 = 8. Each part equals 40 / 8 = 5 students, so girls = 5 * 5 = 25.',
    options: ['15', '20', '25', '30'],
    correctOptionIndex: 2,
    strategyTip: 'Sum the ratio parts first, divide total count by that sum, then scale the target term.',
    hintLevels: {
      level1: 'Find the total number of equal parts in the given 3:5 ratio.',
      level2: 'Divide the 40 total students by the combined 8 parts to find one part.',
      level3: 'Multiply the 5 girl parts by the single-part value of 5.',
    },
    wrongAnswerExplanations: {
      A: '15 gives the number of boys (3 parts) instead of girls (5 parts).',
      B: '20 splits the 40 students equally rather than using the 3:5 ratio.',
      D: '30 miscalculates 5 * 6 instead of 5 * 5.',
    },
    parTimeSeconds: 45,
    ...overrides,
  };
}

function makeValidNumerical(overrides = {}) {
  return {
    text: 'A train travels 180 km at a uniform speed of 60 km/h. What is the travel time in hours?',
    type: 'numerical',
    skill: 'quantitative',
    conceptId: 'speed-time-distance',
    difficulty: 900,
    explanation: 'Time equals distance divided by speed: 180 km / 60 km/h equals 3 hours.',
    correctAnswer: 3,
    tolerance: 0.05,
    strategyTip: 'Verify matching distance and speed units, then divide total distance by uniform speed.',
    hintLevels: {
      level1: 'Recall the formula linking distance, uniform speed, and travel time.',
      level2: 'Confirm distance in km and speed in km/h share consistent hour units.',
      level3: 'Divide 180 by 60 to compute the exact travel duration in hours.',
    },
    wrongAnswerExplanations: {},
    parTimeSeconds: 35,
    ...overrides,
  };
}

function makeValidSpatial(tplIndex = 0, diff = 3, correctImageIndex = 1) {
  return {
    text: 'Which figure shows the 3x3 asymmetric dot grid rotated 90 degrees clockwise?',
    type: 'spatial',
    skill: 'spatial',
    difficulty: 1000,
    explanation: 'Rotating the 3x3 asymmetric dot grid 90 degrees clockwise maps top-row cells into the right column.',
    imagePath: '/assets/spatial/sample_main.png',
    imageOptions: [
      '/assets/spatial/opt_0.png',
      '/assets/spatial/opt_1.png',
      '/assets/spatial/opt_2.png',
      '/assets/spatial/opt_3.png',
    ],
    correctImageIndex,
    ...buildSpatialScaffolding(tplIndex, diff, correctImageIndex),
  };
}

describe('Question Generation Pipeline, Validation, Verification & Non-Destructive Seeding', () => {
  describe('Prompt Templates Contract', () => {
    const promptCases = [
      { skill: 'verbal', mod: verbalPrompt },
      { skill: 'quantitative', mod: quantitativePrompt },
      { skill: 'logical', mod: logicalPrompt },
    ];

    test.each(promptCases)(
      '$skill prompt requires all 5 Learn Mode scaffolding fields and injects only $skill concepts',
      ({ skill, mod }) => {
        const expectedConcepts = CONCEPT_IDS_BY_SKILL[skill];
        const otherConcepts = ALL_CONCEPT_IDS.filter((id) => !expectedConcepts.includes(id));

        expect(expectedConcepts.length).toBeGreaterThan(0);
        for (const cid of expectedConcepts) {
          expect(mod.systemPrompt).toContain(cid);
        }
        for (const foreignId of otherConcepts) {
          expect(mod.systemPrompt).not.toContain(foreignId);
        }

        for (const field of [
          'conceptId',
          'strategyTip',
          'hintLevels',
          'wrongAnswerExplanations',
          'parTimeSeconds',
        ]) {
          expect(mod.systemPrompt).toContain(`"${field}"`);
        }

        const targeted = mod.userPrompt(5, 3, expectedConcepts[0]);
        expect(targeted).toContain(expectedConcepts[0]);

        const spread = mod.userPrompt(10);
        expect(spread).toContain(expectedConcepts[0]);
      }
    );
  });

  describe('Hardened Question Validator', () => {
    test('accepts valid MCQ, numerical, and scaffolded spatial questions', () => {
      const batch = [
        makeValidMcq(),
        makeValidMcq({
          skill: 'verbal',
          conceptId: 'vocabulary-synonyms',
          parTimeSeconds: 25,
        }),
        makeValidMcq({
          skill: 'logical',
          conceptId: 'deductive-syllogisms',
          parTimeSeconds: 40,
        }),
        makeValidNumerical(),
        makeValidSpatial(0, 2, 1),
        makeValidSpatial(1, 3, 2),
        makeValidSpatial(2, 5, 0),
      ];

      const { validQuestions, rejectedQuestions } = validateQuestions(batch);
      expect(rejectedQuestions).toEqual([]);
      expect(validQuestions).toHaveLength(batch.length);
    });

    test('rejects missing, unknown, or cross-skill conceptId', () => {
      expect(validateQuestion(makeValidMcq({ conceptId: '' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ conceptId: 'unknown-slug' })).valid).toBe(false);
      const crossSkill = validateQuestion(
        makeValidMcq({ skill: 'quantitative', conceptId: 'vocabulary-synonyms' })
      );
      expect(crossSkill.valid).toBe(false);
      expect(crossSkill.reasons.some((r) => r.includes('does not belong'))).toBe(true);
    });

    test('rejects missing, empty, or over-length strategyTip (>200 chars)', () => {
      expect(validateQuestion(makeValidMcq({ strategyTip: '   ' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ strategyTip: 'x'.repeat(201) })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ strategyTip: 'x'.repeat(200) })).valid).toBe(true);
    });

    test('rejects incomplete or duplicate hintLevels', () => {
      expect(validateQuestion(makeValidMcq({ hintLevels: null })).valid).toBe(false);
      expect(
        validateQuestion(
          makeValidMcq({ hintLevels: { level1: 'A', level2: '', level3: 'C' } })
        ).valid
      ).toBe(false);
      expect(
        validateQuestion(
          makeValidMcq({
            hintLevels: { level1: 'Same Hint', level2: '  same   hint ', level3: 'Distinct' },
          })
        ).valid
      ).toBe(false);
    });

    test('enforces exact wrongAnswerExplanations keys for MCQ and rejects unknown or correct keys', () => {
      expect(
        validateQuestion(
          makeValidMcq({
            wrongAnswerExplanations: { A: 'Why A wrong', B: 'Why B wrong' },
          })
        ).valid
      ).toBe(false);

      expect(
        validateQuestion(
          makeValidMcq({
            wrongAnswerExplanations: {
              A: 'Why A wrong',
              B: 'Why B wrong',
              C: 'Should not explain correct C',
              D: 'Why D wrong',
            },
          })
        ).valid
      ).toBe(false);
    });

    test('enforces skill-specific integer parTimeSeconds bounds', () => {
      expect(validateQuestion(makeValidMcq({ skill: 'verbal', conceptId: 'vocabulary-synonyms', parTimeSeconds: 10 })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ skill: 'quantitative', parTimeSeconds: 121 })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ skill: 'quantitative', parTimeSeconds: 45.5 })).valid).toBe(false);
      expect(PAR_TIME_BOUNDS.quantitative).toEqual([25, 120]);
    });

    test('rejects normalized duplicate MCQ options and invalid numerical tolerance', () => {
      expect(normalizeOptionText('  Hello   WORLD ')).toBe('hello world');
      expect(
        validateQuestion(makeValidMcq({ options: ['25', ' 25 ', '30', '35'] })).valid
      ).toBe(false);
      expect(
        validateQuestion(makeValidNumerical({ correctAnswer: Number.NaN })).valid
      ).toBe(false);
      expect(
        validateQuestion(makeValidNumerical({ tolerance: -0.1 })).valid
      ).toBe(false);
    });

    test('rejects malformed math tokens, unbalanced delimiters, and division by zero', () => {
      expect(hasBalancedDelimiters('(a + [b * {c}]) + $x^2$ and \\$50')).toBe(true);
      expect(hasBalancedDelimiters('(a + b')).toBe(false);
      expect(hasBalancedDelimiters('Value is $x^2 + 1')).toBe(false);

      expect(validateQuestion(makeValidMcq({ text: 'If x equals NaN, find 2x + 3 for the series.' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ explanation: 'Evaluating 10 / 0 yields an undefined value in arithmetic.' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ text: 'Compute (a + b * [c - d] when $x = 5 is unpaired.' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ text: 'Divide 10 / 0 to check whether zero denominator fails.' })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ text: 'Compute 10/0 right away to see denominator checks work.' })).valid).toBe(false);
      // Escaped \$ currency and fractional denominator /0.5 must be accepted
      expect(validateQuestion(makeValidMcq({ text: 'An item costs \\$50 and scales by 1/0.5 = 2x. Find the final price.' })).valid).toBe(true);
    });
  });

  describe('Second-Pass Quantitative Verifier', () => {
    test('routes quantitative verification to distinct verifier model', () => {
      expect(getVerifierModel('quantitative')).not.toBe(getModel('quantitative'));
    });

    test('buildBlindVerifierPrompt redacts answers and explanations', () => {
      const q = makeValidMcq({ explanation: 'SECRET_EXPLANATION_STRING' });
      const prompt = buildBlindVerifierPrompt(q);
      expect(prompt).toContain(q.text);
      expect(prompt).toContain('A) 15');
      expect(prompt).not.toContain('SECRET_EXPLANATION_STRING');
      expect(prompt).not.toContain('correctOptionIndex');
    });

    test('passes matching MCQ, quarantines mismatched MCQ, and checks numerical tolerance', async () => {
      const mcq = makeValidMcq();
      const passRes = await verifyQuantitativeQuestion(mcq, {
        retryDelayMs: 0,
        solveFn: async () => ({ answerIndex: 2 }),
      });
      expect(passRes.verified).toBe(true);
      expect(passRes.skipped).toBe(false);

      const failRes = await verifyQuantitativeQuestion(mcq, {
        retryDelayMs: 0,
        solveFn: async () => ({ answerIndex: 0 }),
      });
      expect(failRes.verified).toBe(false);
      expect(failRes.candidateAnswer).toBe(0);

      const num = makeValidNumerical({ correctAnswer: 12.5, tolerance: 0.05 });
      const tolPass = await verifyQuantitativeQuestion(num, {
        retryDelayMs: 0,
        solveFn: async () => ({ answer: 12.53 }),
      });
      expect(tolPass.verified).toBe(true);

      const tolFail = await verifyQuantitativeQuestion(num, {
        retryDelayMs: 0,
        solveFn: async () => ({ answer: 12.6 }),
      });
      expect(tolFail.verified).toBe(false);
    });

    test('retries transient solver errors, quarantines on retry exhaustion, and passes through non-quant', async () => {
      let attempts = 0;
      const recovered = await verifyQuantitativeQuestion(makeValidMcq(), {
        retryDelayMs: 0,
        solveFn: async () => {
          attempts++;
          if (attempts < 3) throw new Error('Transient 429');
          return { answerIndex: 2 };
        },
      });
      expect(recovered.verified).toBe(true);
      expect(attempts).toBe(3);

      const exhausted = await verifyQuantitativeQuestion(makeValidMcq(), {
        retryDelayMs: 0,
        solveFn: async () => {
          throw new Error('Persistent failure');
        },
      });
      expect(exhausted.verified).toBe(false);
      expect(exhausted.reason).toContain('Persistent failure');

      const verbalSpy = jest.fn();
      const batch = await verifyBatch(
        [
          makeValidMcq({ skill: 'verbal', conceptId: 'vocabulary-synonyms', parTimeSeconds: 25 }),
          makeValidSpatial(0, 2, 1),
          makeValidMcq(),
          makeValidNumerical(),
        ],
        {
          concurrency: 2,
          retryDelayMs: 0,
          solveFn: async (q) => {
            if (q.skill !== 'quantitative') {
              verbalSpy();
            }
            return q.type === 'mcq' ? { answerIndex: 2 } : { answer: 999 };
          },
        }
      );

      expect(verbalSpy).not.toHaveBeenCalled();
      expect(batch.stats).toEqual({
        total: 4,
        passed: 1,
        skipped: 2,
        quarantined: 1,
      });
      expect(batch.verifiedQuestions).toHaveLength(3);
      expect(batch.rejectedQuestions).toHaveLength(1);
    });

    test('runCli --dry-run exits cleanly without network calls or file writes', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quant-dryrun-'));
      try {
        const samplePath = path.join(tmpDir, 'validated_sample.json');
        fs.writeFileSync(samplePath, JSON.stringify([makeValidMcq(), makeValidMcq({ skill: 'verbal', conceptId: 'vocabulary-synonyms', parTimeSeconds: 25 })]));
        const summary = await runVerifyCli({ input: tmpDir, 'dry-run': true, concurrency: '2' });
        expect(summary.total).toBe(2);
        expect(summary.quarantined).toBe(0);
        expect(fs.readdirSync(tmpDir)).toEqual(['validated_sample.json']);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('Non-Destructive Batch Seeding (MongoMemoryServer)', () => {
    let mongoServer;
    let tmpDir;

    beforeAll(async () => {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'batch-seed-test-'));
    }, 120_000);

    afterEach(async () => {
      const collections = mongoose.connection.collections;
      for (const key in collections) {
        await collections[key].deleteMany();
      }
      if (tmpDir && fs.existsSync(tmpDir)) {
        for (const f of fs.readdirSync(tmpDir)) {
          fs.unlinkSync(path.join(tmpDir, f));
        }
      }
    });

    afterAll(async () => {
      await mongoose.disconnect();
      if (mongoServer) {
        await mongoServer.stop();
      }
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    test('persists all 5 Learn Mode scaffolding fields, prefers verified_ over superseded validated_, and preserves User progress across re-runs', async () => {
      await User.create({
        authId: 'learner-001',
        displayName: 'Aditi',
        xpTotal: 640,
        elo: { verbal: 1120, quantitative: 1185, logical: 1090, spatial: 1040 },
        streak: { current: 9, freezesAvailable: 2, lastCompletedUTCDate: '2026-12-10' },
        pathProgress: [
          { nodeId: 'node-1', state: 'PERFECT', accuracy: 1.0, timesCompleted: 2 },
        ],
      });

      const approvedMcq = makeValidMcq();
      const quarantinedMcq = makeValidMcq({
        text: 'Quarantined question that should not be seeded because verified_ supersedes validated_.',
      });

      // Simulate pipeline output: validated_* contains both, verified_* contains only approved
      fs.writeFileSync(
        path.join(tmpDir, 'validated_quant_batch.json'),
        JSON.stringify([approvedMcq, quarantinedMcq], null, 2)
      );
      fs.writeFileSync(
        path.join(tmpDir, 'verified_validated_quant_batch_999.json'),
        JSON.stringify([approvedMcq], null, 2)
      );

      await seed({ input: tmpDir });
      await seed({ input: tmpDir }); // Re-run must be idempotent & non-destructive

      const savedQuestions = await Question.find({});
      expect(savedQuestions).toHaveLength(1);
      const q = savedQuestions[0];
      expect(q.conceptId).toBe('algebra-ratios');
      expect(q.strategyTip).toBe(approvedMcq.strategyTip);
      expect(q.hintLevels.level1).toBe(approvedMcq.hintLevels.level1);
      expect(q.hintLevels.level2).toBe(approvedMcq.hintLevels.level2);
      expect(q.hintLevels.level3).toBe(approvedMcq.hintLevels.level3);
      expect(q.wrongAnswerExplanations.get('A')).toBe(approvedMcq.wrongAnswerExplanations.A);
      expect(q.wrongAnswerExplanations.get('B')).toBe(approvedMcq.wrongAnswerExplanations.B);
      expect(q.wrongAnswerExplanations.get('D')).toBe(approvedMcq.wrongAnswerExplanations.D);
      expect(q.parTimeSeconds).toBe(45);

      const userAfter = await User.findOne({ authId: 'learner-001' }).lean();
      expect(userAfter.xpTotal).toBe(640);
      expect(userAfter.elo.quantitative).toBe(1185);
      expect(userAfter.streak.current).toBe(9);
      expect(userAfter.pathProgress).toHaveLength(1);
      expect(userAfter.pathProgress[0].state).toBe('PERFECT');
    });
  });
});
