const {
  PALETTES,
  clampDifficulty,
  difficultyToElo,
  pickRandom,
  svgTransformAttr,
  renderGridInner,
  renderAsymmetricVectorInner,
  wrapOptionSvg,
  wrapMainSvg,
  finalizeOptions,
} = require('./utils');

const ROT_STEPS = ['rot0', 'rot90', 'rot180', 'rot270'];
const RING_3X3 = [
  [0, 0], [0, 1], [0, 2], [1, 2],
  [2, 2], [2, 1], [2, 0], [1, 0],
];
const CORNERS_3X3 = [[0, 0], [0, 2], [2, 2], [2, 0]];
const EDGES_3X3 = [[0, 1], [1, 2], [2, 1], [1, 0]];
const OUTER_CORNERS_4X4 = [[0, 0], [0, 3], [3, 3], [3, 0]];
const INNER_RING_4X4 = [[1, 1], [1, 2], [2, 2], [2, 1]];

function wrapSequenceMain(stepInners) {
  const tileStarts = [12, 100, 188, 276];
  const frames = tileStarts.map((x, idx) => {
    const borderColor = idx === 3 ? '#94A3B8' : '#CBD5E1';
    const dashAttr = idx === 3 ? ' stroke-dasharray="4,4"' : '';
    const inner =
      idx < 3
        ? `<g transform="translate(${x + 40}, 50) scale(0.86)">${stepInners[idx]}</g>`
        : `<text x="${x + 40}" y="60" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="30" fill="#475569">?</text>`;
    return `<rect x="${x}" y="10" width="80" height="80" rx="10" fill="#F8FAFC" stroke="${borderColor}" stroke-width="1.5"${dashAttr} />${inner}`;
  });
  return wrapMainSvg(368, 100, frames.join(''));
}

function generate(count = 1, difficulty = 3, rng = Math.random) {
  const diff = clampDifficulty(difficulty);
  const elo = difficultyToElo(diff);
  const questions = [];

  for (let i = 0; i < count; i++) {
    const palette = pickRandom(PALETTES, rng);

    let stepInners = [];
    let svgCorrect = '';
    let candidateWrong = [];
    let fallbackFactory;
    let promptText = '';
    let explanationText = '';

    if (diff <= 2) {
      const useGrid = rng() < 0.45;
      if (!useGrid) {
        const shapeMode = rng() < 0.5 ? 'notchedArrow' : 'lShape';
        const inner = renderAsymmetricVectorInner(shapeMode, palette, i);
        const startIdx = Math.floor(rng() * 4);
        const dirStep = rng() < 0.5 ? 1 : 3;
        const dirLabel = dirStep === 1 ? 'clockwise' : 'counterclockwise';

        const makeStep = (step) => {
          const op = ROT_STEPS[(startIdx + step * dirStep) % 4];
          return `<g transform="${svgTransformAttr(op, 0, 0)}">${inner}</g>`;
        };
        const makeOption = (op) =>
          wrapOptionSvg(`<g transform="${svgTransformAttr(op, 50, 50)}">${inner}</g>`);

        stepInners = [makeStep(0), makeStep(1), makeStep(2)];
        svgCorrect = makeOption(ROT_STEPS[(startIdx + 3 * dirStep) % 4]);

        candidateWrong = [
          makeOption(ROT_STEPS[(startIdx + 2 * dirStep) % 4]),
          makeOption(ROT_STEPS[(startIdx + 4 * dirStep) % 4]),
          makeOption(ROT_STEPS[(startIdx + 1 * dirStep) % 4]),
          makeOption('flipH'),
          makeOption('flipV'),
        ];
        fallbackFactory = (guard) => makeOption(ROT_STEPS[guard % 4]);

        promptText = 'Which figure completes the progressive rotation sequence?';
        explanationText = `Each step rotates the asymmetric shape 90° ${dirLabel}, so the fourth tile advances one more quarter-turn ${dirLabel} beyond tile 3.`;
      } else {
        const startPos = Math.floor(rng() * 8);
        const dir = rng() < 0.5 ? 1 : -1;
        const stepSize = diff === 2 ? 2 : 1;
        const makeRingCells = (ringIndex) => {
          const [r, c] = RING_3X3[((ringIndex % 8) + 8) % 8];
          return [
            { r, c, kind: 'solid', color: palette.primary },
            { r: 1, c: 1, kind: 'square', color: palette.accent },
          ];
        };
        const stepRingIdx = (s) => startPos + s * dir * stepSize;
        const wrapGridOpt = (cells) =>
          wrapOptionSvg(`<g transform="translate(50, 50)">${renderGridInner(3, cells)}</g>`);

        stepInners = [0, 1, 2].map((s) => renderGridInner(3, makeRingCells(stepRingIdx(s)), 68));
        svgCorrect = wrapGridOpt(makeRingCells(stepRingIdx(3)));

        candidateWrong = [2, 4, 1, 0]
          .map((s) => wrapGridOpt(makeRingCells(stepRingIdx(s))))
          .concat(wrapGridOpt(makeRingCells(stepRingIdx(3) + 1)));
        fallbackFactory = (guard) => wrapGridOpt(makeRingCells(stepRingIdx(3) + guard));

        promptText = 'Which grid completes the step-by-step marker sequence?';
        explanationText = `The primary marker steps ${stepSize} cell(s) ${dir > 0 ? 'clockwise' : 'counterclockwise'} along the 3x3 border each frame while the center anchor stays fixed.`;
      }
    } else if (diff === 3) {
      const startCorner = Math.floor(rng() * 4);
      const startEdge = Math.floor(rng() * 4);
      const cornerDir = rng() < 0.5 ? 1 : -1;
      const edgeDir = -cornerDir;

      const makeCells = (step, cStepOffset = 0, eStepOffset = 0) => {
        const ci = ((startCorner + step * cornerDir + cStepOffset) % 4 + 4) % 4;
        const ei = ((startEdge + step * edgeDir + eStepOffset) % 4 + 4) % 4;
        const [cr, cc] = CORNERS_3X3[ci];
        const [er, ec] = EDGES_3X3[ei];
        return [
          { r: cr, c: cc, kind: 'solid', color: palette.primary },
          { r: er, c: ec, kind: 'square', color: palette.accent },
        ];
      };
      const wrapGridOpt = (cells) =>
        wrapOptionSvg(`<g transform="translate(50, 50)">${renderGridInner(3, cells)}</g>`);

      stepInners = [0, 1, 2].map((s) => renderGridInner(3, makeCells(s), 68));
      svgCorrect = wrapGridOpt(makeCells(3));

      candidateWrong = [
        makeCells(3, 1, 0),
        makeCells(3, 0, 1),
        makeCells(3, -1, 1),
        makeCells(2, 0, 0),
        makeCells(3, 2, 2),
      ].map(wrapGridOpt);
      fallbackFactory = (guard) => wrapGridOpt(makeCells(3, guard, guard + 1));

      promptText = 'Which grid follows both independent movement rules to complete the sequence?';
      explanationText =
        'The circle steps clockwise or counterclockwise through the four corners while the square moves in the opposite direction through the four edge midpoints.';
    } else {
      const usePolygonParity = rng() < 0.45;
      if (usePolygonParity) {
        const startIdx = Math.floor(rng() * 4);
        const dirStep = rng() < 0.5 ? 1 : 3;

        const buildInner = (step, flipOp = null, invertAccent = false) => {
          const isAccentOdd = invertAccent ? step % 2 === 0 : step % 2 === 1;
          const tilePalette = {
            ...palette,
            accent: isAccentOdd ? palette.secondary : palette.accent,
          };
          const inner = renderAsymmetricVectorInner('foldedPolygon', tilePalette, 0);
          const op = flipOp || ROT_STEPS[(startIdx + step * dirStep) % 4];
          return { inner, op };
        };

        stepInners = [0, 1, 2].map((s) => {
          const { inner, op } = buildInner(s);
          return `<g transform="${svgTransformAttr(op, 0, 0)}">${inner}</g>`;
        });

        const renderOpt = (step, flipOp = null, invertAccent = false) => {
          const { inner, op } = buildInner(step, flipOp, invertAccent);
          return wrapOptionSvg(`<g transform="${svgTransformAttr(op, 50, 50)}">${inner}</g>`);
        };

        svgCorrect = renderOpt(3);
        candidateWrong = [
          renderOpt(3, null, true),
          renderOpt(2, null, false),
          renderOpt(3, 'flipH', false),
          renderOpt(3, 'flipV', false),
          renderOpt(1, null, true),
        ];
        fallbackFactory = (guard) => renderOpt(guard, null, guard % 2 === 0);

        promptText = 'Which tile completes both the rotation and color-parity rules?';
        explanationText =
          'The folded polygon rotates 90 degrees per step while its corner square alternates between accent colors on odd and even steps.';
      } else {
        const sOuter = Math.floor(rng() * 4);
        const sInner = Math.floor(rng() * 4);
        const oDir = rng() < 0.5 ? 1 : -1;
        const iDir = -oDir;
        const anchor = pickRandom([[0, 1], [1, 3], [3, 2], [2, 0]], rng);

        const makeCells = (step, oOff = 0, iOff = 0, forceAnchor = null) => {
          const oi = ((sOuter + step * oDir + oOff) % 4 + 4) % 4;
          const ii = ((sInner + step * iDir + iOff) % 4 + 4) % 4;
          const [orow, ocol] = OUTER_CORNERS_4X4[oi];
          const [irow, icol] = INNER_RING_4X4[ii];
          const list = [
            { r: orow, c: ocol, kind: 'solid', color: palette.primary },
            { r: irow, c: icol, kind: 'square', color: palette.accent },
          ];
          const showRing = forceAnchor !== null ? forceAnchor : step % 2 === 0;
          if (showRing) {
            list.push({ r: anchor[0], c: anchor[1], kind: 'ring', color: palette.secondary });
          }
          return list;
        };
        const wrapGridOpt = (cells) =>
          wrapOptionSvg(`<g transform="translate(50, 50)">${renderGridInner(4, cells)}</g>`);

        stepInners = [0, 1, 2].map((s) => renderGridInner(4, makeCells(s), 68));
        svgCorrect = wrapGridOpt(makeCells(3));

        candidateWrong = [
          makeCells(3, 1, 0),
          makeCells(3, 0, 1),
          makeCells(3, 0, 0, true), // wrong parity on step 4
          makeCells(2, 0, 0),
          makeCells(3, -1, 1),
        ].map(wrapGridOpt);
        fallbackFactory = (guard) => wrapGridOpt(makeCells(3, guard, guard + 1, guard % 2 === 0));

        promptText = 'Which 4x4 grid satisfies the corner, inner-ring, and alternating parity rules?';
        explanationText =
          'The outer corner dot and inner square rotate in opposite directions while the boundary ring appears only on steps 1 and 3 (odd steps).';
      }
    }

    const svgMain = wrapSequenceMain(stepInners);
    const { options, correctIndex } = finalizeOptions(
      svgCorrect,
      candidateWrong,
      fallbackFactory,
      rng
    );

    questions.push({
      text: promptText,
      svgMain,
      svgOptions: options,
      correctIndex,
      difficulty: elo,
      explanation: explanationText,
    });
  }

  return questions;
}

module.exports = { generate };
