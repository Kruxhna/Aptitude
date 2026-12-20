const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { User, Question, GemTransaction } = require('../src/models');
const engineClient = require('../src/services/engineClient');
const battleEngine = require('../src/services/battleEngine');

jest.setTimeout(60_000);

function createMockSocket(id, userId) {
  return {
    id,
    userId: String(userId),
    joined: [],
    emitted: [],
    join(room) {
      this.joined.push(room);
    },
    emit(event, payload) {
      this.emitted.push({ event, payload });
    },
  };
}

function createMockIo() {
  const roomEvents = [];
  const io = {
    roomEvents,
    to(room) {
      return {
        emit(event, payload) {
          roomEvents.push({ room, event, payload });
        },
      };
    },
  };
  return io;
}

describe('BattleEngine: scoring, state, ratings, and reconnect', () => {
  let mongoServer;
  let mockIo;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 120_000);

  beforeEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    battleEngine.activeBattles.clear();
    battleEngine.matchmakingPool.clear();
    mockIo = createMockIo();
    battleEngine.setIoForTest(mockIo);
  });

  afterEach(async () => {
    for (const session of battleEngine.activeBattles.values()) {
      if (session.forfeitTimers) {
        for (const t of Object.values(session.forfeitTimers)) clearTimeout(t);
      }
    }
    battleEngine.activeBattles.clear();
    battleEngine.matchmakingPool.clear();
    for (const key in mongoose.connection.collections) {
      await mongoose.connection.collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  async function seedTwoUsers(elo1 = 1000, elo2 = 1000) {
    const u1 = await User.create({
      authId: `b_u1_${Math.random()}`,
      displayName: 'Alice',
      gems: 50,
      elo: { verbal: elo1, quantitative: elo1, logical: elo1, spatial: elo1 },
    });
    const u2 = await User.create({
      authId: `b_u2_${Math.random()}`,
      displayName: 'Bob',
      gems: 50,
      elo: { verbal: elo2, quantitative: elo2, logical: elo2, spatial: elo2 },
    });
    return { u1, u2 };
  }

  test('sanitizes clientQuestions (includes type/imagePath/imageOptions, hides answers) and uses scoreAnswer + per-player timing', async () => {
    const { u1, u2 } = await seedTwoUsers();
    const s1 = createMockSocket('sock_1', u1._id);
    const s2 = createMockSocket('sock_2', u2._id);

    const questions = await Question.insertMany([
      {
        text: 'MCQ Question',
        type: 'mcq',
        skill: 'verbal',
        difficulty: 1000,
        explanation: 'exp',
        options: ['Wrong', 'Right', 'Nope', 'Nah'],
        correctOptionIndex: 1,
        active: true,
      },
      {
        text: 'Numerical Question',
        type: 'numerical',
        skill: 'quantitative',
        difficulty: 1000,
        explanation: 'exp',
        correctAnswer: 12.5,
        tolerance: 0.5,
        active: true,
      },
      {
        text: 'Spatial Question',
        type: 'spatial',
        skill: 'spatial',
        difficulty: 1000,
        explanation: 'exp',
        imagePath: '/assets/spatial/q1_prompt.png',
        imageOptions: [
          '/assets/spatial/q1_a.png',
          '/assets/spatial/q1_b.png',
          '/assets/spatial/q1_c.png',
          '/assets/spatial/q1_d.png',
        ],
        correctImageIndex: 2,
        active: true,
      },
    ]);

    jest.spyOn(Question, 'aggregate').mockResolvedValue(questions);
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({ fallback: true });

    const session = await battleEngine.createBattleSession(
      { socketId: s1.id, socket: s1, userId: u1._id.toString(), displayName: 'Alice', elo: 1000, costume: 'DEFAULT' },
      { socketId: s2.id, socket: s2, userId: u2._id.toString(), displayName: 'Bob', elo: 1000, costume: 'DEFAULT' }
    );

    const matched = mockIo.roomEvents.find((e) => e.event === 'battle:matched');
    expect(matched).toBeDefined();
    for (const q of matched.payload.questions) {
      expect(q.type).toBeDefined();
      expect(q.correctAnswer).toBeUndefined();
      expect(q.correctOptionIndex).toBeUndefined();
      expect(q.correctImageIndex).toBeUndefined();
    }
    const spatialClientQ = matched.payload.questions.find((q) => q.type === 'spatial');
    expect(spatialClientQ.imagePath).toBe('/assets/spatial/q1_prompt.png');
    expect(spatialClientQ.imageOptions).toHaveLength(4);

    // Per-player start timestamps exist immediately
    expect(typeof session.p1.currentQuestionStartedAt).toBe('number');
    expect(typeof session.p2.currentQuestionStartedAt).toBe('number');

    const startP1 = session.p1.currentQuestionStartedAt;
    const startP2 = session.p2.currentQuestionStartedAt;

    // Out-of-order submit (index 1 before index 0) is rejected
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 1, answer: 12.5 });
    expect(session.p1.answers).toHaveLength(0);
    expect(session.p1.currentQuestionIndex).toBe(0);

    // Valid Q0 MCQ index answer scores correct and advances P1 (resets P1 timer, not P2)
    await new Promise((r) => setTimeout(r, 20));
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 0, answer: 1 });
    expect(session.p1.answers).toHaveLength(1);
    expect(session.p1.answers[0].isCorrect).toBe(true);
    expect(session.p1.score).toBeGreaterThan(0);
    expect(session.p1.currentQuestionIndex).toBe(1);
    expect(session.p1.currentQuestionStartedAt).toBeGreaterThan(startP1);
    expect(session.p2.currentQuestionStartedAt).toBe(startP2);

    // Duplicate answer for Q0 is ignored and does not increment score/progress
    const scoreAfterQ0 = session.p1.score;
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 0, answer: 1 });
    expect(session.p1.answers).toHaveLength(1);
    expect(session.p1.score).toBe(scoreAfterQ0);
    expect(session.p1.currentQuestionIndex).toBe(1);

    // Q1 numerical within tolerance and Q2 spatial image index both score correctly
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 1, answer: 13.0 });
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 2, answer: 2 });
    expect(session.p1.answers[1].isCorrect).toBe(true);
    expect(session.p1.answers[2].isCorrect).toBe(true);
  });

  test('concludeBattle is idempotent, clamps skill ratings to [400, 2400], and writes one win transaction', async () => {
    const { u1, u2 } = await seedTwoUsers(2395, 405);
    const s1 = createMockSocket('sock_hi', u1._id);
    const s2 = createMockSocket('sock_lo', u2._id);

    jest.spyOn(Question, 'aggregate').mockResolvedValue([]);
    jest.spyOn(engineClient, 'updateRating').mockRejectedValue(new Error('engine down'));

    const session = await battleEngine.createBattleSession(
      { socketId: s1.id, socket: s1, userId: u1._id.toString(), displayName: 'Alice', elo: 2395, costume: 'DEFAULT' },
      { socketId: s2.id, socket: s2, userId: u2._id.toString(), displayName: 'Bob', elo: 405, costume: 'DEFAULT' }
    );
    session.p1.score = 100;
    session.p2.score = 300; // Upset win by lower-rated Bob gives big delta (+32)

    await battleEngine.concludeBattle(session);
    await battleEngine.concludeBattle(session); // Second call must be a no-op

    const gameOvers = mockIo.roomEvents.filter((e) => e.event === 'battle:game_over');
    expect(gameOvers).toHaveLength(1);

    const refreshedU1 = await User.findById(u1._id);
    const refreshedU2 = await User.findById(u2._id);
    for (const skill of ['verbal', 'quantitative', 'logical', 'spatial']) {
      expect(refreshedU1.elo[skill]).toBeGreaterThanOrEqual(400);
      expect(refreshedU1.elo[skill]).toBeLessThanOrEqual(2400);
      expect(refreshedU2.elo[skill]).toBeGreaterThanOrEqual(400);
      expect(refreshedU2.elo[skill]).toBeLessThanOrEqual(2400);
    }

    expect(await GemTransaction.countDocuments({ refId: session.battleId, reason: 'BATTLE_WIN' })).toBe(1);
    expect(refreshedU2.battleStats.wins).toBe(1);
    expect(refreshedU1.battleStats.losses).toBe(1);
  });

  test('disconnect starts 15s grace timer, battle:rejoin restores room & rejects stale socket, and timeout forfeits once', async () => {
    const { u1, u2 } = await seedTwoUsers();
    const s1 = createMockSocket('sock_orig_1', u1._id);
    const s2 = createMockSocket('sock_orig_2', u2._id);

    jest.spyOn(Question, 'aggregate').mockResolvedValue([]);
    jest.spyOn(engineClient, 'updateRating').mockResolvedValue({ fallback: true });

    const session = await battleEngine.createBattleSession(
      { socketId: s1.id, socket: s1, userId: u1._id.toString(), displayName: 'Alice', elo: 1000, costume: 'DEFAULT' },
      { socketId: s2.id, socket: s2, userId: u2._id.toString(), displayName: 'Bob', elo: 1000, costume: 'DEFAULT' }
    );

    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });

    // P1 disconnects -> timer started
    battleEngine.handleDisconnect(s1);
    expect(session.p1.connected).toBe(false);
    expect(mockIo.roomEvents.some((e) => e.event === 'battle:player_disconnected')).toBe(true);

    // P1 rejoins within 15s with a brand-new socket
    jest.advanceTimersByTime(5000);
    const s1New = createMockSocket('sock_rejoin_1', u1._id);
    battleEngine.handleRejoin(s1New, { battleId: session.battleId });

    expect(session.p1.connected).toBe(true);
    expect(session.p1.socketId).toBe('sock_rejoin_1');
    expect(s1New.joined).toContain(session.battleId);
    const stateEvt = s1New.emitted.find((e) => e.event === 'battle:state');
    expect(stateEvt).toBeDefined();
    expect(stateEvt.payload.battleId).toBe(session.battleId);

    // Advancing past original 15s must NOT forfeit because rejoin cancelled the timer
    jest.advanceTimersByTime(15000);
    expect(session.status).toBe('ACTIVE');
    expect(mockIo.roomEvents.filter((e) => e.event === 'battle:game_over')).toHaveLength(0);

    // Stale old socket cannot submit answers after replacement
    await battleEngine.handleAnswerSubmit(s1, { battleId: session.battleId, questionIndex: 0, answer: '45' });
    expect(session.p1.answers).toHaveLength(0);

    // Second disconnect without rejoin forfeits cleanly after exactly 15s
    battleEngine.handleDisconnect(s1New);
    jest.advanceTimersByTime(15000);
    jest.useRealTimers();
    await new Promise((r) => setTimeout(r, 150));

    expect(mockIo.roomEvents.filter((e) => e.event === 'battle:game_over')).toHaveLength(1);
    expect(battleEngine.activeBattles.has(session.battleId)).toBe(false);
  });

  test('opted-out users cannot join battle matchmaking', async () => {
    const user = await User.create({
      authId: 'b_optout',
      displayName: 'OptOut',
      socialOptOut: { battles: true },
    });
    const sock = createMockSocket('sock_optout', user._id);
    await battleEngine.handleJoinQueue(sock);
    expect(battleEngine.matchmakingPool.size).toBe(0);
    expect(sock.emitted.some((e) => e.event === 'battle:error')).toBe(true);
  });
});
