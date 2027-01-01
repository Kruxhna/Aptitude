const mongoose = require('mongoose');
const { Schema } = mongoose;

const LEAGUE_TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Titan'];

const userSchema = new Schema({
  authId: { type: String, required: true, unique: true, index: true },
  email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
  passwordHash: { type: String, select: false },
  refreshTokens: [{
    tokenHash: { type: String, required: true },
    familyId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  }],
  displayName: { type: String, required: true, trim: true, maxlength: 50 },
  xpTotal: { type: Number, default: 0 },
  gems: { type: Number, default: 100, min: 0 },
  
  // ── Generalized Inventory & Active Boosts ──
  inventory: { type: [{
    itemId: { type: String, required: true },
    quantity: { type: Number, default: 1 },
  }], default: [] },
  activeBoosts: { type: [{
    boostType: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    multiplier: { type: Number, default: 2.0 },
  }], default: [] },

  // ── User Timezone & Push Notifications ──
  timezone: { type: String, trim: true, default: 'UTC' },
  pushTokens: [{ type: String }],

  elo: {
    verbal: { type: Number, default: 1000 },
    quantitative: { type: Number, default: 1000 },
    logical: { type: Number, default: 1000 },
    spatial: { type: Number, default: 1000 },
  },
  streak: {
    current: { type: Number, default: 0 },
    freezesAvailable: { type: Number, default: 1 },
    lastCompletedUTCDate: { type: String, default: null }, // "YYYY-MM-DD"
    lastStudyDay: { type: String, default: null }, // local "YYYY-MM-DD"
  },

  // ── Achievements ──
  achievements: { type: [{
    id: { type: String, required: true },
    unlockedAt: { type: Date, default: Date.now },
    title: { type: String },
    description: { type: String },
    icon: { type: String },
    gemReward: { type: Number, default: 0 },
  }], default: [] },

  // ── League system ──
  currentLeague: {
    type: String,
    enum: LEAGUE_TIERS,
    default: 'Bronze',
  },
  weeklyXP: { type: Number, default: 0, index: true },
  leagueHistory: [{
    league: { type: String, enum: LEAGUE_TIERS },
    weekStart: Date,
    weekEnd: Date,
  }],
  // ── Social opt-out flags (all default false = opted IN) ──
  socialOptOut: {
    friendLeaderboard: { type: Boolean, default: false },
    battles: { type: Boolean, default: false },
    clubVisibility: { type: Boolean, default: false },
  },
  // ── Battle stats ──
  battleStats: {
    wins: { type: Number, default: 0 },
    losses: { type: Number, default: 0 },
    draws: { type: Number, default: 0 },
    totalBattles: { type: Number, default: 0 },
  },
  // ── Club membership ──
  clubId: { type: Schema.Types.ObjectId, ref: 'Club', default: null },
  // Onboarding state
  onboardingCompleted: { type: Boolean, default: false },
  placementCompleted: { type: Boolean, default: false },
  dailyGoal: { type: Number, enum: [10, 20, 30], default: 20 },
  dailyXPTarget: { type: Number, default: 50 },
  goalSetAt: { type: Date, default: null },
  // User preferences (synced from client)
  preferences: {
    hapticsEnabled: { type: Boolean, default: true },
    soundEnabled: { type: Boolean, default: true },
    soundVolume: { type: Number, default: 70, min: 0, max: 100 },
  },
  // ── Path / DAG Progress ──
  pathProgress: [{
    nodeId: { type: String, required: true },
    state: { type: String, enum: ['COMPLETED', 'PERFECT', 'REVIEW'], default: 'COMPLETED' },
    accuracy: { type: Number, default: 1.0 },
    completedAt: { type: Date, default: Date.now },
    timesCompleted: { type: Number, default: 1 },
  }],
  // ── Mascot Cosmetics ──
  mascot: {
    activeCostume: { type: String, default: 'DEFAULT' },
    unlockedCostumes: { type: [String], default: ['DEFAULT'] },
  },
  lastActiveAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});

userSchema.index({ currentLeague: 1, weeklyXP: -1 });
userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.refreshTokens;
    return ret;
  },
});

const User = mongoose.model('User', userSchema);

module.exports = User;
module.exports.LEAGUE_TIERS = LEAGUE_TIERS;
