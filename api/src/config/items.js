/**
 * Unified Item Catalog (Single Source of Truth)
 * All shop consumables/boosts and mascot cosmetics live here, priced exclusively in Gems.
 * `priceXP` is never used: XP is strictly non-spendable.
 */

const ITEMS = {
  streak_freeze: {
    id: 'streak_freeze',
    name: 'Streak Freeze',
    description: 'Equip an extra streak freeze to protect your streak if you miss a day.',
    priceGems: 50,
    category: 'STREAK',
    icon: '🧊',
    effect: {
      type: 'ADD_FREEZE',
      amount: 1,
    },
  },
  double_xp_15m: {
    id: 'double_xp_15m',
    name: 'Double XP (15 Min)',
    description: 'Earn 2x XP on all sprints completed in the next 15 minutes.',
    priceGems: 40,
    category: 'BOOST',
    icon: '⚡',
    durationMs: 15 * 60 * 1000,
    effect: {
      type: 'ACTIVE_BOOST',
      boostType: 'DOUBLE_XP',
      durationMinutes: 15,
      multiplier: 2.0,
    },
  },
  double_xp_60m: {
    id: 'double_xp_60m',
    name: 'Double XP (1 Hour)',
    description: 'Earn 2x XP on all sprints completed in the next 60 minutes.',
    priceGems: 120,
    category: 'BOOST',
    icon: '🔥',
    durationMs: 60 * 60 * 1000,
    effect: {
      type: 'ACTIVE_BOOST',
      boostType: 'DOUBLE_XP',
      durationMinutes: 60,
      multiplier: 2.0,
    },
  },
  hint_pack_5: {
    id: 'hint_pack_5',
    name: '50/50 Hint Pack (5x)',
    description: 'Gain 5 additional 50/50 hints for use in tough sprint questions.',
    priceGems: 30,
    category: 'CONSUMABLE',
    icon: '💡',
    effect: {
      type: 'INVENTORY_QUANTITY',
      amount: 5,
    },
  },
  DEFAULT: {
    id: 'DEFAULT',
    name: 'SPRINTY Classic',
    description: 'The standard aerodynamic aptitude companion.',
    priceGems: 0,
    category: 'COSMETIC',
    slot: 'HEAD',
    icon: '🤖',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'DEFAULT',
    },
  },
  GOLDEN_CROWN: {
    id: 'GOLDEN_CROWN',
    name: 'Golden Crown',
    description: 'Crown Sprinty as the champion of GATE Aptitude.',
    priceGems: 300,
    category: 'COSMETIC',
    slot: 'HEAD',
    icon: '👑',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'GOLDEN_CROWN',
    },
  },
  NERD_GLASSES: {
    id: 'NERD_GLASSES',
    name: 'Brainiac SPRINTY',
    description: 'Intelligent round thick-rim frames & red bowtie.',
    priceGems: 200,
    category: 'COSMETIC',
    slot: 'FACE',
    icon: '👓',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'NERD_GLASSES',
    },
  },
  SUPERHERO_CAPE: {
    id: 'SUPERHERO_CAPE',
    name: 'Super SPRINTY',
    description: 'Vibrant crimson superhero cape for high-velocity problem solving.',
    priceGems: 250,
    category: 'COSMETIC',
    slot: 'BACK',
    icon: '🦸‍♂️',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'SUPERHERO_CAPE',
    },
  },
  WIZARD_HAT: {
    id: 'WIZARD_HAT',
    name: 'Wizard SPRINTY',
    description: 'Mystical starry pointed hat for arithmetic sorcery.',
    priceGems: 150,
    category: 'COSMETIC',
    slot: 'HEAD',
    icon: '🧙‍♂️',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'WIZARD_HAT',
    },
  },
  SPACE_HELMET: {
    id: 'SPACE_HELMET',
    name: 'Astro SPRINTY',
    description: 'Deep-space pressurized helmet with polarized visor.',
    priceGems: 100,
    category: 'COSMETIC',
    slot: 'HEAD',
    icon: '🧑‍🚀',
    effect: {
      type: 'UNLOCK_COSTUME',
      costumeId: 'SPACE_HELMET',
    },
  },
};

/**
 * Legacy costume IDs that may still exist in persisted `user.mascot` fields.
 * Used only when normalizing existing mascot state on read/equip/purchase.
 */
const COSTUME_ID_ALIASES = {
  ASTRONAUT_HELMET: 'SPACE_HELMET',
  GRAD_CAP: 'GOLDEN_CROWN',
};

/**
 * Legacy item IDs (from the old shop catalog / mascot catalog) mapped to canonical IDs.
 */
const ITEM_ID_ALIASES = {
  ...COSTUME_ID_ALIASES,
  mascot_space_helmet: 'SPACE_HELMET',
  mascot_wizard_hat: 'WIZARD_HAT',
  mascot_golden_crown: 'GOLDEN_CROWN',
};

function normalizeCostumeId(costumeId) {
  if (!costumeId) return 'DEFAULT';
  const key = String(costumeId);
  if (COSTUME_ID_ALIASES[key]) return COSTUME_ID_ALIASES[key];
  if (ITEM_ID_ALIASES[key]) return ITEM_ID_ALIASES[key];
  return key;
}

function getItemById(itemId) {
  if (!itemId) return null;
  const key = String(itemId);
  if (ITEMS[key]) return ITEMS[key];
  const canonical = ITEM_ID_ALIASES[key];
  return canonical ? ITEMS[canonical] || null : null;
}

// Backwards-compatible alias used by older route code.
function getItem(itemId) {
  return getItemById(itemId);
}

function getAllItems() {
  return Object.values(ITEMS);
}

function getCosmeticItems() {
  return Object.values(ITEMS).filter((item) => item.category === 'COSMETIC');
}

function getBoostItems() {
  return Object.values(ITEMS).filter(
    (item) => item.category === 'BOOST' || item.effect?.type === 'ACTIVE_BOOST'
  );
}

/**
 * All legacy IDs that refer to a given canonical item/costume ID.
 */
function getLegacyIdsFor(canonicalId) {
  return Object.entries(ITEM_ID_ALIASES)
    .filter(([, target]) => target === canonicalId)
    .map(([alias]) => alias);
}

module.exports = {
  ITEMS,
  COSTUME_ID_ALIASES,
  ITEM_ID_ALIASES,
  normalizeCostumeId,
  getItemById,
  getItem,
  getAllItems,
  getCosmeticItems,
  getBoostItems,
  getLegacyIdsFor,
};
