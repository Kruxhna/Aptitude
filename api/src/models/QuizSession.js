const mongoose = require('mongoose');
const { Schema } = mongoose;

const quizSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sprintId: { type: String },
    requestHash: { type: String },
    sprintType: { type: String, enum: ['quick', 'standard', 'deep'], required: true },
    mode: { type: String, enum: ['learn', 'test', 'battle'], default: 'test' },
    nodeId: { type: String, default: null },
    rated: { type: Boolean, default: false },
    timezone: { type: String, default: 'UTC' },
    studyDay: { type: String },
    receipt: { type: Schema.Types.Mixed },
    pendingEffects: [{ type: String }],
    effectsCompletedAt: { type: Date, default: null },

    responses: [
      {
        questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },
        answer: Schema.Types.Mixed,
        correct: { type: Boolean, required: true },
        timeMs: { type: Number, required: true },
        activeMs: { type: Number },
        skill: { type: String },
        conceptId: { type: String, default: null },
        itemId: { type: String },
        revision: { type: Number },
        type: { type: String },
        prompt: { type: String },
        options: [{ type: String }],
        imagePath: { type: String, default: null },
        imageOptions: [{ type: String }],
        correctAnswer: Schema.Types.Mixed,
        explanation: { type: String },
        strategyTip: { type: String, default: null },
        wrongAnswerExplanations: { type: Schema.Types.Mixed },
      }
    ],
    
    accuracy: { type: Number },
    totalTimeMs: { type: Number },
    xpEarned: { type: Number },
    
    // ELO snapshot after session completion (D-08)
    ratingsAfter: {
      verbal: { type: Number },
      quantitative: { type: Number },
      logical: { type: Number },
      spatial: { type: Number },
    },
    
    completedAt: { type: Date, default: Date.now },
  },
  {
    timestamps: true, // adds createdAt and updatedAt
  }
);

quizSessionSchema.index({ userId: 1, completedAt: -1 });
quizSessionSchema.index(
  { userId: 1, sprintId: 1 },
  { unique: true, partialFilterExpression: { sprintId: { $type: 'string' } } }
);

const QuizSession = mongoose.model('QuizSession', quizSessionSchema);

module.exports = QuizSession;
