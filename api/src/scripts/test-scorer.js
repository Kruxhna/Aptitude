const { scoreAnswer } = require('../utils/scorer');

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion Failed: ${message}`);
  }
  console.log(`PASS: ${message}`);
}

try {
  console.log('Running Scorer tests...');

  // 1. MCQ Test
  const mcqQuestion = { type: 'mcq', correctOptionIndex: 2 };
  assert(scoreAnswer(mcqQuestion, 2).correct === true, 'MCQ matching integer');
  assert(scoreAnswer(mcqQuestion, '2').correct === true, 'MCQ matching string index');
  assert(scoreAnswer(mcqQuestion, 1).correct === false, 'MCQ incorrect integer');
  assert(scoreAnswer(mcqQuestion, 'abc').correct === false, 'MCQ invalid string');

  // 2. Numerical Exact Test
  const numQuestion = { type: 'numerical', correctAnswer: 42 };
  assert(scoreAnswer(numQuestion, 42).correct === true, 'Numerical matching integer');
  assert(scoreAnswer(numQuestion, '42').correct === true, 'Numerical matching string number');
  assert(scoreAnswer(numQuestion, 42.0).correct === true, 'Numerical matching float');
  assert(scoreAnswer(numQuestion, 43).correct === false, 'Numerical incorrect value');
  assert(scoreAnswer(numQuestion, 'abc').correct === false, 'Numerical invalid string');

  // 3. Numerical Tolerance & Boundary Edge Cases
  const tolQuestion = { type: 'numerical', correctAnswer: 3.14, tolerance: 0.01 };
  assert(scoreAnswer(tolQuestion, 3.145).correct === true, 'Numerical within positive tolerance');
  assert(scoreAnswer(tolQuestion, 3.135).correct === true, 'Numerical within negative tolerance');
  assert(scoreAnswer(tolQuestion, '3.149').correct === true, 'Numerical string within tolerance');
  assert(scoreAnswer(tolQuestion, 3.151).correct === false, 'Numerical outside tolerance rejected');

  const fpBoundaryQuestion = { type: 'numerical', correctAnswer: 1.02, tolerance: 0.01 };
  assert(scoreAnswer(fpBoundaryQuestion, 1.03).correct === true, 'Floating-point boundary upper (1.03)');
  assert(scoreAnswer(fpBoundaryQuestion, 1.01).correct === true, 'Floating-point boundary lower (1.01)');
  assert(scoreAnswer(fpBoundaryQuestion, 1.031).correct === false, 'Beyond float boundary rejected (1.031)');

  const zeroQuestion = { type: 'numerical', correctAnswer: 0, tolerance: 0 };
  assert(scoreAnswer(zeroQuestion, '').correct === false, 'Blank string rejected for zero answer');
  assert(scoreAnswer(zeroQuestion, '   ').correct === false, 'Whitespace rejected for zero answer');
  assert(scoreAnswer(zeroQuestion, Infinity).correct === false, 'Non-finite Infinity rejected');
  assert(scoreAnswer(zeroQuestion, 0).correct === true, 'Exact zero accepted');

  // 4. Spatial Test
  const spatialQuestion = { type: 'spatial', correctImageIndex: 1 };
  assert(scoreAnswer(spatialQuestion, 1).correct === true, 'Spatial matching integer');
  assert(scoreAnswer(spatialQuestion, '1').correct === true, 'Spatial matching string index');
  assert(scoreAnswer(spatialQuestion, 3).correct === false, 'Spatial incorrect index');

  console.log('All Scorer tests passed!');
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
