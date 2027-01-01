const { User, GemTransaction } = require('../models');
const { getItemById, getLegacyIdsFor } = require('../config/items');

class EconomyError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = 'EconomyError';
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Atomically purchase a mascot cosmetic with Gems.
 * - Verifies balance and non-ownership in a single conditional update.
 * - Never touches `xpTotal` (XP is strictly non-spendable).
 * - Writes an immutable GemTransaction audit row.
 */
async function spendGemsForCosmetic({ userId, itemId }) {
  const item = getItemById(itemId);
  if (!item || item.category !== 'COSMETIC') {
    throw new EconomyError(404, `Cosmetic item '${itemId}' not found in catalog`);
  }

  const priceGems = Number(item.priceGems);
  if (!Number.isFinite(priceGems) || !Number.isInteger(priceGems) || priceGems < 0) {
    throw new EconomyError(500, `Invalid gem price configured for '${item.id}'`);
  }

  if (item.id === 'DEFAULT') {
    throw new EconomyError(400, 'Costume already unlocked');
  }

  // Include legacy aliases in the ownership check so old unlocked IDs cannot be charged twice.
  const ownedIds = [item.id, ...getLegacyIdsFor(item.id)];

  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      gems: { $gte: priceGems },
      'mascot.unlockedCostumes': { $nin: ownedIds },
    },
    {
      $inc: { gems: -priceGems },
      $addToSet: { 'mascot.unlockedCostumes': { $each: ['DEFAULT', item.id] } },
    },
    { new: true }
  );

  if (!updatedUser) {
    const existing = await User.findById(userId)
      .select('gems mascot.unlockedCostumes')
      .lean();
    if (!existing) {
      throw new EconomyError(404, 'User not found');
    }

    const unlocked = existing.mascot?.unlockedCostumes || [];
    if (unlocked.some((id) => ownedIds.includes(id))) {
      throw new EconomyError(400, 'Costume already unlocked');
    }

    const available = existing.gems || 0;
    throw new EconomyError(
      400,
      `Insufficient gems. Required: ${priceGems}, Available: ${available}`,
      { required: priceGems, available }
    );
  }

  const transaction = await GemTransaction.create({
    userId: updatedUser._id,
    delta: -priceGems,
    reason: 'PURCHASE',
    refId: item.id,
    balanceAfter: updatedUser.gems,
    metadata: { itemId: item.id },
  });

  return { user: updatedUser, item, transaction };
}

/**
 * Atomically credit Gems to a user and write a GemTransaction audit row.
 * Guards against non-positive / non-integer amounts.
 */
async function creditGems({ userId, amount, reason = 'SPRINT_REWARD', metadata = {}, session = null }) {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || !Number.isInteger(numericAmount) || numericAmount <= 0) {
    throw new EconomyError(400, 'Gem credit amount must be a positive integer');
  }

  const allowedReasons = GemTransaction.TRANSACTION_REASONS || [];
  if (allowedReasons.length > 0 && !allowedReasons.includes(reason)) {
    throw new EconomyError(400, `Invalid gem transaction reason '${reason}'`);
  }

  const updateOpts = session ? { new: true, session } : { new: true };
  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $inc: { gems: numericAmount } },
    updateOpts
  );
  if (!updatedUser) {
    throw new EconomyError(404, 'User not found');
  }

  const refId = metadata?.sessionId
    ? String(metadata.sessionId)
    : metadata?.refId
      ? String(metadata.refId)
      : null;

  const txDoc = {
    userId: updatedUser._id,
    delta: numericAmount,
    reason,
    refId,
    balanceAfter: updatedUser.gems,
    metadata: metadata || null,
  };
  const transaction = session
    ? (await GemTransaction.create([txDoc], { session }))[0]
    : await GemTransaction.create(txDoc);

  return { user: updatedUser, transaction };
}

module.exports = {
  EconomyError,
  spendGemsForCosmetic,
  creditGems,
};
