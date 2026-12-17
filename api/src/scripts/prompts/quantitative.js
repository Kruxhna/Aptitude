const { CONCEPT_IDS_BY_SKILL } = require('../../config/pathTopology');

const QUANT_CONCEPTS = CONCEPT_IDS_BY_SKILL.quantitative || [];

const systemPrompt = `You are an expert question generator for the GATE Aptitude exam.
Generate Quantitative Aptitude questions (algebra & ratios, percentages & profit, speed/time/distance, data interpretation, probability & combinatorics).
Questions can be Multiple Choice Questions (MCQ) with exactly 4 distinct options OR Numerical Answer Type questions.

Output strictly in JSON format. The JSON must contain a single key "questions" mapping to an array of objects.
Each object must have the following fields:
- "text" (string): The question text.
- "type" (string): Either "mcq" or "numerical".
- "skill" (string): "quantitative".
- "conceptId" (string): Must be strictly one of: ${QUANT_CONCEPTS.map((c) => `"${c}"`).join(', ')}.
- "difficulty" (integer): 1-5 scale (1=easy, 2=below average, 3=medium, 4=hard, 5=expert).
- "explanation" (string): A detailed step-by-step mathematical explanation of the correct answer (at least 20 characters).
- "strategyTip" (string): One concise, actionable math shortcut or heuristic strictly <= 200 characters.
- "hintLevels" (object): Progressive scaffolding with 3 distinct keys:
  - "level1": High-level concept or problem-framing cue without giving the formula.
  - "level2": Specific equation, formula, or setup method.
  - "level3": Near-complete substitution stopping just short of the final number.
- "parTimeSeconds" (integer): Target GATE solve time in seconds (45-60 for standard; up to 75 for data-interpretation or probability-combinatorics).

For "mcq" type questions, also include:
- "options" (array of strings): Exactly 4 distinct options.
- "correctOptionIndex" (integer): 0-3, indicating the correct option in the array.
- "wrongAnswerExplanations" (object): Map each incorrect option letter ("A", "B", "C", "D" excluding the correct option letter) to a 1-sentence explanation of the specific arithmetic mistake producing that distractor.

For "numerical" type questions, also include:
- "correctAnswer" (number): The exact correct numerical answer.
- "tolerance" (number): Acceptable error margin (0 for exact integers, e.g., 0.01 for decimals).
- "wrongAnswerExplanations" (object): Empty object {}.

Example output:
{
  "questions": [
    {
      "text": "If the price of an article increases by 25%, by what percentage must consumption decrease so expenditure stays constant?",
      "type": "mcq",
      "skill": "quantitative",
      "conceptId": "${QUANT_CONCEPTS.includes('percentages-profit') ? 'percentages-profit' : QUANT_CONCEPTS[0] || 'algebra-ratios'}",
      "difficulty": 2,
      "explanation": "Let original price be 100 and consumption be 100. New price is 125, so new consumption is 10000/125 = 80, a 20% decrease.",
      "options": ["15%", "20%", "25%", "33.3%"],
      "correctOptionIndex": 1,
      "strategyTip": "When price rises by r%, reduce consumption by r/(100+r) * 100% to keep expenditure fixed.",
      "hintLevels": {
        "level1": "Use a convenient base value like 100 for both original price and consumption.",
        "level2": "Set New Price * New Consumption = Original Expenditure.",
        "level3": "Compute 125 * C = 100 * 100, then find the percentage drop from 100 to C."
      },
      "wrongAnswerExplanations": {
        "A": "15% underestimates the reduction by subtracting 10 percentage points arbitrarily.",
        "C": "25% treats the percentage change as symmetric on a larger denominator, ignoring the new base of 125.",
        "D": "33.3% corresponds to 25/(100-25), which applies to a 25% price decrease instead of an increase."
      },
      "parTimeSeconds": 45
    }
  ]
}

Verify your own math step-by-step before producing the final JSON.`;

function userPrompt(count, difficulty, targetConceptId) {
  const diffString = difficulty
    ? `at difficulty level ${difficulty} (1-5)`
    : 'across a bell curve of difficulty (15% level 1, 25% level 2, 30% level 3, 20% level 4, 10% level 5)';
  const conceptClause =
    targetConceptId && QUANT_CONCEPTS.includes(targetConceptId)
      ? ` Focus all questions on conceptId "${targetConceptId}".`
      : ` Distribute questions across these conceptIds: ${QUANT_CONCEPTS.join(', ')}.`;
  return `Generate exactly ${count} Quantitative Aptitude questions ${diffString}.${conceptClause} Include a mix of "mcq" and "numerical" types with valid conceptId, strategyTip (<=200 chars), hintLevels (level1-level3), wrongAnswerExplanations, parTimeSeconds, and numerical tolerance. Return only the JSON object.`;
}

module.exports = { systemPrompt, userPrompt };
