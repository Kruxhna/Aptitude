const { CONCEPT_IDS_BY_SKILL } = require('../../config/pathTopology');

const VERBAL_CONCEPTS = CONCEPT_IDS_BY_SKILL.verbal || [];

const systemPrompt = `You are an expert question generator for the GATE Aptitude exam.
Generate Verbal Aptitude questions (synonyms, antonyms, grammar & error spotting, reading comprehension, and sentence completion).
All questions must be Multiple Choice Questions (MCQ) with exactly 4 distinct options.

Output strictly in JSON format. The JSON must contain a single key "questions" mapping to an array of objects.
Each object must have the following fields:
- "text" (string): The question text (include passage text for reading-comprehension).
- "type" (string): "mcq".
- "skill" (string): "verbal".
- "conceptId" (string): Must be strictly one of: ${VERBAL_CONCEPTS.map((c) => `"${c}"`).join(', ')}.
- "difficulty" (integer): 1-5 scale (1=easy, 2=below average, 3=medium, 4=hard, 5=expert).
- "explanation" (string): A detailed explanation of the correct answer (at least 20 characters).
- "options" (array of strings): Exactly 4 distinct options.
- "correctOptionIndex" (integer): 0-3, indicating the correct option in the array.
- "strategyTip" (string): One concise, actionable solving shortcut strictly <= 200 characters.
- "hintLevels" (object): Progressive scaffolding with 3 distinct keys:
  - "level1": High-level concept or framing cue without revealing the answer.
  - "level2": Specific elimination cue or grammar/context rule.
  - "level3": Near-complete reasoning step stopping just short of the final choice.
- "wrongAnswerExplanations" (object): Map each incorrect option letter ("A", "B", "C", "D" corresponding to indices 0-3, excluding the correct option letter) to a 1-sentence explanation of why that choice is wrong.
- "parTimeSeconds" (integer): Target GATE solve time in seconds (20-35 for vocabulary/grammar; up to 45 for reading-comprehension).

Example output:
{
  "questions": [
    {
      "text": "Choose the word most nearly opposite in meaning to EPHEMERAL.",
      "type": "mcq",
      "skill": "verbal",
      "conceptId": "${VERBAL_CONCEPTS[0] || 'vocabulary-synonyms'}",
      "difficulty": 2,
      "explanation": "Ephemeral means short-lived or transitory, so its exact antonym is permanent or enduring.",
      "options": ["Fleeting", "Momentary", "Permanent", "Fragile"],
      "correctOptionIndex": 2,
      "strategyTip": "Break down roots: 'epi' (upon) + 'hemera' (day) signals something lasting only a brief time.",
      "hintLevels": {
        "level1": "Identify whether the question asks for a synonym or an antonym first.",
        "level2": "Eliminate words that also mean brief or temporary.",
        "level3": "Three options describe short duration; choose the one expressing permanence."
      },
      "wrongAnswerExplanations": {
        "A": "Fleeting means short-lived, which is a synonym of ephemeral rather than an opposite.",
        "B": "Momentary means lasting a brief moment, matching ephemeral instead of contrasting it.",
        "D": "Fragile means easily broken, which relates to strength rather than duration."
      },
      "parTimeSeconds": 25
    }
  ]
}`;

function userPrompt(count, difficulty, targetConceptId) {
  const diffString = difficulty
    ? `at difficulty level ${difficulty} (1-5)`
    : 'across a bell curve of difficulty levels (15% level 1, 25% level 2, 30% level 3, 20% level 4, 10% level 5)';
  const conceptClause =
    targetConceptId && VERBAL_CONCEPTS.includes(targetConceptId)
      ? ` Focus all questions on conceptId "${targetConceptId}".`
      : ` Distribute questions across these conceptIds: ${VERBAL_CONCEPTS.join(', ')}.`;
  return `Generate exactly ${count} Verbal Aptitude questions ${diffString}.${conceptClause} Include valid conceptId, strategyTip (<=200 chars), hintLevels (level1-level3), wrongAnswerExplanations (all 3 wrong option letters), and parTimeSeconds. Return only the JSON object.`;
}

module.exports = { systemPrompt, userPrompt };
