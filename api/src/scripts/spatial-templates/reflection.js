const {
  PALETTES,
  ALL_DIHEDRAL_OPS,
  clampDifficulty,
  difficultyToElo,
  pickRandom,
  composeOp,
  svgTransformAttr,
  transformGridCells,
  createAsymmetricGrid,
  renderGridInner,
  renderAsymmetricVectorInner,
  wrapOptionSvg,
  wrapMainSvg,
  finalizeOptions,
} = require('./utils');

const ROT_STEPS = ['rot0', 'rot90', 'rot180', 'rot270'];

const AXES_BY_DIFFICULTY = {
  low: [
    { key: 'vertical', op: 'flipH', label: 'vertical dashed mirror line' },
    { key: 'horizontal', op: 'flipV', label: 'horizontal dashed mirror line' },
  ],
  high: [
    { key: 'diagSlash', op: 'diagSlash', label: 'diagonal (bottom-left to top-right) dashed mirror line' },
    { key: 'diagBackslash', op: 'diagBackslash', label: 'diagonal (top-left to bottom-right) dashed mirror line' },
  ],
};

function buildMirrorPrompt(axisKey, renderShapeAt) {
  if (axisKey === 'vertical') {
    return wrapMainSvg(
      200,
      120,
      [
        renderShapeAt(52, 60, 0.85),
        '<line x1="100" y1="12" x2="100" y2="108" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="6,4" />',
        '<rect x="116" y="24" width="70" height="72" rx="8" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="4,4" />',
        '<text x="151" y="70" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="28" fill="#475569">?</text>',
      ].join('')
    );
  }

  if (axisKey === 'horizontal') {
    return wrapMainSvg(
      140,
      190,
      [
        renderShapeAt(70, 50, 0.82),
        '<line x1="14" y1="95" x2="126" y2="95" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="6,4" />',
        '<rect x="34" y="108" width="72" height="68" rx="8" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="4,4" />',
        '<text x="70" y="152" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="28" fill="#475569">?</text>',
      ].join('')
    );
  }

  if (axisKey === 'diagSlash') {
    return wrapMainSvg(
      160,
      160,
      [
        renderShapeAt(48, 48, 0.78),
        '<line x1="14" y1="146" x2="146" y2="14" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="6,4" />',
        '<rect x="82" y="82" width="58" height="58" rx="8" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="4,4" />',
        '<text x="111" y="121" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="26" fill="#475569">?</text>',
      ].join('')
    );
  }

  return wrapMainSvg(
    160,
    160,
    [
      renderShapeAt(112, 48, 0.78),
      '<line x1="14" y1="14" x2="146" y2="146" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="6,4" />',
      '<rect x="20" y="82" width="58" height="58" rx="8" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="4,4" />',
      '<text x="49" y="121" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="26" fill="#475569">?</text>',
    ].join('')
  );
}

function generate(count = 1, difficulty = 3, rng = Math.random) {
  const diff = clampDifficulty(difficulty);
  const elo = difficultyToElo(diff);
  const questions = [];

  for (let i = 0; i < count; i++) {
    const palette = pickRandom(PALETTES, rng);
    const axis =
      diff >= 4
        ? pickRandom(AXES_BY_DIFFICULTY.high, rng)
        : pickRandom(AXES_BY_DIFFICULTY.low, rng);
    const startOp = pickRandom(ROT_STEPS, rng);

    let shapeMode;
    if (diff <= 2) {
      shapeMode = rng() < 0.5 ? 'lShape' : 'notchedArrow';
    } else if (diff === 3) {
      shapeMode = 'grid3';
    } else {
      shapeMode = rng() < 0.55 ? 'foldedPolygon' : 'grid4';
    }

    let renderShapeAt;
    let renderOptionOp;
    let shapeDesc;
    const extraDistractors = [];

    if (shapeMode === 'grid3' || shapeMode === 'grid4') {
      const gridSize = shapeMode === 'grid3' ? 3 : 4;
      const dotCount = gridSize === 3 ? 4 : 5;
      const baseCells = createAsymmetricGrid(gridSize, dotCount, palette, rng);
      const startCells = transformGridCells(gridSize, baseCells, startOp);

      renderShapeAt = (cx, cy, scale) =>
        `<g transform="translate(${cx}, ${cy}) scale(${scale})">${renderGridInner(gridSize, startCells)}</g>`;
      renderOptionOp = (op) => {
        const transformed = transformGridCells(gridSize, startCells, op);
        return wrapOptionSvg(
          `<g transform="translate(50, 50)">${renderGridInner(gridSize, transformed)}</g>`
        );
      };
      shapeDesc = `${gridSize}x${gridSize} grid pattern`;

      // Perturbation distractor: shift a dot in the true reflection to mimic near-miss answers
      const reflectedCells = transformGridCells(gridSize, startCells, axis.op);
      const perturbed = reflectedCells.map((c, idx) =>
        idx === 0 ? { ...c, r: (c.r + 1) % gridSize } : c
      );
      extraDistractors.push(
        wrapOptionSvg(`<g transform="translate(50, 50)">${renderGridInner(gridSize, perturbed)}</g>`)
      );
    } else {
      const variant = Math.floor(rng() * 2);
      const inner = renderAsymmetricVectorInner(shapeMode, palette, variant);

      renderShapeAt = (cx, cy, scale) =>
        `<g transform="${svgTransformAttr(startOp, cx, cy, scale)}">${inner}</g>`;
      renderOptionOp = (op) => {
        const combined = composeOp(op, startOp);
        return wrapOptionSvg(`<g transform="${svgTransformAttr(combined, 50, 50)}">${inner}</g>`);
      };
      shapeDesc =
        shapeMode === 'lShape'
          ? 'asymmetric L-shape'
          : shapeMode === 'notchedArrow'
            ? 'notched arrow'
            : 'folded-cut polygon';
    }

    const svgMain = buildMirrorPrompt(axis.key, renderShapeAt);
    const svgCorrect = renderOptionOp(axis.op);

    // Opposite mirror axis + pure rotations + original orientation as plausible distractors
    const wrongOps = ALL_DIHEDRAL_OPS.filter((op) => op !== axis.op);
    const prioritizedOps = [
      axis.op === 'flipH' ? 'flipV' : axis.op === 'flipV' ? 'flipH' : axis.op === 'diagSlash' ? 'diagBackslash' : 'diagSlash',
      'rot180',
      'rot90',
      'rot0',
      ...wrongOps,
    ];

    const candidateWrong = [...prioritizedOps.map(renderOptionOp), ...extraDistractors];
    const { options, correctIndex } = finalizeOptions(
      svgCorrect,
      candidateWrong,
      (idx) => renderOptionOp(ALL_DIHEDRAL_OPS[idx % ALL_DIHEDRAL_OPS.length]),
      rng
    );

    questions.push({
      text: `Which figure is the mirror reflection of the ${shapeDesc} across the ${axis.label}?`,
      svgMain,
      svgOptions: options,
      correctIndex,
      difficulty: elo,
      explanation: `Reflecting the ${shapeDesc} across the ${axis.label} reverses coordinates perpendicular to the mirror axis rather than rotating the shape.`,
    });
  }

  return questions;
}

module.exports = { generate };
