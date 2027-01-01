require('dotenv').config();
const mongoose = require('mongoose');
const { Question, User, QuizSession } = require('../models');
const { MOCK_USER_ID } = require('../middleware/mockUser');
const { computeContentHash } = require('./batch-seed');

const uri = process.env.LOCAL_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/aptitude';

function buildSeedQuestions() {
  const questions = [];

  for (let i = 1; i <= 5; i++) {
    questions.push({
      text: `Verbal Question ${i}: What is the synonym of 'Aptitude'?`,
      type: 'mcq',
      skill: 'verbal',
      difficulty: 1000,
      explanation: 'Aptitude means a natural ability to do something, similar to talent.',
      active: true,
      options: ['Inability', 'Talent', 'Clumsiness', 'Apathy'],
      correctOptionIndex: 1,
    });
  }

  for (let i = 1; i <= 5; i++) {
    questions.push({
      text: `Quantitative Question ${i}: If 2x + 5 = 15, what is x?`,
      type: 'numerical',
      skill: 'quantitative',
      difficulty: 1000,
      explanation: '2x = 10 -> x = 5.',
      active: true,
      correctAnswer: 5,
      tolerance: 0,
    });
  }

  for (let i = 1; i <= 5; i++) {
    questions.push({
      text: `Logical Question ${i}: If all bloops are razzies and all razzies are lazzies, are all bloops lazzies?`,
      type: 'mcq',
      skill: 'logical',
      difficulty: 1000,
      explanation: 'By transitive property, yes.',
      active: true,
      options: ['Yes', 'No', 'Cannot be determined', 'Sometimes'],
      correctOptionIndex: 0,
    });
  }

  for (let i = 1; i <= 5; i++) {
    questions.push({
      text: `Spatial Question ${i}: Which figure completes the series? (Placeholder)`,
      type: 'spatial',
      skill: 'spatial',
      difficulty: 1000,
      explanation: 'Follow the pattern of rotation.',
      active: true,
      imagePath: `/assets/spatial/q${i}.png`,
      imageOptions: [
        `/assets/spatial/q${i}_opt1.png`,
        `/assets/spatial/q${i}_opt2.png`,
        `/assets/spatial/q${i}_opt3.png`,
        `/assets/spatial/q${i}_opt4.png`,
      ],
      correctImageIndex: 0,
    });
  }

  return questions.map((q) => ({
    ...q,
    contentHash: computeContentHash(q),
  }));
}

async function seed(options = {}) {
  const isReset =
    typeof options.reset === 'boolean' ? options.reset : process.argv.includes('--reset');
  const shouldManageConnection = mongoose.connection.readyState === 0;

  try {
    if (shouldManageConnection) {
      await mongoose.connect(uri);
      console.log(`Connected to MongoDB at ${uri}`);
    }

    require('./personal-database').refusePersonalDatabase();
    if (isReset) {
      console.log('[seed] --reset flag detected: wiping collections');
      await Promise.all([
        User.deleteMany({}),
        Question.deleteMany({}),
        QuizSession.deleteMany({}),
      ]);
    } else {
      console.log('[seed] Idempotent upsert mode');
    }

    // Idempotent upsert for mock user — $setOnInsert protects live XP/ELO/streaks/pathProgress
    const mockUserObjectId = new mongoose.Types.ObjectId(MOCK_USER_ID);
    await User.updateOne(
      { _id: mockUserObjectId },
      {
        $setOnInsert: {
          _id: mockUserObjectId,
          authId: 'mock-auth-id-001',
          displayName: 'Test User',
          xpTotal: 250,
          gems: 100,
          elo: {
            verbal: 1000,
            quantitative: 1000,
            logical: 1000,
            spatial: 1000,
          },
          streak: {
            current: 3,
            freezesAvailable: 1,
            lastCompletedUTCDate: new Date().toISOString().split('T')[0],
          },
          pathProgress: [],
          mascot: {
            activeCostume: 'DEFAULT',
            unlockedCostumes: ['DEFAULT'],
          },
          onboardingCompleted: true,
          placementCompleted: true,
        },
      },
      { upsert: true }
    );

    const questions = buildSeedQuestions();
    const bulkOps = questions.map((q) => ({
      updateOne: {
        filter: { contentHash: q.contentHash },
        update: { $set: q },
        upsert: true,
      },
    }));
    await Question.bulkWrite(bulkOps);

    console.log(`[seed] Completed (${questions.length} seed questions ensured).`);

    if (shouldManageConnection) {
      await mongoose.disconnect();
    }
    if (require.main === module) {
      process.exit(0);
    }
  } catch (error) {
    console.error('Error seeding database:', error);
    if (shouldManageConnection && mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
    if (require.main === module) {
      process.exit(1);
    }
    throw error;
  }
}

if (require.main === module) {
  seed();
}

module.exports = {
  seed,
  buildSeedQuestions,
};
