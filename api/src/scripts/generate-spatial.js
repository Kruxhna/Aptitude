const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { buildTargetQuotaMatrix, randomEloForLevel } = require('./bankConfig');

const templates = [
  require('./spatial-templates/rotation'),
  require('./spatial-templates/reflection'),
  require('./spatial-templates/pattern'),
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const SPATIAL_SCAFFOLDING = {
  rotation: {
    conceptId: '2d-rotations-mirrors',
    strategyTip: 'Track one asymmetric notch or dot through quarter-turns and confirm handedness did not flip.',
    hintLevels: {
      level1: 'Pick a single landmark corner or dot on the original shape.',
      level2: 'Rotate that landmark around the center by 90 degrees per quarter-turn in the prompt direction.',
      level3: 'Eliminate options that reverse clockwise order of features, since rotation never mirrors a shape.',
    },
    wrongReason: (letter) =>
      `Option ${letter} applies an incorrect rotation angle or flips the shape into a mirror image.`,
  },
  reflection: {
    conceptId: '2d-rotations-mirrors',
    strategyTip: 'Measure landmark distances perpendicular to the dashed mirror line; reflections reverse handedness.',
    hintLevels: {
      level1: 'Identify the orientation of the red dashed mirror line.',
      level2: 'Points closest to the mirror axis stay closest on the opposite side of the line.',
      level3: 'Verify that asymmetric features flip laterally or vertically across the mirror axis.',
    },
    wrongReason: (letter) =>
      `Option ${letter} rotates the figure instead of reflecting it across the indicated mirror axis.`,
  },
  pattern: {
    conceptId: 'paper-folding-cuts',
    strategyTip: 'Compare consecutive tiles to isolate movement or color parity rules, then project one step ahead.',
    hintLevels: {
      level1: 'Compare frame 1 to frame 2, then frame 2 to frame 3 to identify the step rule.',
      level2: 'Track each moving marker or orientation change separately across all three given frames.',
      level3: 'Apply the frame-to-frame rule once beyond frame 3 and rule out options missing any tracked change.',
    },
    wrongReason: (letter) =>
      `Option ${letter} breaks the progressive transformation rule established across frames 1 to 3.`,
  },
  projection: {
    conceptId: '3d-cube-block-projections',
    strategyTip: 'Track corner coordinates, layer parity, and orthogonal rotations independently across frames.',
    hintLevels: {
      level1: 'Compare consecutive views from frame 1 to frame 3 to isolate each coordinate transform.',
      level2: 'Separate outer boundary shifts from inner layer or orientation flips before combining them.',
      level3: 'Verify all positional and parity constraints simultaneously on the fourth projected view.',
    },
    wrongReason: (letter) =>
      `Option ${letter} violates one of the spatial projection or parity constraints established across frames 1 to 3.`,
  },
};

function resolveScaffoldingMode(tplIndex, conceptIdOverride) {
  if (tplIndex === 0) return 'rotation';
  if (tplIndex === 1) return 'reflection';
  if (conceptIdOverride === '3d-cube-block-projections') return 'projection';
  return 'pattern';
}

function buildSpatialScaffolding(tplIndex, diff, correctIndex, conceptIdOverride = null) {
  const mode = resolveScaffoldingMode(tplIndex, conceptIdOverride);
  const meta = SPATIAL_SCAFFOLDING[mode];
  const conceptId =
    conceptIdOverride || (tplIndex === 2 && diff >= 4 ? '3d-cube-block-projections' : meta.conceptId);

  const wrongAnswerExplanations = {};
  OPTION_LETTERS.forEach((letter, idx) => {
    if (idx !== correctIndex) {
      wrongAnswerExplanations[letter] = meta.wrongReason(letter);
    }
  });

  return {
    conceptId,
    strategyTip: meta.strategyTip,
    hintLevels: { ...meta.hintLevels },
    wrongAnswerExplanations,
    parTimeSeconds: 35,
  };
}

function computeVisualHash(svgMain, svgOptions) {
  return crypto
    .createHash('md5')
    .update([svgMain, ...(svgOptions || [])].join('||'))
    .digest('hex');
}

function expandSpatialPlan(count, explicitSlots) {
  if (Array.isArray(explicitSlots) && explicitSlots.length > 0) {
    const expanded = [];
    for (const slot of explicitSlots) {
      for (let i = 0; i < (slot.count ?? slot.targetCount ?? 0); i++) {
        expanded.push({ conceptId: slot.conceptId, level: slot.level });
      }
    }
    return expanded;
  }

  const spatialMatrix = buildTargetQuotaMatrix({ perSkill: count }).filter(
    (slot) => slot.skill === 'spatial'
  );
  const expanded = [];
  for (const slot of spatialMatrix) {
    for (let i = 0; i < slot.targetCount; i++) {
      expanded.push({ conceptId: slot.conceptId, level: slot.level });
    }
  }
  return expanded;
}

async function generateSpatial(cliArgs) {
  const args =
    cliArgs ||
    require('util').parseArgs({
      options: {
        count: { type: 'string', default: '120' },
        output: { type: 'string', default: 'generated' },
        'images-dir': { type: 'string', default: 'public/spatial' },
      },
    }).values;

  const count = parseInt(args.count, 10) || 120;
  const outputDir = path.resolve(__dirname, '../../..', args.output);
  const imagesDir = path.resolve(__dirname, '../../..', args['images-dir']);

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
  }

  const plan = expandSpatialPlan(count, args.slots);
  console.log(`Generating ${plan.length} spatial questions across PATH_TOPOLOGY concepts...`);

  const finalQuestions = [];
  const seenVisualHashes = new Set(args.existingVisualHashes || []);
  const batchTs = Date.now();
  let mirrorCounter = 0;

  for (let i = 0; i < plan.length; i++) {
    const { conceptId, level } = plan[i];
    if (conceptId === 'paper-folding-cuts' || conceptId === '3d-cube-block-projections') {
      throw new Error(
        `Dedicated spatial template for "${conceptId}" is not implemented yet; refusing to route it to the pattern sequence template.`
      );
    }
    let tplIndex = 2;
    if (conceptId === '2d-rotations-mirrors') {
      tplIndex = mirrorCounter % 2; // alternate rotation & reflection
      mirrorCounter++;
    }

    const template = templates[tplIndex];
    let generated = null;
    let visualHash = '';

    for (let attempt = 0; attempt < 30; attempt++) {
      const candidate = template.generate(1, level)[0];
      const candidateHash = computeVisualHash(candidate.svgMain, candidate.svgOptions);
      if (!seenVisualHashes.has(candidateHash) || attempt === 29) {
        generated = candidate;
        visualHash = candidateHash;
        break;
      }
    }
    seenVisualHashes.add(visualHash);

    const fileStamp = `${batchTs}_${i}`;
    const mainImagePath = `spatial_q${i}_${fileStamp}.png`;
    await sharp(Buffer.from(generated.svgMain)).png().toFile(path.join(imagesDir, mainImagePath));

    const optionPaths = [];
    for (let j = 0; j < generated.svgOptions.length; j++) {
      const optPath = `spatial_q${i}_opt${j}_${fileStamp}.png`;
      await sharp(Buffer.from(generated.svgOptions[j])).png().toFile(path.join(imagesDir, optPath));
      optionPaths.push(`/assets/spatial/${optPath}`);
    }

    const scaffolding = buildSpatialScaffolding(tplIndex, level, generated.correctIndex, conceptId);

    finalQuestions.push({
      text: generated.text,
      type: 'spatial',
      skill: 'spatial',
      difficulty: randomEloForLevel(level),
      explanation: generated.explanation,
      active: true,
      imagePath: `/assets/spatial/${mainImagePath}`,
      imageOptions: optionPaths,
      correctImageIndex: generated.correctIndex,
      visualHash,
      ...scaffolding,
    });
  }

  const jsonPath = path.join(outputDir, `spatial_bellcurve_${batchTs}.json`);
  if (!args.skipJsonWrite) {
    fs.writeFileSync(jsonPath, JSON.stringify(finalQuestions, null, 2));
    console.log(`JSON written to ${jsonPath}`);
  }
  console.log(`Successfully generated ${finalQuestions.length} spatial questions and saved images to ${imagesDir}`);
  return { count: finalQuestions.length, jsonPath, questions: finalQuestions };
}

if (require.main === module) {
  generateSpatial().catch((err) => {
    console.error('Error generating spatial questions:', err);
    process.exit(1);
  });
}

module.exports = {
  generateSpatial,
  computeVisualHash,
  buildSpatialScaffolding,
};
