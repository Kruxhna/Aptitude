const ELO_BY_DIFFICULTY = {
  1: 800,
  2: 900,
  3: 1000,
  4: 1100,
  5: 1200,
};

const PALETTES = [
  { primary: '#2563EB', stroke: '#1E3A8A', accent: '#F59E0B', secondary: '#10B981' },
  { primary: '#0F766E', stroke: '#134E4A', accent: '#F97316', secondary: '#6366F1' },
  { primary: '#7C3AED', stroke: '#4C1D95', accent: '#EF4444', secondary: '#14B8A6' },
  { primary: '#DC2626', stroke: '#7F1D1D', accent: '#0EA5E9', secondary: '#EAB308' },
];

const ALL_DIHEDRAL_OPS = [
  'rot0',
  'rot90',
  'rot180',
  'rot270',
  'flipH',
  'flipV',
  'diagSlash',
  'diagBackslash',
];

function clampDifficulty(difficulty) {
  const n = Math.round(Number(difficulty));
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(1, n));
}

function difficultyToElo(difficulty) {
  return ELO_BY_DIFFICULTY[clampDifficulty(difficulty)] || 1000;
}

function pickRandom(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Deterministic/injectable Fisher-Yates shuffle that tracks the correct option index.
 */
function shuffleOptions(items, correctOriginalIndex, rng = Math.random) {
  const tagged = items.map((item, idx) => ({ item, isCorrect: idx === correctOriginalIndex }));
  for (let i = tagged.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  return {
    options: tagged.map((t) => t.item),
    correctIndex: tagged.findIndex((t) => t.isCorrect),
  };
}

const DIHEDRAL_MATRICES = {
  rot0: [1, 0, 0, 1],
  rot90: [0, -1, 1, 0],
  rot180: [-1, 0, 0, -1],
  rot270: [0, 1, -1, 0],
  flipH: [-1, 0, 0, 1],
  flipV: [1, 0, 0, -1],
  diagSlash: [0, -1, -1, 0],
  diagBackslash: [0, 1, 1, 0],
};

/**
 * Compose two dihedral operations (apply outerOp after innerOp) -> canonical op name.
 */
function composeOp(outerOp, innerOp) {
  const [a1, b1, c1, d1] = DIHEDRAL_MATRICES[outerOp] || DIHEDRAL_MATRICES.rot0;
  const [a2, b2, c2, d2] = DIHEDRAL_MATRICES[innerOp] || DIHEDRAL_MATRICES.rot0;
  const prod = [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
  ];
  for (const op of ALL_DIHEDRAL_OPS) {
    const m = DIHEDRAL_MATRICES[op];
    if (m[0] === prod[0] && m[1] === prod[1] && m[2] === prod[2] && m[3] === prod[3]) {
      return op;
    }
  }
  return 'rot0';
}

/**
 * Map a dihedral operation into an SVG transform around (cx, cy).
 * Coordinates assume SVG screen space (+x right, +y down).
 */
function svgTransformAttr(op, cx = 50, cy = 50, scale = 1) {
  const [a, b, c, d] = DIHEDRAL_MATRICES[op] || DIHEDRAL_MATRICES.rot0;
  // SVG matrix(a, b, c, d, 0, 0) computes x' = a*x + c*y, y' = b*x + d*y.
  return `translate(${cx}, ${cy}) scale(${scale}) matrix(${a} ${c} ${b} ${d} 0 0)`;
}

/**
 * Apply discrete dihedral operation to integer (r, c) grid cells on a size x size grid.
 */
function transformGridCells(size, cells, op) {
  const max = size - 1;
  return cells.map((cell) => {
    const { r, c } = cell;
    let nr = r;
    let nc = c;
    switch (op) {
      case 'rot90':
        nr = c;
        nc = max - r;
        break;
      case 'rot180':
        nr = max - r;
        nc = max - c;
        break;
      case 'rot270':
        nr = max - c;
        nc = r;
        break;
      case 'flipH':
        nr = r;
        nc = max - c;
        break;
      case 'flipV':
        nr = max - r;
        nc = c;
        break;
      case 'diagSlash':
        nr = max - c;
        nc = max - r;
        break;
      case 'diagBackslash':
        nr = c;
        nc = r;
        break;
      case 'rot0':
      default:
        break;
    }
    return { ...cell, r: nr, c: nc };
  });
}

function gridSignature(cells) {
  return cells
    .map((c) => `${c.r},${c.c},${c.kind},${c.color}`)
    .sort()
    .join(';');
}

function isGridAsymmetric(size, cells) {
  const unique = new Set(
    ALL_DIHEDRAL_OPS.map((op) => gridSignature(transformGridCells(size, cells, op)))
  );
  return unique.size === ALL_DIHEDRAL_OPS.length;
}

/**
 * Generate a strictly asymmetric multi-dot grid (all 8 dihedral orientations distinct).
 */
function createAsymmetricGrid(size, dotCount, palette, rng = Math.random) {
  const kinds = ['solid', 'ring', 'square'];
  const colors = [palette.primary, palette.accent, palette.secondary];

  for (let attempt = 0; attempt < 60; attempt++) {
    const coords = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        coords.push([r, c]);
      }
    }
    // Fisher-Yates pick first dotCount positions
    for (let i = coords.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [coords[i], coords[j]] = [coords[j], coords[i]];
    }

    const cells = coords.slice(0, dotCount).map(([r, c], idx) => ({
      r,
      c,
      kind: idx === 0 ? 'solid' : idx === 1 ? 'square' : kinds[idx % kinds.length],
      color: colors[idx % colors.length],
    }));

    if (isGridAsymmetric(size, cells)) {
      return cells;
    }
  }

  // Deterministic guaranteed-asymmetric fallback
  return [
    { r: 0, c: 0, kind: 'solid', color: palette.primary },
    { r: 0, c: 1, kind: 'square', color: palette.accent },
    { r: size - 1, c: size - 2, kind: 'ring', color: palette.secondary },
  ];
}

function renderGridInner(size, cells, boxSize = 72) {
  const cellPx = boxSize / size;
  const half = boxSize / 2;
  const parts = [
    `<rect x="${-half}" y="${-half}" width="${boxSize}" height="${boxSize}" rx="4" fill="#F8FAFC" stroke="#334155" stroke-width="2" />`,
  ];

  for (let i = 1; i < size; i++) {
    const pos = -half + i * cellPx;
    parts.push(
      `<line x1="${pos}" y1="${-half}" x2="${pos}" y2="${half}" stroke="#CBD5E1" stroke-width="1.2" />`
    );
    parts.push(
      `<line x1="${-half}" y1="${pos}" x2="${half}" y2="${pos}" stroke="#CBD5E1" stroke-width="1.2" />`
    );
  }

  for (const cell of cells) {
    const cx = -half + (cell.c + 0.5) * cellPx;
    const cy = -half + (cell.r + 0.5) * cellPx;
    const r = cellPx * 0.28;
    if (cell.kind === 'square') {
      parts.push(
        `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" rx="2" fill="${cell.color}" stroke="#0F172A" stroke-width="1.2" />`
      );
    } else if (cell.kind === 'ring') {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#FFFFFF" stroke="${cell.color}" stroke-width="3" />`
      );
    } else {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cell.color}" stroke="#0F172A" stroke-width="1.2" />`
      );
    }
  }

  return parts.join('');
}

/**
 * Asymmetric vector primitives centered around (0, 0) in ~[-34..34] bounds.
 * Each shape belongs to symmetry group C1 (zero rotational or reflectional self-symmetry).
 */
function renderAsymmetricVectorInner(kind, palette, variant = 0) {
  switch (kind) {
    case 'lShape': {
      const longArm = 28 + (variant % 2) * 3;
      const shortArm = 18;
      // Unequal L-polygon with chamfered corner and off-center accent badge on tip
      return [
        `<path d="M -20 ${-longArm} L -6 ${-longArm} L -6 10 L ${shortArm} 10 L ${shortArm} 24 L -20 24 Z" fill="${palette.primary}" stroke="${palette.stroke}" stroke-width="2" stroke-linejoin="round" />`,
        `<circle cx="${shortArm - 4}" cy="17" r="4.5" fill="${palette.accent}" stroke="#0F172A" stroke-width="1.2" />`,
        `<rect x="-16" y="${-longArm + 4}" width="6" height="6" fill="#FFFFFF" />`,
      ].join('');
    }

    case 'notchedArrow': {
      // Directional arrow with single left fin + right tail notch + tip accent
      return [
        `<path d="M 0 -30 L 22 -4 L 8 -4 L 8 10 L 2 14 L 8 18 L 8 28 L -8 28 L -8 6 L -22 6 L -8 -8 L -8 -4 L -18 -4 Z" fill="${palette.primary}" stroke="${palette.stroke}" stroke-width="2" stroke-linejoin="round" />`,
        `<circle cx="-13" cy="1" r="4" fill="${palette.accent}" stroke="#0F172A" stroke-width="1.2" />`,
      ].join('');
    }

    case 'foldedPolygon':
    default: {
      // Asymmetric stepped polygon with edge notch, circular punch hole, and corner tab
      return [
        `<path d="M -26 -24 L 12 -24 L 26 -10 L 26 24 L -6 24 L -12 14 L -26 24 L -26 -2 L -17 -7 L -26 -12 Z" fill="${palette.primary}" stroke="${palette.stroke}" stroke-width="2" stroke-linejoin="round" />`,
        `<circle cx="-6" cy="-12" r="5" fill="#FFFFFF" stroke="${palette.stroke}" stroke-width="1.5" />`,
        `<rect x="11" y="9" width="9" height="9" rx="1.5" fill="${palette.accent}" stroke="#0F172A" stroke-width="1.2" />`,
      ].join('');
    }
  }
}

function wrapOptionSvg(innerContent, size = 100) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="12" fill="#FFFFFF" />${innerContent}</svg>`;
}

function wrapMainSvg(width, height, innerContent) {
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><rect width="${width}" height="${height}" rx="14" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2" />${innerContent}</svg>`;
}

/**
 * Select 3 unique distractor SVGs distinct from correctSvg and from each other, then shuffle.
 */
function finalizeOptions(correctSvg, candidateWrongSvgs, fallbackFactory, rng = Math.random) {
  const seen = new Set([correctSvg]);
  const wrongOptions = [];

  for (const cand of candidateWrongSvgs) {
    if (wrongOptions.length >= 3) break;
    if (cand && !seen.has(cand)) {
      seen.add(cand);
      wrongOptions.push(cand);
    }
  }

  let guard = 0;
  while (wrongOptions.length < 3 && guard < 40) {
    guard++;
    const extra = fallbackFactory(guard);
    if (extra && !seen.has(extra)) {
      seen.add(extra);
      wrongOptions.push(extra);
    }
  }

  if (wrongOptions.length < 3) {
    throw new Error('Failed to build 3 unique spatial distractors');
  }

  return shuffleOptions([correctSvg, ...wrongOptions], 0, rng);
}

module.exports = {
  PALETTES,
  ALL_DIHEDRAL_OPS,
  clampDifficulty,
  difficultyToElo,
  pickRandom,
  shuffleOptions,
  composeOp,
  svgTransformAttr,
  transformGridCells,
  gridSignature,
  isGridAsymmetric,
  createAsymmetricGrid,
  renderGridInner,
  renderAsymmetricVectorInner,
  wrapOptionSvg,
  wrapMainSvg,
  finalizeOptions,
};
