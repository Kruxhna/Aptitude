// ─── GATE Aptitude Master DAG Topology ───────────────────────────
// Position: normalized x in [0, 1] relative to viewport width, y = sequential vertical step index
const PATH_TOPOLOGY = [
  {
    id: 'node-1',
    skill: 'QUANTITATIVE',
    conceptId: 'algebra-ratios',
    topic: 'Algebra & Ratios',
    description: 'Master linear equations, proportions, and algebraic expressions.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1000,
    xpReward: 35,
    isBranch: false,
    position: { x: 0.50, y: 0 },
  },
  {
    id: 'node-2',
    skill: 'VERBAL',
    conceptId: 'vocabulary-synonyms',
    topic: 'Vocabulary & Synonyms',
    description: 'Build core word power, contextual antonyms, and verbal clarity.',
    questionCount: 5,
    estimatedMinutes: 3,
    eloRequirement: 1020,
    xpReward: 30,
    isBranch: false,
    position: { x: 0.64, y: 1 },
  },
  {
    id: 'node-2-branch-spatial',
    skill: 'SPATIAL',
    conceptId: '2d-rotations-mirrors',
    topic: '2D Rotations & Mirrors',
    description: 'Visualize planar rotations, reflections, and mirror symmetry.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1050,
    xpReward: 40,
    isBranch: true,
    branchParentId: 'node-2',
    mergeTargetId: 'node-3',
    position: { x: 0.18, y: 1.8 },
  },
  {
    id: 'node-3',
    skill: 'LOGICAL',
    conceptId: 'deductive-syllogisms',
    topic: 'Deductive Syllogisms',
    description: 'Analyze premises, Venn deductions, and valid conclusions.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1060,
    xpReward: 45,
    isBranch: false,
    position: { x: 0.46, y: 2.6 },
  },
  {
    id: 'node-4',
    skill: 'QUANTITATIVE',
    conceptId: 'percentages-profit',
    topic: 'Percentages & Profit',
    description: 'Solve discounts, markup ratios, and compounded changes.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1080,
    xpReward: 35,
    isBranch: false,
    position: { x: 0.36, y: 3.6 },
  },
  {
    id: 'node-4-branch-verbal',
    skill: 'VERBAL',
    conceptId: 'grammar-error-spotting',
    topic: 'Grammar & Error Spotting',
    description: 'Sentence correction, subject-verb agreement, and prepositions.',
    questionCount: 5,
    estimatedMinutes: 3,
    eloRequirement: 1100,
    xpReward: 35,
    isBranch: true,
    branchParentId: 'node-4',
    mergeTargetId: 'node-5',
    position: { x: 0.82, y: 4.4 },
  },
  {
    id: 'node-5',
    skill: 'SPATIAL',
    conceptId: 'paper-folding-cuts',
    topic: 'Paper Folding & Cuts',
    description: 'Trace punch patterns, symmetrical unfolds, and crease layouts.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1120,
    xpReward: 40,
    isBranch: false,
    position: { x: 0.52, y: 5.2 },
  },
  {
    id: 'node-6',
    skill: 'LOGICAL',
    conceptId: 'blood-relations-order',
    topic: 'Blood Relations & Order',
    description: 'Map family trees, hierarchy ranks, and linear sequencing.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1140,
    xpReward: 40,
    isBranch: false,
    position: { x: 0.64, y: 6.2 },
  },
  {
    id: 'node-6-branch-quant',
    skill: 'QUANTITATIVE',
    conceptId: 'speed-time-distance',
    topic: 'Speed, Time & Distance',
    description: 'Relative speed, trains, circular tracks, and boat streams.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1160,
    xpReward: 50,
    isBranch: true,
    branchParentId: 'node-6',
    mergeTargetId: 'node-7',
    position: { x: 0.18, y: 7.0 },
  },
  {
    id: 'node-7',
    skill: 'VERBAL',
    conceptId: 'reading-comprehension',
    topic: 'Reading Comprehension',
    description: 'Passage inference, central themes, and tone evaluation.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1180,
    xpReward: 45,
    isBranch: false,
    position: { x: 0.50, y: 7.8 },
  },
  {
    id: 'node-8',
    skill: 'QUANTITATIVE',
    conceptId: 'data-interpretation',
    topic: 'Data Interpretation',
    description: 'Bar graphs, pie charts, tabular analysis, and trend forecasting.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1200,
    xpReward: 50,
    isBranch: false,
    position: { x: 0.36, y: 8.8 },
  },
  {
    id: 'node-9',
    skill: 'LOGICAL',
    conceptId: 'seating-arrangements',
    topic: 'Seating Arrangements',
    description: 'Circular tables, multi-variable constraints, and matrix grids.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1220,
    xpReward: 50,
    isBranch: false,
    position: { x: 0.52, y: 9.8 },
  },
  {
    id: 'node-10',
    skill: 'SPATIAL',
    conceptId: '3d-cube-block-projections',
    topic: '3D Cube & Block Projections',
    description: 'Orthographic projections, painted cubes, and isometric views.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1250,
    xpReward: 45,
    isBranch: false,
    position: { x: 0.64, y: 10.8 },
  },
  {
    id: 'node-11',
    skill: 'QUANTITATIVE',
    conceptId: 'probability-combinatorics',
    topic: 'Probability & Combinatorics',
    description: 'Permutations, combinations, conditional probability, and Bayes.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1280,
    xpReward: 55,
    isBranch: false,
    position: { x: 0.50, y: 11.8 },
  },
  {
    id: 'node-12',
    skill: 'QUANTITATIVE',
    conceptId: 'gate-mastery-sprint',
    topic: 'GATE Mastery Sprint',
    description: 'Grand comprehensive challenge across all 4 aptitude sections.',
    questionCount: 10,
    estimatedMinutes: 8,
    eloRequirement: 1300,
    xpReward: 100,
    isBranch: false,
    position: { x: 0.40, y: 12.8 },
  },
];

const SKILL_MAP = {
  verbal: 'verbal',
  'verbal reasoning': 'verbal',
  quant: 'quantitative',
  quantitative: 'quantitative',
  'quantitative aptitude': 'quantitative',
  logical: 'logical',
  analytical: 'logical',
  spatial: 'spatial',
};

function normalizeQuestionSkill(rawSkill) {
  if (!rawSkill) return null;
  const key = String(rawSkill).trim().toLowerCase();
  return SKILL_MAP[key] || key;
}

const CONCEPT_IDS_BY_SKILL = PATH_TOPOLOGY.reduce((acc, node) => {
  const skill = normalizeQuestionSkill(node.skill);
  if (!acc[skill]) acc[skill] = [];
  if (node.conceptId && !acc[skill].includes(node.conceptId)) {
    acc[skill].push(node.conceptId);
  }
  return acc;
}, {});

const ALL_CONCEPT_IDS = [...new Set(Object.values(CONCEPT_IDS_BY_SKILL).flat())];

function getPathNodeById(nodeId) {
  if (!nodeId) return null;
  return PATH_TOPOLOGY.find((n) => n.id === nodeId || n.nodeId === nodeId) || null;
}

function getNodeQuestionFilter(nodeId) {
  const node = getPathNodeById(nodeId);
  if (!node) return null;
  return {
    nodeId: node.id || node.nodeId,
    skill: normalizeQuestionSkill(node.skill),
    conceptId: node.conceptId || node.topic || null,
    topic: node.topic || node.conceptId || null,
  };
}

module.exports = {
  PATH_TOPOLOGY,
  CONCEPT_IDS_BY_SKILL,
  ALL_CONCEPT_IDS,
  normalizeQuestionSkill,
  getPathNodeById,
  getNodeQuestionFilter,
};
