const battleEngine = require('../src/services/battleEngine');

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

describe('BattleEngine reconnect semantics', () => {
  beforeEach(() => {
    jest.useRealTimers();
    battleEngine.activeBattles.clear();
    battleEngine.matchmakingPool.clear();
    battleEngine.setIoForTest({
      to: () => ({ emit: jest.fn() }),
    });
  });

  afterEach(() => {
    for (const session of battleEngine.activeBattles.values()) {
      for (const t of Object.values(session.forfeitTimers || {})) clearTimeout(t);
    }
    battleEngine.activeBattles.clear();
  });

  test('rejects battle:rejoin from a non-participant user', async () => {
    const s1 = createMockSocket('s1', 'u1');
    const s2 = createMockSocket('s2', 'u2');
    const intruder = createMockSocket('s3', 'u3');

    const session = await battleEngine.createBattleSession(
      { socketId: s1.id, socket: s1, userId: 'u1', displayName: 'Alice', elo: 1000, costume: 'DEFAULT' },
      { socketId: s2.id, socket: s2, userId: 'u2', displayName: 'Bob', elo: 1000, costume: 'DEFAULT' }
    );

    const ok = battleEngine.handleRejoin(intruder, { battleId: session.battleId });
    expect(ok).toBe(false);
    expect(intruder.emitted.some((e) => e.event === 'battle:error' && e.payload.code === 'FORBIDDEN')).toBe(true);
  });

  test('returns BATTLE_NOT_FOUND when no active battle exists', () => {
    const sock = createMockSocket('s1', 'u1');
    const ok = battleEngine.handleRejoin(sock, { battleId: 'missing_battle' });
    expect(ok).toBe(false);
    expect(sock.emitted.some((e) => e.event === 'battle:error' && e.payload.code === 'BATTLE_NOT_FOUND')).toBe(true);
  });
});
