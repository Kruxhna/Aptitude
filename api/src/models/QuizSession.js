const mongoose = require('mongoose');
const { Schema } = mongoose;

const quizSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sprintId: String,
    submission: String,
    receipt: Schema.Types.Mixed,
    effectsPending: { type: Boolean, default: false },
    rated: Boolean,
    isReview: Boolean,
    studyDay: String,
    timezone: String,
    sprintType: { type: String, enum: ['quick', 'standard', 'deep'], required: true },
    mode: { type: String, enum: ['learn', 'test', 'battle', 'mock'], default: 'test' },
    nodeId: { type: String, default: null },

    responses: [
      {
        questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },
        answer: Schema.Types.Mixed,
        activeMs: Number,
        skill: String,
        conceptId: String,
        itemId: String,
        revision: Number,
        correct: { type: Boolean, required: true },
        timeMs: { type: Number, required: true },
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

quizSessionSchema.index({ userId: 1, sprintId: 1 }, {
  unique: true, partialFilterExpression: { sprintId: { $type: 'string' } },
});
quizSessionSchema.index({ effectsPending: 1 }, { partialFilterExpression: { effectsPending: true } });

const QuizSession = mongoose.model('QuizSession', quizSessionSchema);

module.exports = QuizSession;
