const axios = require('axios');

const engineUrl = process.env.ENGINE_URL || 'http://engine:8000';

const client = axios.create({
  baseURL: engineUrl,
  timeout: 3000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Lightweight in-memory circuit breaker
const circuit = {
  failures: 0,
  lastFailureTime: 0,
  threshold: 3,
  cooldownMs: 15000,
  isOpen() {
    if (this.failures >= this.threshold) {
      if (Date.now() - this.lastFailureTime < this.cooldownMs) {
        return true;
      }
      // Half-open: allow probe request
      this.failures = this.threshold - 1;
    }
    return false;
  },
  recordSuccess() {
    this.failures = 0;
  },
  recordFailure() {
    this.failures += 1;
    this.lastFailureTime = Date.now();
  },
};

/**
 * Call the adaptive engine to calculate the next set of questions.
 * Falls back gracefully to empty selection on engine failure or open circuit.
 */
async function calculateNext(userId, skillRatings, questionCount = 10, options = {}) {
  if (circuit.isOpen()) {
    console.warn('[EngineClient] Circuit open: skipping calculateNext, using fallback');
    return { questionIds: [], fallback: true };
  }

  try {
    const payload = {
      userId,
      skillRatings,
      questionCount,
    };
    if (options && options.skillFilter) payload.skillFilter = options.skillFilter;
    if (options && options.conceptId) payload.conceptId = options.conceptId;
    if (options && options.topic) payload.topic = options.topic;

    const rawSeen = [
      options?.seenQuestionIds,
      options?.excludeQuestionIds,
      options?.exclude_question_ids,
    ].find((arr) => Array.isArray(arr) && arr.length > 0);
    if (rawSeen) {
      const normalizedSeen = [
        ...new Set(rawSeen.map((id) => String(id || '').trim()).filter(Boolean)),
      ].slice(0, 100);
      if (normalizedSeen.length > 0) {
        payload.exclude_question_ids = normalizedSeen;
      }
    }

    const response = await client.post('/calculate-next', payload);
    circuit.recordSuccess();
    return response.data;
  } catch (error) {
    circuit.recordFailure();
    console.warn('[EngineClient] calculateNext error, falling back:', error.message);
    return { questionIds: [], fallback: true };
  }
}

/**
 * Call the adaptive engine to update user ratings after a sprint.
 * Falls back to local ratings retention + XP calculation if engine fails.
 */
async function updateRating(userId, responses, currentRatings, sessionsCompleted, kFactorOverride) {
  if (circuit.isOpen()) {
    console.warn('[EngineClient] Circuit open: calculating rating changes locally');
    return fallbackUpdateRating(responses, currentRatings);
  }

  try {
    const payload = {
      userId,
      responses,
      currentRatings,
      sessionsCompleted: sessionsCompleted || 0,
    };
    if (kFactorOverride !== undefined && kFactorOverride !== null) {
      payload.kFactorOverride = kFactorOverride;
    }
    const response = await client.post('/update-rating', payload);
    circuit.recordSuccess();
    return response.data;
  } catch (error) {
    circuit.recordFailure();
    console.warn('[EngineClient] updateRating error, using local fallback:', error.message);
    return fallbackUpdateRating(responses, currentRatings);
  }
}

function fallbackUpdateRating(responses = [], currentRatings = {}) {
  let xpEarned = 0;

  for (const resp of responses) {
    if (resp.correct) {
      const PAR_TIME_MS = (resp.parTimeSeconds || 30) * 1000;
      const timeMs = resp.timeMs || PAR_TIME_MS;
      let multiplier = 1.0;
      if (timeMs < PAR_TIME_MS) {
        multiplier += Math.max(0, (PAR_TIME_MS - timeMs) / PAR_TIME_MS) * 0.5;
      }
      xpEarned += Math.round(10 * multiplier);
    }
  }
  return {
    newRatings: { ...currentRatings },
    xpEarned,
    fallback: true,
  };
}

module.exports = {
  calculateNext,
  updateRating,
  circuit,
};

