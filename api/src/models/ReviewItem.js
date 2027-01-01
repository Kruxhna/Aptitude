const mongoose = require('mongoose');
const { Schema } = mongoose;

const REVIEW_REASONS = ['concept gap', 'calculation', 'misread', 'ran out of time', 'missed', 'saved'];

const reviewItemSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    itemId: { type: String, required: true },
    revision: { type: Number, required: true, default: 1 },
    lastSprintId: { type: String, required: true },
    lastQuestionId: { type: String, default: null },
    skill: { type: String, default: null },
    conceptId: { type: String, default: null },
    reason: { type: String, enum: [...REVIEW_REASONS, null], default: null },
    saved: { type: Boolean, default: false },
    reported: { type: Boolean, default: false },
    reportNote: { type: String, default: null },
    missed: { type: Boolean, default: false },
    retired: { type: Boolean, default: false },
    dueDay: { type: String, default: null },
    correctDays: [{ type: String }],
    snapshot: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

reviewItemSchema.index({ userId: 1, itemId: 1, revision: 1 }, { unique: true });
reviewItemSchema.index({ userId: 1, missed: 1, retired: 1, reported: 1, dueDay: 1 });
reviewItemSchema.index({ userId: 1, saved: 1 });

const ReviewItem = mongoose.model('ReviewItem', reviewItemSchema);

module.exports = ReviewItem;
module.exports.REVIEW_REASONS = REVIEW_REASONS;
