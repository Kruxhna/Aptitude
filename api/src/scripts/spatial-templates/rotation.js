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
const CHIRAL_FLIPS = ['flipH', 'flipV', 'diagSlash', 'diagBackslash'];

function generate(count = 1, difficulty = 3, rng = Math.random) {
  const diff = clampDifficulty(difficulty);
  const elo = difficultyToElo(diff);
  const questions = [];

  for (let i = 0; i < count; i++) {
    const palette = pickRandom(PALETTES, rng);
    const angle = pickRandom([90, 180, 270], rng);
    const direction = rng() < 0.5 ? 'clockwise' : 'counterclockwise';
    const cwDegrees = direction === 'clockwise' ? angle : (360 - angle) % 360;
    const rotStepOp = cwDegrees === 90 ? 'rot90' : cwDegrees === 180 ? 'rot180' : 'rot270';
    const startOp = pickRandom(ROT_STEPS, rng);

    let shapeMode;
    if (diff <= 2) {
      shapeMode = rng() < 0.5 ? 'lShape' : 'notchedArrow';
    } else if (diff === 3) {
      shapeMode = rng() < 0.65 ? 'grid3' : 'lShape';
    } else {
      shapeMode = rng() < 0.65 ? 'grid4' : 'foldedPolygon';
    }

    let renderOpSvg;
    let mainInner;
    let shapeLabel;

    if (shapeMode === 'grid3' || shapeMode === 'grid4') {
      const gridSize = shapeMode === 'grid3' ? 3 : 4;
      const dotCount = gridSize === 3 ? 4 : 5;
      const baseCells = createAsymmetricGrid(gridSize, dotCount, palette, rng);
      const startCells = transformGridCells(gridSize, baseCells, startOp);

      mainInner = `<g transform="translate(70, 70) scale(1.25)">${renderGridInner(gridSize, startCells)}</g>`;
      renderOpSvg = (op) => {
        const transformed = transformGridCells(gridSize, startCells, op);
        return wrapOptionSvg(
          `<g transform="translate(50, 50)">${renderGridInner(gridSize, transformed)}</g>`
        );
      };
      shapeLabel = `${gridSize}x${gridSize} asymmetric dot grid`;
    } else {
      const variant = Math.floor(rng() * 2);
      const inner = renderAsymmetricVectorInner(shapeMode, palette, variant);
      mainInner = `<g transform="${svgTransformAttr(startOp, 70, 70, 1.2)}">${inner}</g>`;
      renderOpSvg = (op) => {
        const combined = composeOp(op, startOp);
        return wrapOptionSvg(`<g transform="${svgTransformAttr(combined, 50, 50)}">${inner}</g>`);
      };
      shapeLabel =
        shapeMode === 'lShape'
          ? 'asymmetric L-shape'
          : shapeMode === 'notchedArrow'
            ? 'notched directional arrow'
            : 'folded-cut asymmetric polygon';
    }

    const svgMain = wrapMainSvg(140, 140, mainInner);
    const svgCorrect = renderOpSvg(rotStepOp);

    // Other rotation steps (wrong angles) and mirror/chiral distractors (for diff >= 3)
    const wrongRotOps = ROT_STEPS.filter((op) => op !== rotStepOp);
    const candidateOps =
      diff >= 4
        ? [CHIRAL_FLIPS[0], wrongRotOps[1], CHIRAL_FLIPS[1], ...wrongRotOps, ...CHIRAL_FLIPS]
        : diff === 3
          ? [wrongRotOps[1], CHIRAL_FLIPS[0], wrongRotOps[2], ...wrongRotOps, ...CHIRAL_FLIPS]
          : [...wrongRotOps, ...CHIRAL_FLIPS];

    const { options, correctIndex } = finalizeOptions(
      svgCorrect,
      candidateOps.map(renderOpSvg),
      (idx) => renderOpSvg(ALL_DIHEDRAL_OPS[idx % ALL_DIHEDRAL_OPS.length]),
      rng
    );

    questions.push({
      text: `Which figure shows the ${shapeLabel} rotated ${angle}° ${direction}?`,
      svgMain,
      svgOptions: options,
      correctIndex,
      difficulty: elo,
      explanation: `Rotating the ${shapeLabel} by ${angle}° ${direction} shifts every landmark feature ${cwDegrees}° clockwise while preserving handedness without mirroring.`,
    });
  }

  return questions;
}

module.exports = { generate };
