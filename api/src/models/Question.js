const mongoose = require('mongoose');
const { Schema } = mongoose;

const questionSchema = new Schema(
  {
    text: { type: String, required: true },
    type: { type: String, enum: ['mcq', 'numerical', 'spatial'], required: true },
    skill: { type: String, enum: ['verbal', 'quantitative', 'logical', 'spatial'], required: true },
    difficulty: { type: Number, default: 1000 },
    explanation: { type: String, required: true },
    active: { type: Boolean, default: true },
    contentHash: { type: String, unique: true, sparse: true },
    itemId: { type: String, index: true },
    revision: { type: Number, default: 1, min: 1 },
    source: { type: String },
    reviewedAt: { type: Date },

    // MCQ specific
    options: [{ type: String }],
    correctOptionIndex: { type: Number },

    // Numerical specific
    correctAnswer: { type: Number },
    tolerance: { type: Number, default: 0 },

    // Spatial specific
    imagePath: { type: String },
    imageOptions: [{ type: String }],
    correctImageIndex: { type: Number },
    visualHash: { type: String, index: true },

    // Stats
    timesAnswered: { type: Number, default: 0 },
    timesCorrect: { type: Number, default: 0 },

    // ── Learn mode scaffolding ───────────────────────────────────
    // Strategy tip shown before question in Learn mode
    strategyTip: { type: String, maxlength: 200 },
    tipDuration: { type: Number, default: 3 }, // seconds to auto-dismiss
    tipAnimation: {
      type: String,
      enum: ['slideUp', 'fadeIn', 'springIn'],
      default: 'springIn',
    },

    // Per-option wrong-answer explanations: { "A": "reason...", "B": "reason..." }
    wrongAnswerExplanations: { type: Map, of: String },

    // Progressive hints (3 levels, each more revealing than the last)
    hintLevels: {
      level1: { type: String },
      level2: { type: String },
      level3: { type: String },
    },

    // Reference to the MicroLesson concept / path topic this question belongs to
    conceptId: { type: String, index: true },
    topic: { type: String, index: true },

    // Par time for speed bonus calculation (overrides hardcoded 30s in engine)
    parTimeSeconds: { type: Number, default: 30, min: 10, max: 180 },
  },
  {
    timestamps: true,
  }
);

// Compound index for querying active questions of a specific skill and difficulty (ESR rule)
questionSchema.index({ skill: 1, active: 1, difficulty: 1 });

// Secondary index for type-filtered queries
questionSchema.index({ type: 1, skill: 1 });

// Compound index for path-node skill + conceptId lookup
questionSchema.index({ skill: 1, conceptId: 1 });

// Compound index for adaptive ELO window queries scoped by skill + conceptId
questionSchema.index({ skill: 1, conceptId: 1, difficulty: 1 });

// Unique revision tracking per curated item (partial so legacy items without string itemId coexist)
questionSchema.index(
  { itemId: 1, revision: 1 },
  { unique: true, partialFilterExpression: { itemId: { $type: 'string' } } }
);

const Question = mongoose.model('Question', questionSchema);

module.exports = Question;
