/**
 * Helper to score user answers strictly based on question type.
 *
 * MCQ: Match option index (0-3).
 * Numerical: Match numeric value within question.tolerance (default 0).
 * Spatial: Match image option index (0-3).
 *
 * @param {Object} question - The question document from DB
 * @param {string|number} userAnswer - The user's submitted answer
 * @returns {Object} { correct: boolean, correctAnswer: any }
 */
function scoreAnswer(question, userAnswer) {
  if (!question || !question.type) {
    return { correct: false, correctAnswer: null };
  }

  let correct = false;
  let correctAnswer = null;

  switch (question.type) {
    case 'mcq':
      correctAnswer = question.correctOptionIndex;
      if (userAnswer !== null && userAnswer !== undefined && userAnswer !== '') {
        const userIndex = parseInt(userAnswer, 10);
        correct = !isNaN(userIndex) && userIndex === question.correctOptionIndex;
      }
      break;

    case 'numerical': {
      correctAnswer = question.correctAnswer;
      const isValidType =
        typeof userAnswer === 'number' ||
        (typeof userAnswer === 'string' && userAnswer.trim() !== '');
      if (isValidType) {
        const userNum = typeof userAnswer === 'number' ? userAnswer : Number(userAnswer);
        const expectedNum =
          typeof question.correctAnswer === 'number'
            ? question.correctAnswer
            : typeof question.correctAnswer === 'string' && question.correctAnswer.trim() !== ''
              ? Number(question.correctAnswer)
              : NaN;
        const tol =
          typeof question.tolerance === 'number' &&
          Number.isFinite(question.tolerance) &&
          question.tolerance >= 0
            ? question.tolerance
            : 0;
        const epsilon = tol > 0 ? 1e-9 : 0;
        correct =
          Number.isFinite(userNum) &&
          Number.isFinite(expectedNum) &&
          Math.abs(userNum - expectedNum) <= tol + epsilon;
      }
      break;
    }

    case 'spatial':
      correctAnswer = question.correctImageIndex;
      if (userAnswer !== null && userAnswer !== undefined && userAnswer !== '') {
        const userIndex = parseInt(userAnswer, 10);
        correct = !isNaN(userIndex) && userIndex === question.correctImageIndex;
      }
      break;

    default:
      break;
  }

  return { correct, correctAnswer };
}

module.exports = { scoreAnswer };
