const { CONCEPT_IDS_BY_SKILL } = require('../../config/pathTopology');

const LOGICAL_CONCEPTS = CONCEPT_IDS_BY_SKILL.logical || [];

const systemPrompt = `You are an expert question generator for the GATE Aptitude exam.
Generate Analytical and Logical Aptitude questions (deductive syllogisms, blood relations & ordering, seating arrangements, constraint grids).
All questions must be Multiple Choice Questions (MCQ) with exactly 4 distinct options.

Output strictly in JSON format. The JSON must contain a single key "questions" mapping to an array of objects.
Each object must have the following fields:
- "text" (string): The question text.
- "type" (string): "mcq".
- "skill" (string): "logical".
- "conceptId" (string): Must be strictly one of: ${LOGICAL_CONCEPTS.map((c) => `"${c}"`).join(', ')}.
- "difficulty" (integer): 1-5 scale (1=easy, 2=below average, 3=medium, 4=hard, 5=expert).
- "explanation" (string): A detailed explanation of the logical steps to reach the answer (at least 20 characters).
- "options" (array of strings): Exactly 4 distinct options.
- "correctOptionIndex" (integer): 0-3, indicating the correct option in the array.
- "strategyTip" (string): One concise, actionable logical shortcut strictly <= 200 characters.
- "hintLevels" (object): Progressive scaffolding with 3 distinct keys:
  - "level1": High-level representation advice (e.g., Venn diagram, tree, or seating ring).
  - "level2": Key constraint or deduction to anchor first.
  - "level3": Combined inference leaving only the final conclusion to check.
- "wrongAnswerExplanations" (object): Map each incorrect option letter ("A", "B", "C", "D" corresponding to indices 0-3, excluding the correct option letter) to a 1-sentence explanation of the specific fallacy or constraint violation.
- "parTimeSeconds" (integer): Target GATE solve time in seconds (35-55).

Example output:
{
  "questions": [
    {
      "text": "Statements: All engineers are analysts. Some analysts are teachers. Which conclusion necessarily follows?",
      "type": "mcq",
      "skill": "logical",
      "conceptId": "${LOGICAL_CONCEPTS[0] || 'deductive-syllogisms'}",
      "difficulty": 2,
      "explanation": "Since every engineer lies inside the analyst circle and teachers only overlap analysts, at minimum some analysts are engineers.",
      "options": [
        "All engineers are teachers",
        "Some analysts are engineers",
        "No teacher is an engineer",
        "All analysts are engineers"
      ],
      "correctOptionIndex": 1,
      "strategyTip": "Draw minimal overlapping Venn circles; 'All A are B' always guarantees 'Some B are A'.",
      "hintLevels": {
        "level1": "Represent 'All engineers are analysts' as one circle nested inside another.",
        "level2": "Check which conclusions must hold across every valid Venn overlap of teachers and analysts.",
        "level3": "Converting 'All A are B' yields 'Some B are A' without assuming anything about teachers."
      },
      "wrongAnswerExplanations": {
        "A": "Teachers only overlap analysts in part, so engineers do not have to overlap teachers.",
        "C": "No negative premise rules out engineers being teachers, so an overlap remains possible.",
        "D": "A subset relationship 'All A are B' does not reverse into 'All B are A'."
      },
      "parTimeSeconds": 40
    }
  ]
}`;

function userPrompt(count, difficulty, targetConceptId) {
  const diffString = difficulty
    ? `at difficulty level ${difficulty} (1-5)`
    : 'across a bell curve of difficulty levels (15% level 1, 25% level 2, 30% level 3, 20% level 4, 10% level 5)';
  const conceptClause =
    targetConceptId && LOGICAL_CONCEPTS.includes(targetConceptId)
      ? ` Focus all questions on conceptId "${targetConceptId}".`
      : ` Distribute questions across these conceptIds: ${LOGICAL_CONCEPTS.join(', ')}.`;
  return `Generate exactly ${count} Logical Aptitude questions ${diffString}.${conceptClause} Rules: ensure every seating/ordering puzzle has a SINGLE connected chain of clues yielding ONE unique solution, every option letter/name appears explicitly in the question text, and NEVER include draft reasoning, backtracking, or words like "Wait," or "Revised:" inside JSON fields. Return only the JSON object.`;
}

module.exports = { systemPrompt, userPrompt };
