const express = require('express');
const router = express.Router();
const { User } = require('../models');
const {
  getCosmeticItems,
  getItemById,
  normalizeCostumeId,
} = require('../config/items');
const { spendGemsForCosmetic, EconomyError } = require('../services/economyService');
const { validateBody } = require('../middleware/validate');
const { mascotCostumeSchema, mascotEquipSchema } = require('../validation/schemas');

/**
 * Normalize persisted costume ownership:
 * - maps legacy aliases (ASTRONAUT_HELMET -> SPACE_HELMET, GRAD_CAP -> GOLDEN_CROWN)
 * - always includes DEFAULT
 * - drops unknown/non-cosmetic IDs
 */
function normalizeUnlockedCostumes(raw) {
  const source = Array.isArray(raw) && raw.length > 0 ? raw : ['DEFAULT'];
  const normalized = source
    .map((id) => normalizeCostumeId(id))
    .filter((id) => {
      const item = getItemById(id);
      return item && item.category === 'COSMETIC';
    });
  if (!normalized.includes('DEFAULT')) normalized.unshift('DEFAULT');
  return [...new Set(normalized)];
}

function toCatalogEntry(item) {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    priceGems: item.priceGems,
    icon: item.icon,
    category: item.slot || 'HEAD',
    slot: item.slot || 'HEAD',
  };
}

/**
 * GET /api/mascot/costumes
 * Fetch the unified cosmetic catalog and user's ownership status.
 */
router.get('/api/mascot/costumes', async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const unlocked = normalizeUnlockedCostumes(user.mascot?.unlockedCostumes);
    const active = normalizeCostumeId(user.mascot?.activeCostume || 'DEFAULT');

    const costumes = getCosmeticItems().map((item) => ({
      ...toCatalogEntry(item),
      isUnlocked: item.id === 'DEFAULT' || unlocked.includes(item.id),
      isEquipped: active === item.id,
    }));

    res.json({
      costumes,
      activeCostume: active,
      unlockedCostumes: unlocked,
      gems: user.gems || 0,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/mascot/costumes/purchase
 * Purchase and unlock a cosmetic costume with Gems.
 * Body: { costumeId: string } (also accepts itemId)
 */
router.post('/api/mascot/costumes/purchase', validateBody(mascotCostumeSchema), async (req, res, next) => {
  try {
    const requestedId = req.body?.costumeId || req.body?.itemId;
    if (!requestedId) {
      return res.status(400).json({ error: 'costumeId is required' });
    }

    const item = getItemById(requestedId);
    if (!item) {
      return res.status(404).json({ error: 'Costume does not exist in catalog' });
    }
    if (item.category !== 'COSMETIC') {
      return res.status(400).json({ error: 'Item is not a cosmetic costume' });
    }

    try {
      const { user, item: cosmetic } = await spendGemsForCosmetic({
        userId: req.userId,
        itemId: item.id,
      });

      const unlocked = normalizeUnlockedCostumes(user.mascot?.unlockedCostumes);
      const active = normalizeCostumeId(user.mascot?.activeCostume || 'DEFAULT');

      res.json({
        success: true,
        message: `Unlocked ${cosmetic.name}!`,
        item: toCatalogEntry(cosmetic),
        unlockedCostumes: unlocked,
        activeCostume: active,
        gems: user.gems,
      });
    } catch (err) {
      if (err instanceof EconomyError) {
        return res.status(err.status).json({ error: err.message, ...err.extra });
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/mascot/costumes/equip
 * Equip an unlocked costume.
 * Body: { costumeId: string }
 */
router.post('/api/mascot/costumes/equip', validateBody(mascotEquipSchema), async (req, res, next) => {
  try {
    const { costumeId } = req.body || {};
    if (!costumeId) {
      return res.status(400).json({ error: 'costumeId is required' });
    }

    const canonicalId = normalizeCostumeId(costumeId);
    const item = getItemById(canonicalId);
    if (!item || item.category !== 'COSMETIC') {
      return res.status(400).json({ error: 'Costume does not exist in catalog' });
    }

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const unlocked = normalizeUnlockedCostumes(user.mascot?.unlockedCostumes);

    if (!unlocked.includes(canonicalId)) {
      return res.status(403).json({ error: 'Costume has not been unlocked yet' });
    }

    if (!user.mascot) {
      user.mascot = { activeCostume: 'DEFAULT', unlockedCostumes: ['DEFAULT'] };
    }
    // Persist normalized ownership (cleans legacy aliases) and equip canonical ID.
    user.mascot.unlockedCostumes = unlocked;
    user.mascot.activeCostume = canonicalId;
    await user.save();

    res.json({
      success: true,
      activeCostume: canonicalId,
      unlockedCostumes: unlocked,
      gems: user.gems || 0,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
module.exports.COSTUME_CATALOG = getCosmeticItems();
