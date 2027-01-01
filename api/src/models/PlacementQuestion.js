const mongoose = require('mongoose');
const { Schema } = mongoose;

const placementQuestionSchema = new Schema({
  itemId: String,
  revision: Number,
  source: String,
  reviewedAt: Date,
  explanation: String,
  active: { type: Boolean, default: true },
  skill: {
    type: String,
    required: true,
    enum: ['verbal', 'quantitative', 'logical', 'spatial', 'mixed'],
  },
  prompt: { type: String, required: true },
  options: [{ type: String, required: true }],
  correctIndex: { type: Number, required: true, min: 0, max: 3 },
  difficulty: { type: Number, default: 5 }, // Medium difficulty (1-10 scale)
  isPlacement: { type: Boolean, default: true },
});

placementQuestionSchema.index({ itemId: 1, revision: 1 }, {
  unique: true, partialFilterExpression: { itemId: { $type: 'string' } },
});

const PlacementQuestion = mongoose.model('PlacementQuestion', placementQuestionSchema);

module.exports = PlacementQuestion;
