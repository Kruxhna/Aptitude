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
const { auditBank } = require('../src/scripts/audit-question-bank');
const { buildQuestionBank, computeDeficits, checkpointFilename } = require('../src/scripts/build-question-bank');
const { buildTargetQuotaMatrix, ELO_BANDS } = require('../src/scripts/bankConfig');
const { generateLogicalBatch } = require('../src/scripts/logical-templates/puzzles');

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

    test('rejects LLM scratchpad leakage and logical MCQ options naming missing entities', () => {
      const leaked = makeValidMcq({
        skill: 'logical',
        conceptId: 'deductive-syllogisms',
        parTimeSeconds: 40,
        explanation: 'Wait, let me re-read the premises. Revised: option B follows cleanly.',
      });
      const resLeak = validateQuestion(leaked);
      expect(resLeak.valid).toBe(false);
      expect(resLeak.reasons.some((r) => /scratchpad|draft/i.test(r))).toBe(true);

      const missingEntity = makeValidMcq({
        skill: 'logical',
        conceptId: 'seating-arrangements',
        parTimeSeconds: 45,
        text: 'Six friends P, Q, R, S, T, and U sit around a circular table facing center. Who sits opposite P?',
        options: ['A', 'B', 'C', 'Q'],
        correctOptionIndex: 3,
      });
      const resEntity = validateQuestion(missingEntity);
      expect(resEntity.valid).toBe(false);
      expect(resEntity.reasons.some((r) => /entity/i.test(r))).toBe(true);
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

      // Verify spatial visualHash also persists in MongoDB instead of being stripped by schema
      const assetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-vh-'));
      try {
        const okPng = path.join(assetDir, 'ok.png');
        fs.writeFileSync(okPng, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        const sp1 = makeValidSpatial(0, 3, 1);
        sp1.visualHash = 'shared_dup_visual_hash';
        sp1.imagePath = '/assets/spatial/ok.png';
        sp1.imageOptions = ['/assets/spatial/ok.png', '/assets/spatial/ok.png', '/assets/spatial/ok.png', '/assets/spatial/ok.png'];
        const sp2 = makeValidSpatial(1, 3, 2);
        sp2.text = 'Different spatial prompt sharing identical visualHash on purpose.';
        sp2.visualHash = 'shared_dup_visual_hash';
        sp2.imagePath = '/assets/spatial/ok.png';
        sp2.imageOptions = ['/assets/spatial/ok.png', '/assets/spatial/ok.png', '/assets/spatial/ok.png', '/assets/spatial/ok.png'];

        fs.writeFileSync(path.join(tmpDir, 'bank_spatial_dup.json'), JSON.stringify([sp1, sp2]));
        await seed({ input: tmpDir });
        const persistedSpatial = await Question.find({ skill: 'spatial' }).lean();
        expect(persistedSpatial).toHaveLength(2);
        expect(persistedSpatial[0].visualHash).toBe('shared_dup_visual_hash');
        expect(persistedSpatial[1].visualHash).toBe('shared_dup_visual_hash');
        const dbAudit = auditBank(persistedSpatial, { minTotal: 1, maxTotal: 100, minPerSkill: 0, maxPerSkill: 100, minPerConcept: 0, publicDir: assetDir });
        expect(dbAudit.stats.duplicateVisualCount).toBe(1);
      } finally {
        fs.rmSync(assetDir, { recursive: true, force: true });
      }

      const userAfter = await User.findOne({ authId: 'learner-001' }).lean();
      expect(userAfter.xpTotal).toBe(640);
      expect(userAfter.elo.quantitative).toBe(1185);
      expect(userAfter.streak.current).toBe(9);
      expect(userAfter.pathProgress).toHaveLength(1);
      expect(userAfter.pathProgress[0].state).toBe('PERFECT');
    });
  });

  describe('ELO 800-1400 Validation, Bank Quota Builder & Bank Audit', () => {
    test('validator accepts full ELO range 800..1400 and rejects out-of-range difficulties', () => {
      expect(validateQuestion(makeValidMcq({ difficulty: 1280 })).valid).toBe(true);
      expect(validateQuestion(makeValidMcq({ difficulty: 1400 })).valid).toBe(true);
      expect(validateQuestion(makeValidMcq({ difficulty: 799 })).valid).toBe(false);
      expect(validateQuestion(makeValidMcq({ difficulty: 1401 })).valid).toBe(false);
    });

    test('quota matrix spans all 4 skills (120 each = 480 total) and 5 bell-curve ELO bands', () => {
      expect(ELO_BANDS).toHaveLength(5);
      const matrix = buildTargetQuotaMatrix({ perSkill: 120 });
      const total = matrix.reduce((sum, slot) => sum + slot.targetCount, 0);
      expect(total).toBe(480);

      for (const skill of ['verbal', 'quantitative', 'logical', 'spatial']) {
        const skillSlots = matrix.filter((s) => s.skill === skill);
        expect(skillSlots.reduce((sum, s) => sum + s.targetCount, 0)).toBe(120);
        expect(skillSlots.filter((s) => s.level === 3).reduce((sum, s) => sum + s.targetCount, 0)).toBe(48);
      }
    });

    test('auditBank enforces counts, skill range, concept coverage, uniqueness, and asset files', () => {
      const bank = [];
      const matrix = buildTargetQuotaMatrix({ perSkill: 120 });
      const assetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-assets-'));
      try {
        const pngFile = path.join(assetDir, 'ok.png');
        fs.writeFileSync(pngFile, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

        let seq = 0;
        for (const slot of matrix) {
          for (let i = 0; i < slot.targetCount; i++) {
            seq++;
            const elo = Math.round((slot.eloMin + slot.eloMax) / 2);
            if (slot.skill === 'spatial') {
              const s = makeValidSpatial(0, slot.level, 1);
              s.conceptId = slot.conceptId;
              s.difficulty = elo;
              s.visualHash = `vh_${seq}`;
              s.imagePath = '/assets/spatial/ok.png';
              s.imageOptions = [
                '/assets/spatial/ok.png',
                '/assets/spatial/ok.png',
                '/assets/spatial/ok.png',
                '/assets/spatial/ok.png',
              ];
              s.text = `Spatial unique question ${seq} for ${slot.conceptId} rotation check.`;
              bank.push(s);
            } else {
              bank.push(
                makeValidMcq({
                  skill: slot.skill,
                  conceptId: slot.conceptId,
                  difficulty: elo,
                  parTimeSeconds: slot.skill === 'verbal' ? 25 : 40,
                  text: `Unique ${slot.skill} question #${seq} covering ${slot.conceptId} at ELO ${elo}?`,
                })
              );
            }
          }
        }

        const okAudit = auditBank(bank, { publicDir: assetDir });
        expect(okAudit.passed).toBe(true);
        expect(okAudit.failures).toEqual([]);
        expect(okAudit.stats.total).toBe(480);

        // Missing spatial PNG triggers failure
        const badSpatial = [...bank];
        badSpatial[badSpatial.findIndex((q) => q.skill === 'spatial')] = {
          ...makeValidSpatial(0, 3, 1),
          conceptId: '2d-rotations-mirrors',
          difficulty: 1100,
          visualHash: 'missing_img_hash',
          imagePath: '/assets/spatial/does-not-exist.png',
          imageOptions: [
            '/assets/spatial/ok.png',
            '/assets/spatial/ok.png',
            '/assets/spatial/ok.png',
            '/assets/spatial/ok.png',
          ],
        };
        const badImgAudit = auditBank(badSpatial, { publicDir: assetDir });
        expect(badImgAudit.passed).toBe(false);
        expect(badImgAudit.failures.some((f) => f.includes('spatial asset'))).toBe(true);
      } finally {
        fs.rmSync(assetDir, { recursive: true, force: true });
      }
    });

    test('buildQuestionBank checkpoints incrementally, resumes missing deficits only, and caps bank size', async () => {
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-resume-'));
      const imgDir = path.join(workDir, 'imgs');
      try {
        // Pre-seed checkpoint for verbal / vocabulary-synonyms so builder skips that concept
        const preSeededConcept = 'vocabulary-synonyms';
        const preSeededSlots = buildTargetQuotaMatrix({ perSkill: 120 }).filter(
          (s) => s.skill === 'verbal' && s.conceptId === preSeededConcept
        );
        const existingDocs = [];
        let idNum = 0;
        for (const s of preSeededSlots) {
          for (let i = 0; i < s.targetCount; i++) {
            idNum++;
            existingDocs.push(
              makeValidMcq({
                skill: 'verbal',
                conceptId: preSeededConcept,
                parTimeSeconds: 25,
                difficulty: Math.round((s.eloMin + s.eloMax) / 2),
                text: `Pre-seeded verbal synonym item #${idNum} for resume test.`,
              })
            );
          }
        }
        fs.writeFileSync(
          path.join(workDir, checkpointFilename('verbal', preSeededConcept)),
          JSON.stringify(existingDocs, null, 2)
        );

        const deficits = computeDeficits(existingDocs, buildTargetQuotaMatrix({ perSkill: 120 }));
        expect(deficits.some((d) => d.conceptId === preSeededConcept)).toBe(false);
        expect(deficits.length).toBeGreaterThan(0);

        let llmCalls = 0;
        let genSeq = 0;
        const summary = await buildQuestionBank({
          outputDir: workDir,
          imagesDir: imgDir,
          perSkill: 20, // Small quota for fast unit test (80 total)
          maxAttempts: 2,
          retryDelayMs: 0,
          generateTextBatch: async ({ skill, conceptId, level, eloMin, eloMax, count }) => {
            llmCalls++;
            const out = [];
            for (let i = 0; i < count; i++) {
              genSeq++;
              out.push(
                makeValidMcq({
                  skill,
                  conceptId,
                  parTimeSeconds: skill === 'verbal' ? 25 : 40,
                  difficulty: Math.min(eloMax, eloMin + i * 5),
                  text: `Mock generated ${skill} ${conceptId} L${level} question #${genSeq}?`,
                })
              );
            }
            return out;
          },
          verifyQuantBatch: async (qs) => qs, // Pass through cleanly
          generateSpatialBatch: async ({ slots }) => {
            const questions = [];
            let sIdx = 0;
            for (const slot of slots) {
              for (let i = 0; i < slot.count; i++) {
                sIdx++;
                questions.push({
                  text: `Mock spatial ${slot.conceptId} L${slot.level} #${sIdx}?`,
                  type: 'spatial',
                  skill: 'spatial',
                  conceptId: slot.conceptId,
                  difficulty: Math.min(1400, 820 + slot.level * 100 + i),
                  explanation: 'Matches transformed orientation.',
                  imagePath: `/assets/spatial/mock_${sIdx}.png`,
                  imageOptions: [
                    `/assets/spatial/mock_${sIdx}_a.png`,
                    `/assets/spatial/mock_${sIdx}_b.png`,
                    `/assets/spatial/mock_${sIdx}_c.png`,
                    `/assets/spatial/mock_${sIdx}_d.png`,
                  ],
                  correctImageIndex: sIdx % 4,
                  visualHash: `hash_${slot.conceptId}_${sIdx}`,
                  strategyTip: 'Track an asymmetric marker across steps.',
                  hintLevels: {
                    level1: 'Locate an asymmetric landmark.',
                    level2: 'Apply the transformation step.',
                    level3: 'Check handedness and orientation.',
                  },
                  wrongAnswerExplanations: {
                    0: 'Wrong transform.',
                    1: 'Wrong transform.',
                    2: 'Wrong transform.',
                    3: 'Wrong transform.',
                  },
                  parTimeSeconds: 35,
                  active: true,
                });
                delete questions[questions.length - 1].wrongAnswerExplanations[String(sIdx % 4)];
              }
            }
            return { questions };
          },
        });

        expect(llmCalls).toBeGreaterThan(0);
        expect(summary.totalValid).toBeGreaterThanOrEqual(80);
        expect(fs.existsSync(path.join(workDir, checkpointFilename('quantitative', 'algebra-ratios')))).toBe(true);
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    });

    test('logical puzzle generator yields uniquely-solvable valid questions across Levels 1..5', () => {
      for (const conceptId of ['seating-arrangements', 'blood-relations-order']) {
        for (let level = 1; level <= 5; level++) {
          const qs = generateLogicalBatch(conceptId, level, 2);
          expect(qs).toHaveLength(2);
          for (const q of qs) {
            const res = validateQuestion(q);
            expect(res.reasons).toEqual([]);
            expect(res.valid).toBe(true);
            expect(q.conceptId).toBe(conceptId);
            expect(q.uniqueSolutions).toBeUndefined();
          }
        }
      }
    });
  });
});
