const express = require('express');
const router = express.Router();
const { User, GemTransaction } = require('../models');
const { getItemById, getAllItems } = require('../config/items');
const { spendGemsForCosmetic, EconomyError } = require('../services/economyService');
const { shopPurchaseLimiter } = require('../middleware/rateLimiter');
const { requireIdempotency } = require('../middleware/idempotency');
const { validateBody } = require('../middleware/validate');
const { shopItemSchema } = require('../validation/schemas');

/**
 * GET /api/shop/catalog
 * Retrieve shop catalog, item costs, user's current gems, inventory, and active boosts.
 */
router.get('/api/shop/catalog', async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Clean up expired boosts
    const now = new Date();
    const activeBoosts = (user.activeBoosts || []).filter((b) => new Date(b.expiresAt) > now);

    res.json({
      gems: user.gems || 0,
      items: getAllItems(),
      inventory: user.inventory || [],
      activeBoosts,
      freezesAvailable: user.streak?.freezesAvailable || 0,
      unlockedCostumes: user.mascot?.unlockedCostumes || ['DEFAULT'],
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Shared handler for POST /api/shop/buy-item (and /api/shop/purchase alias).
 * Transactional, atomic item purchase.
 * - Cosmetics delegate to economyService.spendGemsForCosmetic so they unlock in
 *   user.mascot.unlockedCostumes (never dumped into consumable inventory).
 * - Boosts are stored in inventory and consumed by POST /api/shop/activate-boost.
 * - Records an immutable GemTransaction audit log row.
 */
async function buyItemHandler(req, res, next) {
  try {
    const { itemId } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ error: 'itemId is required' });
    }

    const itemDef = getItemById(itemId);
    if (!itemDef) {
      return res.status(404).json({ error: `Item '${itemId}' not found in catalog` });
    }

    // Cross-route cosmetic parity: same transactional Gem flow as /api/mascot
    if (itemDef.category === 'COSMETIC' || itemDef.effect?.type === 'UNLOCK_COSTUME') {
      try {
        const { user, item } = await spendGemsForCosmetic({
          userId: req.userId,
          itemId: itemDef.id,
        });

        return res.json({
          success: true,
          message: `Successfully purchased ${item.name}`,
          item,
          gems: user.gems,
          inventory: user.inventory || [],
          activeBoosts: user.activeBoosts || [],
          freezesAvailable: user.streak?.freezesAvailable || 0,
          unlockedCostumes: user.mascot?.unlockedCostumes || ['DEFAULT'],
          activeCostume: user.mascot?.activeCostume || 'DEFAULT',
        });
      } catch (err) {
        if (err instanceof EconomyError) {
          return res.status(err.status).json({ error: err.message, ...err.extra });
        }
        throw err;
      }
    }

    const cost = Number(itemDef.priceGems);
    if (!Number.isFinite(cost) || !Number.isInteger(cost) || cost < 0) {
      return res.status(400).json({ error: `Invalid gem price for '${itemDef.id}'` });
    }

    // 1. Atomic conditional deduction: Reject if balance is insufficient
    const updatedUser = await User.findOneAndUpdate(
      { _id: req.userId, gems: { $gte: cost } },
      { $inc: { gems: -cost } },
      { new: true }
    );

    if (!updatedUser) {
      const exists = await User.exists({ _id: req.userId });
      if (!exists) return res.status(404).json({ error: 'User not found' });
      return res.status(400).json({
        error: 'Insufficient gems for this purchase',
        required: cost,
      });
    }

    // 2. Apply item effect
    const effect = itemDef.effect;

    if (effect.type === 'ADD_FREEZE') {
      updatedUser.streak.freezesAvailable = (updatedUser.streak.freezesAvailable || 0) + effect.amount;
    } else if (effect.type === 'ACTIVE_BOOST') {
      // Store the boost in inventory; activation happens via /api/shop/activate-boost.
      const invItem = updatedUser.inventory.find((i) => i.itemId === itemDef.id);
      if (invItem) {
        invItem.quantity += 1;
      } else {
        updatedUser.inventory.push({ itemId: itemDef.id, quantity: 1 });
      }
    } else if (effect.type === 'INVENTORY_QUANTITY') {
      const invItem = updatedUser.inventory.find((i) => i.itemId === itemDef.id);
      if (invItem) {
        invItem.quantity += effect.amount;
      } else {
        updatedUser.inventory.push({ itemId: itemDef.id, quantity: effect.amount });
      }
    }

    await updatedUser.save();

    // 3. Write immutable audit log row in GemTransaction
    await GemTransaction.create({
      userId: req.userId,
      delta: -cost,
      reason: 'PURCHASE',
      refId: itemDef.id,
      balanceAfter: updatedUser.gems,
      metadata: { itemId: itemDef.id },
    });

    res.json({
      success: true,
      message: `Successfully purchased ${itemDef.name}`,
      item: itemDef,
      gems: updatedUser.gems,
      inventory: updatedUser.inventory,
      activeBoosts: updatedUser.activeBoosts,
      freezesAvailable: updatedUser.streak.freezesAvailable,
      unlockedCostumes: updatedUser.mascot?.unlockedCostumes || ['DEFAULT'],
    });
  } catch (err) {
    next(err);
  }
}

router.post(
  '/api/shop/buy-item',
  validateBody(shopItemSchema),
  shopPurchaseLimiter,
  requireIdempotency(86400),
  buyItemHandler
);

// Alias matching the plan / legacy naming
router.post(
  '/api/shop/purchase',
  validateBody(shopItemSchema),
  shopPurchaseLimiter,
  requireIdempotency(86400),
  buyItemHandler
);

/**
 * POST /api/shop/activate-boost
 * Activate a boost from inventory.
 *
 * Single atomic conditional update:
 *  - requires an inventory entry with itemId and quantity >= 1 ($elemMatch)
 *  - decrements that entry's quantity by 1
 *  - extends an active identical boost or appends a new boost entry
 * Concurrent requests with quantity 1 can therefore only activate once.
 */
router.post('/api/shop/activate-boost', validateBody(shopItemSchema), requireIdempotency(86400), async (req, res, next) => {
  try {
    const { itemId } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ error: 'itemId is required' });
    }

    const itemDef = getItemById(itemId);
    if (
      !itemDef ||
      itemDef.category !== 'BOOST' ||
      itemDef.effect?.type !== 'ACTIVE_BOOST'
    ) {
      return res.status(400).json({ error: 'Invalid boost item' });
    }

    const boostType = itemDef.effect.boostType;
    const multiplier = Number.isFinite(Number(itemDef.effect.multiplier))
      ? Number(itemDef.effect.multiplier)
      : 2.0;
    const durationMs = Number.isFinite(Number(itemDef.durationMs))
      ? Number(itemDef.durationMs)
      : Number(itemDef.effect.durationMinutes) * 60 * 1000;

    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      return res.status(400).json({ error: 'Invalid boost duration configuration' });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationMs);

    const updatedUser = await User.findOneAndUpdate(
      {
        _id: req.userId,
        inventory: { $elemMatch: { itemId: itemDef.id, quantity: { $gte: 1 } } },
      },
      [
        {
          $set: {
            inventory: {
              $map: {
                input: { $ifNull: ['$inventory', []] },
                as: 'inv',
                in: {
                  $cond: [
                    { $eq: ['$$inv.itemId', itemDef.id] },
                    {
                      $mergeObjects: [
                        '$$inv',
                        { quantity: { $subtract: ['$$inv.quantity', 1] } },
                      ],
                    },
                    '$$inv',
                  ],
                },
              },
            },
            activeBoosts: {
              $let: {
                vars: {
                  currentBoosts: { $ifNull: ['$activeBoosts', []] },
                },
                in: {
                  $let: {
                    vars: {
                      hasActive: {
                        $anyElementTrue: {
                          $map: {
                            input: '$$currentBoosts',
                            as: 'b',
                            in: {
                              $and: [
                                { $eq: ['$$b.boostType', boostType] },
                                { $gt: ['$$b.expiresAt', now] },
                              ],
                            },
                          },
                        },
                      },
                    },
                    in: {
                      $cond: [
                        '$$hasActive',
                        {
                          $map: {
                            input: '$$currentBoosts',
                            as: 'b',
                            in: {
                              $cond: [
                                {
                                  $and: [
                                    { $eq: ['$$b.boostType', boostType] },
                                    { $gt: ['$$b.expiresAt', now] },
                                  ],
                                },
                                {
                                  $mergeObjects: [
                                    '$$b',
                                    {
                                      expiresAt: { $add: ['$$b.expiresAt', durationMs] },
                                      multiplier,
                                    },
                                  ],
                                },
                                '$$b',
                              ],
                            },
                          },
                        },
                        {
                          $concatArrays: [
                            '$$currentBoosts',
                            [{ boostType, expiresAt, multiplier }],
                          ],
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      ],
      { new: true }
    );

    if (!updatedUser) {
      const exists = await User.exists({ _id: req.userId });
      if (!exists) return res.status(404).json({ error: 'User not found' });
      return res.status(400).json({ error: 'Boost not owned in inventory' });
    }

    res.json({
      success: true,
      message: `Activated ${itemDef.name}`,
      itemId: itemDef.id,
      activeBoosts: updatedUser.activeBoosts,
      inventory: updatedUser.inventory,
      gems: updatedUser.gems,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
