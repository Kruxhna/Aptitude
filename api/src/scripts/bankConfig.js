const { CONCEPT_IDS_BY_SKILL } = require('../config/pathTopology');

const ELO_BANDS = [
  { level: 1, label: 'Foundational', min: 800, max: 919, share: 0.10 },
  { level: 2, label: 'Developing', min: 920, max: 1039, share: 0.20 },
  { level: 3, label: 'Core GATE', min: 1040, max: 1159, share: 0.40 },
  { level: 4, label: 'Advanced', min: 1160, max: 1279, share: 0.20 },
  { level: 5, label: 'Mastery', min: 1280, max: 1400, share: 0.10 },
];

const TARGET_PER_SKILL = 120;

function getEloBand(level) {
  const num = Math.min(5, Math.max(1, Math.round(Number(level) || 3)));
  return ELO_BANDS[num - 1];
}

function randomEloForLevel(level, rng = Math.random) {
  const band = getEloBand(level);
  return Math.floor(band.min + rng() * (band.max - band.min + 1));
}

function getEloBandLevel(difficulty) {
  const val = Number(difficulty);
  if (!Number.isFinite(val)) return null;
  for (const band of ELO_BANDS) {
    if (val >= band.min && val <= band.max) return band.level;
  }
  return null;
}

/**
 * Apportion `total` integers across weights using largest-remainder rounding
 * so the returned counts sum strictly to `total`.
 */
function allocateProportionally(total, weights) {
  const raw = weights.map((w) => total * w);
  const base = raw.map((x) => Math.floor(x));
  let remaining = total - base.reduce((a, b) => a + b, 0);

  const remainders = raw
    .map((x, idx) => ({ idx, rem: x - base[idx] }))
    .sort((a, b) => b.rem - a.rem);

  for (let i = 0; i < remaining; i++) {
    base[remainders[i % remainders.length].idx] += 1;
  }
  return base;
}

/**
 * Build quota slots spanning every skill, conceptId in PATH_TOPOLOGY, and 5 ELO bands (800-1400).
 */
function buildTargetQuotaMatrix({ perSkill = TARGET_PER_SKILL } = {}) {
  const matrix = [];
  const shares = ELO_BANDS.map((b) => b.share);

  for (const skill of ['verbal', 'quantitative', 'logical', 'spatial']) {
    const concepts = CONCEPT_IDS_BY_SKILL[skill] || [];
    if (concepts.length === 0) continue;

    const perConceptBase = Math.floor(perSkill / concepts.length);
    const conceptRemainder = perSkill % concepts.length;

    concepts.forEach((conceptId, idx) => {
      const conceptTotal = perConceptBase + (idx < conceptRemainder ? 1 : 0);
      const levelCounts = allocateProportionally(conceptTotal, shares);

      ELO_BANDS.forEach((band, bandIdx) => {
        if (levelCounts[bandIdx] > 0) {
          matrix.push({
            skill,
            conceptId,
            level: band.level,
            eloMin: band.min,
            eloMax: band.max,
            targetCount: levelCounts[bandIdx],
          });
        }
      });
    });
  }

  return matrix;
}

module.exports = {
  ELO_BANDS,
  TARGET_PER_SKILL,
  getEloBand,
  randomEloForLevel,
  getEloBandLevel,
  allocateProportionally,
  buildTargetQuotaMatrix,
};
