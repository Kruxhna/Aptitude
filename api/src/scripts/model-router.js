/**
 * Multi-model router for the question generation pipeline.
 * Routes each skill to the best-suited free model via OpenRouter.
 *
 * Model assignments:
 *  - quantitative → GLM 5.3 Free (primary) / Qwen3.7-Flash (verifier/fallback)
 *  - verbal       → Qwen3.7-Flash (primary) / GLM 5.3 Free (fallback)
 *  - logical      → GLM 5.3 Free (primary) / Qwen3.7-Flash (verifier/fallback)
 */

const MODELS = {
  quantitative: {
    primary: 'z-ai/glm-5.3:free',
    fallback: 'qwen/qwen3.7-flash',
    label: 'GLM-5.3-Free (math generator)'
  },
  verbal: {
    primary: 'qwen/qwen3.7-flash',
    fallback: 'z-ai/glm-5.3:free',
    label: 'Qwen3.7-Flash (verbal specialist)'
  },
  logical: {
    primary: 'z-ai/glm-5.3:free',
    fallback: 'qwen/qwen3.7-flash',
    label: 'GLM-5.3-Free (logical specialist)'
  },
  spatial: {
    // Spatial is generated programmatically — no LLM needed.
    primary: null,
    fallback: null,
    label: 'SVG Templates (programmatic)'
  }
};

function getModel(skill, useFallback = false) {
  const entry = MODELS[skill] || MODELS.verbal;
  return useFallback ? entry.fallback : entry.primary;
}

function getVerifierModel(skill = 'quantitative') {
  const entry = MODELS[skill] || MODELS.quantitative;
  return entry.fallback || entry.primary;
}

function getLabel(skill) {
  return (MODELS[skill] || MODELS.verbal).label;
}

module.exports = { MODELS, getModel, getVerifierModel, getLabel };
