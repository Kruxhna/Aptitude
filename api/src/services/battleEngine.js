const { Server } = require('socket.io');
const mongoose = require('mongoose');
const { User, Question, GemTransaction } = require('../models');
const engineClient = require('./engineClient');
const { enqueueJob, JOB_TYPES } = require('../config/queue');
const { scoreAnswer } = require('../utils/scorer');
const { verifyAccessToken } = require('../config/auth');

const activeBattles = new Map();
const matchmakingPool = new Map();

const MATCHMAKING_INTERVAL_MS = 2000;
const FORFEIT_TIMEOUT_MS = 15000; // 15s grace period on disconnect
const ELO_MIN = 400;
const ELO_MAX = 2400;
const BATTLE_WIN_GEMS = 25;
const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];

const FALLBACK_QUESTIONS = [
  {
    _id: 'bq1',
    type: 'mcq',
    text: 'What is 15% of 300?',
    options: ['35', '45', '50', '55'],
    correctOptionIndex: 1,
    skill: 'quantitative',
    parTimeSeconds: 30,
  },
  {
    _id: 'bq2',
    type: 'mcq',
    text: 'Find the odd one out: Apple, Orange, Banana, Carrot',
    options: ['Apple', 'Orange', 'Banana', 'Carrot'],
    correctOptionIndex: 3,
    skill: 'verbal',
    parTimeSeconds: 20,
  },
  {
    _id: 'bq3',
    type: 'mcq',
    text: 'If A=1, B=2, C=3, what is CAB?',
    options: ['312', '321', '123', '213'],
    correctOptionIndex: 0,
    skill: 'logical',
    parTimeSeconds: 20,
  },
];

let ioInstance = null;
let matchmakingInterval = null;

function clampElo(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1000;
  return Math.max(ELO_MIN, Math.min(ELO_MAX, Math.round(num)));
}

function sanitizeClientQuestions(questions = []) {
  return questions.map((q) => ({
    _id: q._id,
    id: q._id,
    type: q.type || 'mcq',
    text: q.text,
    options: q.options,
    imagePath: q.imagePath || undefined,
    imageOptions: q.imageOptions || undefined,
    skill: q.skill,
    parTimeSeconds: q.parTimeSeconds || 30,
  }));
}

function setIoForTest(io) {
  ioInstance = io;
}

function initBattleEngine(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin:
        process.env.NODE_ENV === 'production'
          ? (process.env.CORS_ORIGINS || '').split(',').map((v) => v.trim()).filter(Boolean)
          : true,
      methods: ['GET', 'POST'],
    },
    pingInterval: 10000,
    pingTimeout: 5000,
  });

  ioInstance.use((socket, next) => {
    if (process.env.DEV_MOCK_AUTH === 'true' && process.env.NODE_ENV !== 'production') {
      socket.userId = process.env.MOCK_USER_ID || '000000000000000000000001';
      return next();
    }
    try {
      const claims = verifyAccessToken(socket.handshake.auth?.token || '');
      socket.userId = claims.sub;
      return next();
    } catch (_) {
      return next(new Error('Unauthorized'));
    }
  });

  ioInstance.on('connection', (socket) => {
    socket.on('battle:join_queue', async (data) => {
      await handleJoinQueue(socket, data);
    });

    socket.on('battle:leave_queue', () => {
      handleLeaveQueue(socket);
    });

    socket.on('battle:submit_answer', async (data) => {
      await handleAnswerSubmit(socket, data);
    });

    socket.on('battle:rejoin', (data) => {
      handleRejoin(socket, data);
    });

    socket.on('disconnect', () => {
      handleDisconnect(socket);
    });
  });

  if (matchmakingInterval) clearInterval(matchmakingInterval);
  matchmakingInterval = setInterval(processMatchmaking, MATCHMAKING_INTERVAL_MS);
  if (matchmakingInterval.unref) matchmakingInterval.unref();
  console.log('✓ BattleEngine: Real-time 1v1 Socket.IO server initialized');
}

async function handleJoinQueue(socket) {
  const userId = socket.userId;
  if (!userId) return socket.emit('battle:error', { code: 'UNAUTHORIZED', message: 'User ID required' });

  try {
    const user = await User.findById(userId);
    if (!user) return socket.emit('battle:error', { code: 'USER_NOT_FOUND', message: 'User not found' });

    if (user.socialOptOut?.battles) {
      return socket.emit('battle:error', {
        code: 'BATTLES_OPTED_OUT',
        message: 'Battle challenges are disabled in your privacy settings.',
      });
    }

    const avgElo = Math.round(
      SKILL_KEYS.reduce((sum, skill) => sum + (Number(user.elo?.[skill]) || 1000), 0) / SKILL_KEYS.length
    );

    matchmakingPool.set(socket.id, {
      socketId: socket.id,
      socket,
      userId: user._id.toString(),
      displayName: user.displayName,
      elo: avgElo,
      costume: user.mascot?.activeCostume || 'DEFAULT',
      queuedAt: Date.now(),
    });

    socket.emit('battle:queued', {
      message: 'Searching for an evenly matched opponent...',
      initialElo: avgElo,
      searchRadius: 100,
    });
  } catch (err) {
    socket.emit('battle:error', { message: err.message });
  }
}

function handleLeaveQueue(socket) {
  matchmakingPool.delete(socket.id);
  socket.emit('battle:dequeued', { message: 'Left matchmaking pool' });
}

async function processMatchmaking() {
  if (matchmakingPool.size < 2) return;

  const entries = Array.from(matchmakingPool.values());
  const pairedSocketIds = new Set();
  const now = Date.now();

  for (let i = 0; i < entries.length; i++) {
    const p1 = entries[i];
    if (pairedSocketIds.has(p1.socketId)) continue;

    const waitSeconds = (now - p1.queuedAt) / 1000;
    let maxEloDiff = 100;
    if (waitSeconds > 20) maxEloDiff = 500;
    else if (waitSeconds > 10) maxEloDiff = 250;

    for (let j = i + 1; j < entries.length; j++) {
      const p2 = entries[j];
      if (pairedSocketIds.has(p2.socketId)) continue;
      if (p1.userId === p2.userId) continue;

      if (Math.abs(p1.elo - p2.elo) <= maxEloDiff) {
        pairedSocketIds.add(p1.socketId);
        pairedSocketIds.add(p2.socketId);
        matchmakingPool.delete(p1.socketId);
        matchmakingPool.delete(p2.socketId);
        await createBattleSession(p1, p2);
        break;
      }
    }

    if (!pairedSocketIds.has(p1.socketId) && p1.lastRadius !== maxEloDiff) {
      p1.lastRadius = maxEloDiff;
      p1.socket.emit?.('battle:queued', {
        message: `Expanding search radius to ±${maxEloDiff} ELO...`,
        initialElo: p1.elo,
        searchRadius: maxEloDiff,
      });
    }
  }
}

async function createBattleSession(p1, p2) {
  const battleId = `battle_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  let questions = [];
  try {
    if (mongoose.connection && mongoose.connection.readyState === 1 && Question && Question.aggregate) {
      questions = await Question.aggregate([
        { $match: { active: true } },
        { $sample: { size: 5 } },
      ]);
    }
  } catch (err) {
    console.warn('[BattleEngine] Question.aggregate fallback:', err.message);
  }

  if (!questions || questions.length === 0) {
    questions = FALLBACK_QUESTIONS.map((q) => ({ ...q }));
  }

  const startedAt = Date.now();
  const session = {
    battleId,
    p1: {
      socketId: p1.socketId,
      userId: p1.userId,
      displayName: p1.displayName,
      elo: p1.elo,
      costume: p1.costume,
      score: 0,
      currentQuestionIndex: 0,
      currentQuestionStartedAt: startedAt,
      answeredIndices: new Set(),
      answers: [],
      connected: true,
    },
    p2: {
      socketId: p2.socketId,
      userId: p2.userId,
      displayName: p2.displayName,
      elo: p2.elo,
      costume: p2.costume,
      score: 0,
      currentQuestionIndex: 0,
      currentQuestionStartedAt: startedAt,
      answeredIndices: new Set(),
      answers: [],
      connected: true,
    },
    questions,
    forfeitTimers: {},
    status: 'ACTIVE',
    createdAt: startedAt,
  };

  activeBattles.set(battleId, session);

  if (typeof p1.socket?.join === 'function') p1.socket.join(battleId);
  if (typeof p2.socket?.join === 'function') p2.socket.join(battleId);

  const clientQuestions = sanitizeClientQuestions(questions);

  if (ioInstance) {
    ioInstance.to(battleId).emit('battle:matched', {
      battleId,
      opponent: {
        p1: { userId: p1.userId, displayName: p1.displayName, elo: p1.elo, costume: p1.costume },
        p2: { userId: p2.userId, displayName: p2.displayName, elo: p2.elo, costume: p2.costume },
      },
      totalQuestions: clientQuestions.length,
      questions: clientQuestions,
      startedAt,
    });
  }

  return session;
}

async function handleAnswerSubmit(socket, data = {}) {
  const { battleId, questionIndex, answer } = data;
  const session = activeBattles.get(battleId);
  if (!session || session.status !== 'ACTIVE') return;

  const isP1 = session.p1.socketId === socket.id;
  const isP2 = session.p2.socketId === socket.id;
  if (!isP1 && !isP2) return;

  const player = isP1 ? session.p1 : session.p2;
  const qIdx = Number(questionIndex);

  if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= session.questions.length) {
    socket.emit('battle:error', { code: 'INVALID_QUESTION_INDEX', message: 'Invalid question index' });
    return;
  }

  if (player.answeredIndices.has(qIdx)) {
    socket.emit('battle:error', { code: 'DUPLICATE_ANSWER', message: 'Question already answered' });
    return;
  }

  if (qIdx !== player.currentQuestionIndex) {
    socket.emit('battle:error', { code: 'OUT_OF_ORDER_ANSWER', message: 'Answer questions in order' });
    return;
  }

  const currentQ = session.questions[qIdx];
  const serverReceivedTime = Date.now();
  const timeSpentMs = Math.max(100, serverReceivedTime - (player.currentQuestionStartedAt || session.createdAt));

  const isCorrect = scoreAnswer(currentQ, answer).correct;
  const points = isCorrect ? Math.round(100 + Math.max(0, 30000 - timeSpentMs) / 300) : 0;

  player.answeredIndices.add(qIdx);
  player.score += points;
  player.answers.push({
    questionIndex: qIdx,
    answer,
    isCorrect,
    timeSpentMs,
    points,
  });

  player.currentQuestionIndex = qIdx + 1;
  player.currentQuestionStartedAt = serverReceivedTime;

  ioInstance?.to(battleId).emit('battle:score_update', {
    battleId,
    p1Score: session.p1.score,
    p2Score: session.p2.score,
    p1Progress: session.p1.currentQuestionIndex,
    p2Progress: session.p2.currentQuestionIndex,
  });

  const totalQ = session.questions.length;
  if (session.p1.currentQuestionIndex >= totalQ && session.p2.currentQuestionIndex >= totalQ) {
    await concludeBattle(session);
  }
}

function clearForfeitTimers(session) {
  if (!session?.forfeitTimers) return;
  for (const key of Object.keys(session.forfeitTimers)) {
    clearTimeout(session.forfeitTimers[key]);
    delete session.forfeitTimers[key];
  }
}

function computeSymmetricalDelta(p1Elo, p2Elo, p1Actual) {
  const expected = 1 / (1 + Math.pow(10, (p2Elo - p1Elo) / 400));
  return Math.round(32 * (p1Actual - expected));
}

async function computeBattleRatings(session, winner, isDraw) {
  const p1Actual = isDraw ? 0.5 : winner === session.p1 ? 1.0 : 0.0;
  let p1Delta = computeSymmetricalDelta(session.p1.elo, session.p2.elo, p1Actual);
  let p2Delta = -p1Delta;

  try {
    const engineRes = await engineClient.updateRating(
      session.p1.userId,
      [{ skill: 'quantitative', questionDifficulty: session.p2.elo, correct: p1Actual === 1, timeMs: 15000 }],
      { verbal: session.p1.elo, quantitative: session.p1.elo, logical: session.p1.elo, spatial: session.p1.elo },
      0,
      32
    );
    const rated = engineRes?.newRatings?.quantitative ?? engineRes?.newRatings?.ratings?.quantitative;
    if (!engineRes?.fallback && Number.isFinite(Number(rated)) && !isDraw) {
      p1Delta = Math.round(Number(rated) - session.p1.elo);
      p2Delta = -p1Delta;
    }
  } catch {
    // Fallback to deterministic K=32 symmetrical calculation above
  }

  return {
    p1EloDelta: p1Delta,
    p2EloDelta: p2Delta,
    p1NewElo: clampElo(session.p1.elo + p1Delta),
    p2NewElo: clampElo(session.p2.elo + p2Delta),
  };
}

function applyClampedEloDelta(userDoc, totalDelta) {
  const perSkill = Math.round(totalDelta / SKILL_KEYS.length);
  for (const skill of SKILL_KEYS) {
    userDoc.elo[skill] = clampElo((Number(userDoc.elo?.[skill]) || 1000) + perSkill);
  }
}

async function concludeBattle(session, forfeitWinnerId = null) {
  if (!session || session.status !== 'ACTIVE') return null;
  session.status = 'COMPLETED';
  clearForfeitTimers(session);

  const battleId = session.battleId;
  let winner = null;
  let isDraw = false;

  if (forfeitWinnerId) {
    winner = session.p1.userId === forfeitWinnerId ? session.p1 : session.p2;
  } else if (session.p1.score > session.p2.score) {
    winner = session.p1;
  } else if (session.p2.score > session.p1.score) {
    winner = session.p2;
  } else {
    isDraw = true;
  }

  const { p1EloDelta, p2EloDelta, p1NewElo, p2NewElo } = await computeBattleRatings(session, winner, isDraw);

  try {
    const [u1, u2] = await Promise.all([
      User.findById(session.p1.userId),
      User.findById(session.p2.userId),
    ]);

    for (const [userDoc, player, delta] of [
      [u1, session.p1, p1EloDelta],
      [u2, session.p2, p2EloDelta],
    ]) {
      if (!userDoc) continue;
      if (winner === player) {
        userDoc.battleStats.wins = (userDoc.battleStats.wins || 0) + 1;
        userDoc.gems = (userDoc.gems || 0) + BATTLE_WIN_GEMS;
        await GemTransaction.create({
          userId: userDoc._id,
          delta: BATTLE_WIN_GEMS,
          reason: 'BATTLE_WIN',
          refId: battleId,
          balanceAfter: userDoc.gems,
        });
      } else if (isDraw) {
        userDoc.battleStats.draws = (userDoc.battleStats.draws || 0) + 1;
      } else {
        userDoc.battleStats.losses = (userDoc.battleStats.losses || 0) + 1;
      }
      userDoc.battleStats.totalBattles = (userDoc.battleStats.totalBattles || 0) + 1;
      applyClampedEloDelta(userDoc, delta);
      await userDoc.save();

      enqueueJob(
        JOB_TYPES.ACHIEVEMENT_EVAL,
        { userId: userDoc._id.toString(), context: { sprintId: battleId } },
        { idempotencyKey: `achievement_eval:${battleId}:${userDoc._id}` }
      );
    }
  } catch (err) {
    console.error('[BattleEngine] Error updating user ratings:', err);
  }

  const payload = {
    battleId,
    isDraw,
    winnerId: winner?.userId || null,
    p1: {
      userId: session.p1.userId,
      displayName: session.p1.displayName,
      score: session.p1.score,
      eloDelta: p1EloDelta,
      newElo: p1NewElo,
      gemsEarned: winner === session.p1 ? BATTLE_WIN_GEMS : 0,
    },
    p2: {
      userId: session.p2.userId,
      displayName: session.p2.displayName,
      score: session.p2.score,
      eloDelta: p2EloDelta,
      newElo: p2NewElo,
      gemsEarned: winner === session.p2 ? BATTLE_WIN_GEMS : 0,
    },
  };

  ioInstance?.to(battleId).emit('battle:game_over', payload);
  activeBattles.delete(battleId);
  return payload;
}

function handleRejoin(socket, data = {}) {
  const userId = socket.userId;
  if (!userId) {
    socket.emit('battle:error', { code: 'UNAUTHORIZED', message: 'Authentication required' });
    return false;
  }

  const battleId = data?.battleId;
  let session = battleId ? activeBattles.get(battleId) : null;
  if (!session) {
    for (const active of activeBattles.values()) {
      if (active.status === 'ACTIVE' && (active.p1.userId === userId || active.p2.userId === userId)) {
        session = active;
        break;
      }
    }
  }

  if (!session || session.status !== 'ACTIVE') {
    socket.emit('battle:error', { code: 'BATTLE_NOT_FOUND', message: 'Active battle not found' });
    return false;
  }

  const isP1 = session.p1.userId === userId;
  const isP2 = session.p2.userId === userId;
  if (!isP1 && !isP2) {
    socket.emit('battle:error', { code: 'FORBIDDEN', message: 'Not a participant in this battle' });
    return false;
  }

  const player = isP1 ? session.p1 : session.p2;
  const opponent = isP1 ? session.p2 : session.p1;

  player.socketId = socket.id;
  player.connected = true;

  if (session.forfeitTimers?.[player.userId]) {
    clearTimeout(session.forfeitTimers[player.userId]);
    delete session.forfeitTimers[player.userId];
  }

  if (typeof socket.join === 'function') socket.join(session.battleId);

  socket.emit('battle:state', {
    battleId: session.battleId,
    status: session.status,
    currentQuestionIndex: player.currentQuestionIndex,
    currentQuestionStartedAt: player.currentQuestionStartedAt,
    myScore: player.score,
    opponentScore: opponent.score,
    myProgress: player.currentQuestionIndex,
    opponentProgress: opponent.currentQuestionIndex,
    opponent: {
      userId: opponent.userId,
      displayName: opponent.displayName,
      elo: opponent.elo,
      costume: opponent.costume,
      connected: opponent.connected,
    },
    questions: sanitizeClientQuestions(session.questions),
  });

  ioInstance?.to(session.battleId).emit('battle:player_reconnected', {
    battleId: session.battleId,
    userId: player.userId,
    displayName: player.displayName,
  });

  return true;
}

function handleDisconnect(socket) {
  matchmakingPool.delete(socket.id);

  for (const session of activeBattles.values()) {
    if (session.status !== 'ACTIVE') continue;

    const isP1 = session.p1.socketId === socket.id;
    const isP2 = session.p2.socketId === socket.id;
    if (!isP1 && !isP2) continue;

    const disconnectedPlayer = isP1 ? session.p1 : session.p2;
    const remainingPlayer = isP1 ? session.p2 : session.p1;
    disconnectedPlayer.connected = false;

    ioInstance?.to(session.battleId).emit('battle:player_disconnected', {
      battleId: session.battleId,
      userId: disconnectedPlayer.userId,
      message: `${disconnectedPlayer.displayName} disconnected. Forfeit timer started (15s).`,
      forfeitTimeoutSeconds: 15,
    });

    if (session.forfeitTimers[disconnectedPlayer.userId]) {
      clearTimeout(session.forfeitTimers[disconnectedPlayer.userId]);
    }
    const timer = setTimeout(async () => {
      const liveSession = activeBattles.get(session.battleId);
      if (liveSession && liveSession.status === 'ACTIVE' && !disconnectedPlayer.connected) {
        await concludeBattle(liveSession, remainingPlayer.userId);
      }
    }, FORFEIT_TIMEOUT_MS);
    if (timer.unref) timer.unref();
    session.forfeitTimers[disconnectedPlayer.userId] = timer;
    break;
  }
}

module.exports = {
  initBattleEngine,
  handleJoinQueue,
  handleLeaveQueue,
  processMatchmaking,
  createBattleSession,
  handleAnswerSubmit,
  handleRejoin,
  handleDisconnect,
  concludeBattle,
  computeBattleRatings,
  sanitizeClientQuestions,
  clampElo,
  setIoForTest,
  activeBattles,
  matchmakingPool,
};
