const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];
const MIN_QUESTION_TIME_MS = 500;
const MAX_QUESTION_TIME_MS = 300000;
const CLOCK_SKEW_GRACE_MS = 2000;

function sanitizeSprintTiming(responses, serverElapsedMs, clientTotalTimeMs, ranked = false, measuresActiveTime = false) {
  const safeElapsedMs = Math.max(0, Number(serverElapsedMs) || 0);
  const rawTotalMs = Number.isFinite(Number(clientTotalTimeMs)) && Number(clientTotalTimeMs) > 0
    ? Number(clientTotalTimeMs)
    : responses.reduce((sum, response) => sum + Number(response.timeMs), 0);
  const minPlausibleTotalMs = responses.length * MIN_QUESTION_TIME_MS;
  const hasSubMinimumResponse = responses.some(
    (response) => Number(response.timeMs) < MIN_QUESTION_TIME_MS
  );
  const instantRankedSubmission =
    ranked &&
    responses.length >= 2 &&
    safeElapsedMs >= CLOCK_SKEW_GRACE_MS &&
    safeElapsedMs < minPlausibleTotalMs;
  const wildlyInconsistentTotal =
    safeElapsedMs >= 5000 && rawTotalMs > 0 && rawTotalMs < safeElapsedMs * 0.25;

  // Snapshot clients report foreground time only. Skips, backgrounding and queued
  // delivery can make it arbitrarily short. Reconcile it and withhold speed XP.
  if (ranked && !measuresActiveTime && (hasSubMinimumResponse || instantRankedSubmission || wildlyInconsistentTotal)) {
    const error = new Error('Invalid sprint timing detected');
    error.status = 400;
    error.code = 'ANTICHEAT_TIMING';
    throw error;
  }

  const clamped = responses.map((response) => ({
    ...response,
    timeMs: Math.max(
      MIN_QUESTION_TIME_MS,
      Math.min(Number(response.timeMs), MAX_QUESTION_TIME_MS)
    ),
  }));
  const sumEffectiveMs = clamped.reduce((sum, response) => sum + response.timeMs, 0);
  const effectiveTotalTimeMs = Math.max(
    sumEffectiveMs,
    Math.min(safeElapsedMs, responses.length * MAX_QUESTION_TIME_MS)
  );
  const scaledResponses = effectiveTotalTimeMs > sumEffectiveMs && sumEffectiveMs > 0
    ? clamped.map((response) => ({
        ...response,
        timeMs: Math.min(
          MAX_QUESTION_TIME_MS,
          Math.max(MIN_QUESTION_TIME_MS, response.timeMs * (effectiveTotalTimeMs / sumEffectiveMs))
        ),
      }))
    : clamped;
  const timingFlagged =
    hasSubMinimumResponse ||
    (safeElapsedMs > 0 && rawTotalMs < safeElapsedMs * 0.5);
  const severeTimingFlagged =
    hasSubMinimumResponse ||
    (safeElapsedMs > 0 && rawTotalMs < safeElapsedMs * 0.5);

  return {
    responses: scaledResponses,
    effectiveTotalTimeMs,
    rawTotalMs,
    timingFlagged,
    severeTimingFlagged,
    serverElapsedMs: safeElapsedMs,
  };
}

function normalizeRatings(raw = {}) {
  const out = {};
  for (const skill of SKILL_KEYS) {
    const val = Number(raw?.[skill]);
    out[skill] = Number.isFinite(val) ? val : 1000;
  }
  return out;
}

function toPlainExplanations(raw) {
  if (!raw) return null;
  return raw instanceof Map ? Object.fromEntries(raw) : raw;
}

/**
 * Compute Gem reward for a completed sprint from the declarative mode config.
 * - Learn mode: awardsGems=false -> 0
 * - Ranked test mode: gemRewardPerStreak * current daily streak
 * - Battle mode win rewards are handled by battleEngine (BATTLE_WIN); no
 *   per-streak completion reward is configured here.
 */
function computeGemsEarned(modeConfig, streakCount) {
  if (!modeConfig || !modeConfig.awardsGems) return 0;

  const perStreak = Number(modeConfig.gemRewardPerStreak);
  if (Number.isFinite(perStreak) && perStreak > 0) {
    const safeStreak = Math.max(0, Math.floor(Number(streakCount) || 0));
    const reward = perStreak * safeStreak;
    return Number.isFinite(reward) && reward > 0 ? Math.floor(reward) : 0;
  }

  const baseReward = Number(modeConfig.gemCompletionReward ?? modeConfig.baseGemReward ?? 0);
  if (Number.isFinite(baseReward) && baseReward > 0) {
    return Math.floor(baseReward);
  }

  return 0;
}


module.exports = { SKILL_KEYS, sanitizeSprintTiming, normalizeRatings, computeGemsEarned, MIN_QUESTION_TIME_MS, MAX_QUESTION_TIME_MS, CLOCK_SKEW_GRACE_MS };
