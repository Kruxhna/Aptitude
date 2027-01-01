const crypto = require('crypto');
const mongoose = require('mongoose');
const { User, Question, QuizSession, ReviewItem } = require('../models');
const { checkReplicaPrimary } = require('../config/db');
const redisClient = require('../config/redis');
const engineClient = require('./engineClient');
const { scoreAnswer } = require('../utils/scorer');
const gamification = require('./gamification');
const { studyDay, shiftStudyDay } = require('../utils/studyDay');
const { creditGems } = require('./economyService');
const { getSprintModeConfig } = require('../config/sprintModes');
const { getPathNodeById } = require('../config/pathTopology');
const { isNodeUnlocked, applyVerifiedNodeCompletion } = require('./pathProgressService');
const { flushSprintEffects } = require('./sprintEffects');

const SKILL_KEYS = ['verbal', 'quantitative', 'logical', 'spatial'];
const VALID_SPRINT_TYPES = new Set(['quick', 'standard', 'deep']);
const VALID_MODES = new Set(['learn', 'test', 'battle']);

function makeHttpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function normalizeRequestHash(responses = []) {
  const canonical = [...responses]
    .map((r) => ({
      questionId: String(r.questionId),
      answer: r.answer !== undefined ? r.answer : r.selectedAnswer ?? null,
    }))
    .sort((a, b) => a.questionId.localeCompare(b.questionId));
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function normalizeRatings(raw = {}) {
  const out = {};
  for (const skill of SKILL_KEYS) {
    const val = Number(raw?.[skill]);
    out[skill] = Number.isFinite(val) ? val : 1000;
  }
  return out;
}

function toPlainExplanations(raw) {
  if (!raw) return null;
  return raw instanceof Map ? Object.fromEntries(raw) : raw;
}

function computeGemsEarned(modeConfig, streakCount) {
  if (!modeConfig || !modeConfig.awardsGems) return 0;
  const perStreak = Number(modeConfig.gemRewardPerStreak);
  if (Number.isFinite(perStreak) && perStreak > 0) {
    const safeStreak = Math.max(0, Math.floor(Number(streakCount) || 0));
    return Math.floor(perStreak * safeStreak);
  }
  const baseReward = Number(modeConfig.gemCompletionReward ?? modeConfig.baseGemReward ?? 0);
  return Number.isFinite(baseReward) && baseReward > 0 ? Math.floor(baseReward) : 0;
}

function ratingsEqual(a, b) {
  return SKILL_KEYS.every((skill) => Math.abs((Number(a?.[skill]) || 1000) - (Number(b?.[skill]) || 1000)) < 1e-6);
}

async function loadExistingReceipt(userId, sprintId, requestHash) {
  const existing = await QuizSession.findOne({ userId, sprintId }).lean();
  if (!existing) return null;
  if (existing.requestHash && existing.requestHash !== requestHash) {
    throw makeHttpError(409, 'Submission payload conflicts with existing sprint receipt', 'SUBMISSION_CONFLICT');
  }
  return existing.receipt || null;
}

function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err.cause?.code === 11000));
}

async function commitSprint({
  userId,
  sprintId,
  responses,
  reqMode,
  reqTimeTotalMs,
  sanitizeSprintTiming,
}) {
  if (!sprintId) throw makeHttpError(400, 'Missing sprintId');
  if (!Array.isArray(responses) || responses.length === 0) {
    throw makeHttpError(400, 'Invalid or empty responses array');
  }

  const requestHash = normalizeRequestHash(responses);

  // 1. Check durable receipt BEFORE Redis lookup so replays survive Redis expiry.
  const existingReceipt = await loadExistingReceipt(userId, sprintId, requestHash);
  if (existingReceipt) return existingReceipt;

  // 2. Verify live session in Redis.
  const sessionDataStr = await redisClient.get(`sprint:${sprintId}`);
  if (!sessionDataStr) {
    throw makeHttpError(410, 'Sprint session expired', 'SPRINT_EXPIRED');
  }
  const sessionData = JSON.parse(sessionDataStr);
  if (sessionData.userId !== userId.toString()) {
    throw makeHttpError(403, 'Unauthorized sprint session');
  }

  const rawMode = sessionData.mode || reqMode;
  const mode = VALID_MODES.has(rawMode) ? rawMode : 'test';
  const sprintType = VALID_SPRINT_TYPES.has(sessionData.sprintType)
    ? sessionData.sprintType
    : 'standard';
  const modeConfig = getSprintModeConfig(mode);

  const sessionQuestionIds = new Set(sessionData.questionIds || []);
  if (responses.some((r) => !sessionQuestionIds.has(r.questionId))) {
    throw makeHttpError(400, 'Responses contain questions not in this sprint session');
  }
  if (new Set(responses.map((r) => r.questionId)).size !== responses.length) {
    throw makeHttpError(400, 'Duplicate question IDs are not allowed');
  }
  if (responses.length !== sessionQuestionIds.size) {
    throw makeHttpError(
      400,
      sessionData.nodeId
        ? 'All questions in a path sprint session must be submitted'
        : 'All questions in a sprint session must be submitted',
      sessionData.nodeId ? 'INCOMPLETE_PATH_SUBMISSION' : 'INCOMPLETE_SPRINT_SUBMISSION'
    );
  }

  const replicaStatus = await checkReplicaPrimary();
  if (!replicaStatus.ready) {
    throw makeHttpError(503, 'Transactional storage is unavailable', 'TRANSACTIONS_UNAVAILABLE');
  }

  const serverElapsedMs = Math.max(0, Date.now() - Number(sessionData.createdAt || Date.now()));
  const timing = sanitizeSprintTiming(
    responses,
    serverElapsedMs,
    reqTimeTotalMs,
    mode === 'test' || mode === 'battle'
  );

  // 3. Load question snapshots (prefer immutable issued snapshot).
  const questionMap = {};
  if (
    Array.isArray(sessionData.questionSnapshots) &&
    sessionData.questionSnapshots.length === sessionQuestionIds.size
  ) {
    sessionData.questionSnapshots.forEach((snap) => {
      questionMap[String(snap._id || snap.id)] = snap;
    });
  } else {
    const questions = await Question.find({ _id: { $in: responses.map((r) => r.questionId) } }).lean();
    if (questions.length !== sessionQuestionIds.size) {
      throw makeHttpError(400, 'One or more sprint questions are no longer available');
    }
    questions.forEach((q) => {
      questionMap[q._id.toString()] = q;
    });
  }

  // 4. Score answers and build immutable result entries preserving raw activeMs.
  const results = [];
  const formattedResponses = [];
  for (let i = 0; i < responses.length; i += 1) {
    const r = responses[i];
    const q = questionMap[r.questionId];
    if (!q) continue;

    const answer = r.answer !== undefined ? r.answer : r.selectedAnswer;
    const activeMs = Number(r.timeMs) || 0;
    const gradedTimeMs = timing.responses[i].timeMs;
    const { correct, correctAnswer } = scoreAnswer(q, answer);
    const plainWrong = q.wrongAnswerExplanations
      ? toPlainExplanations(q.wrongAnswerExplanations)
      : undefined;

    results.push({
      questionId: r.questionId,
      correct,
      userAnswer: answer,
      correctAnswer,
      explanation: q.explanation || '',
      timeMs: gradedTimeMs,
      activeMs,
      skill: q.skill,
      conceptId: q.conceptId || null,
      itemId: q.itemId || r.questionId,
      revision: q.revision ?? 1,
      type: q.type,
      prompt: q.text || q.prompt || '',
      options: Array.isArray(q.options) ? [...q.options] : [],
      imagePath: q.imagePath || null,
      imageOptions: Array.isArray(q.imageOptions) ? [...q.imageOptions] : [],
      strategyTip: modeConfig.includeScaffolding ? q.strategyTip || null : undefined,
      wrongAnswerExplanations:
        modeConfig.includeScaffolding && !correct && plainWrong ? plainWrong : undefined,
    });

    formattedResponses.push({
      questionId: r.questionId,
      skill: q.skill,
      conceptId: q.conceptId || null,
      itemId: q.itemId || r.questionId,
      revision: q.revision ?? 1,
      type: q.type,
      prompt: q.text || q.prompt || '',
      options: Array.isArray(q.options) ? [...q.options] : [],
      imagePath: q.imagePath || null,
      imageOptions: Array.isArray(q.imageOptions) ? [...q.imageOptions] : [],
      correctAnswer,
      explanation: q.explanation || '',
      strategyTip: q.strategyTip || null,
      wrongAnswerExplanations: plainWrong || null,
      questionDifficulty: q.difficulty,
      parTimeSeconds: q.parTimeSeconds || 30,
      answer,
      correct,
      timeMs: gradedTimeMs,
      activeMs,
    });
  }

  const isReview = Boolean(sessionData.isReview);
  const rawNodeId = isReview ? null : sessionData.nodeId ?? null;
  const activeNodeId =
    rawNodeId !== null && rawNodeId !== undefined && rawNodeId !== ''
      ? String(rawNodeId)
      : null;

  if (activeNodeId && !getPathNodeById(activeNodeId)) {
    throw makeHttpError(400, 'Unknown path node', 'UNKNOWN_PATH_NODE');
  }

  const totalQuestions = results.length;
  const totalCorrect = results.filter((r) => r.correct).length;
  const accuracy = totalQuestions > 0 ? totalCorrect / totalQuestions : 0;
  const allCorrect = results.length > 0 && results.every((r) => r.correct);

  let receipt = null;
  let attempts = 0;

  while (attempts < 2 && !receipt) {
    attempts += 1;

    // Read current rating snapshot outside transaction before calling engine.
    const snapshotUser = await User.findById(userId).lean();
    if (!snapshotUser) throw makeHttpError(404, 'User not found');
    if (activeNodeId && !isNodeUnlocked(activeNodeId, snapshotUser.pathProgress)) {
      throw makeHttpError(403, 'Path node is locked', 'PATH_NODE_LOCKED');
    }

    const eloBefore = normalizeRatings(snapshotUser.elo);
    let eloAfter = { ...eloBefore };
    const eloDeltas = { verbal: 0, quantitative: 0, logical: 0, spatial: 0 };
    let baseXp = totalCorrect * 15;
    let rated = false;

    if (!isReview && modeConfig.updateElo) {
      const sessionsCompleted = await QuizSession.countDocuments({
        userId,
        rated: true,
        mode: 'test',
      });
      const engineResponse = await engineClient.updateRating(
        userId.toString(),
        formattedResponses,
        eloBefore,
        sessionsCompleted
      );
      const rawRatings = engineResponse.newRatings?.ratings || engineResponse.newRatings;
      eloAfter = rawRatings ? normalizeRatings(rawRatings) : { ...eloBefore };
      rated = !engineResponse.fallback;
      if (!timing.severeTimingFlagged && Number.isFinite(Number(engineResponse.xpEarned))) {
        baseXp = Number(engineResponse.xpEarned);
      }
      for (const skill of SKILL_KEYS) {
        eloDeltas[skill] = Math.round(eloAfter[skill] - eloBefore[skill]);
      }
    }

    const session = await mongoose.startSession();
    let staleRatings = false;
    try {
      await session.withTransaction(async () => {
        const user = await User.findById(userId).session(session);
        if (!user) throw makeHttpError(404, 'User not found');

        const liveElo = normalizeRatings(user.elo?.toObject ? user.elo.toObject() : user.elo);
        if (!ratingsEqual(liveElo, eloBefore)) {
          staleRatings = true;
          throw makeHttpError(409, 'User ratings changed concurrently', 'STALE_RATINGS');
        }

        if (activeNodeId && !isNodeUnlocked(activeNodeId, user.pathProgress)) {
          throw makeHttpError(403, 'Path node is locked', 'PATH_NODE_LOCKED');
        }

        const now = new Date();
        const userTimezone = user.timezone || 'UTC';
        const localStudyDay = studyDay(now, userTimezone);
        let xpMultiplier = isReview ? 0 : modeConfig.xpMultiplier;
        let speedBonusXp = 0;
        let xpEarned = 0;
        let streakUpdates = {
          'streak.current': user.streak?.current || 0,
          'streak.freezesAvailable': user.streak?.freezesAvailable || 0,
          'streak.lastCompletedUTCDate': user.streak?.lastCompletedUTCDate || null,
          'streak.lastStudyDay': user.streak?.lastStudyDay || null,
          freezeUsed: false,
        };
        let pathProgressUpdate = null;

        if (!isReview) {
          const hasDoubleXp = (user.activeBoosts || []).some(
            (b) => b.boostType === 'DOUBLE_XP' && new Date(b.expiresAt) > now
          );
          if (hasDoubleXp) xpMultiplier *= 2.0;

          const averageTimeMs = totalQuestions > 0
            ? timing.responses.reduce((sum, r) => sum + r.timeMs, 0) / totalQuestions
            : 0;
          speedBonusXp =
            !timing.timingFlagged && allCorrect && totalQuestions >= 5 && averageTimeMs < 12000
              ? Math.max(1, Math.round(baseXp * 0.1))
              : 0;
          xpEarned = Math.round(baseXp * xpMultiplier) + speedBonusXp;

          streakUpdates = gamification.calculateStreakUpdates(user, now);
          user.streak.current = streakUpdates['streak.current'];
          user.streak.freezesAvailable = streakUpdates['streak.freezesAvailable'];
          user.streak.lastCompletedUTCDate = streakUpdates['streak.lastCompletedUTCDate'];
          user.streak.lastStudyDay = streakUpdates['streak.lastStudyDay'];
          user.xpTotal = (user.xpTotal || 0) + xpEarned;
          user.weeklyXP = (user.weeklyXP || 0) + xpEarned;
          if (modeConfig.updateElo) user.elo = eloAfter;

          if (activeNodeId && accuracy >= 0.5) {
            pathProgressUpdate = applyVerifiedNodeCompletion(user, activeNodeId, accuracy, xpEarned, sprintId);
          }

          await user.save({ session });
        }

        const streakCount = Math.max(0, Math.floor(Number(user.streak.current) || 0));
        const gemsEarned = isReview ? 0 : computeGemsEarned(modeConfig, streakCount);
        const completedAt = now.toISOString();
        const quizSessionId = new mongoose.Types.ObjectId();

        let totalGems = user.gems || 0;
        if (gemsEarned > 0) {
          const { user: creditedUser } = await creditGems({
            userId,
            amount: gemsEarned,
            reason: 'SPRINT_REWARD',
            metadata: { sessionId: quizSessionId, mode, sprintType, streakCount, sprintId },
            session,
          });
          totalGems = creditedUser.gems;
        }

        // Upsert mistake notebook / spaced retry state atomically with the receipt transaction.
        for (const r of formattedResponses) {
          const itemId = r.itemId || String(r.questionId);
          const revision = r.revision ?? 1;
          const snapshotPayload = {
            questionId: String(r.questionId),
            correct: Boolean(r.correct),
            userAnswer: r.answer ?? null,
            correctAnswer: r.correctAnswer ?? null,
            explanation: r.explanation || '',
            timeMs: Number(r.activeMs ?? r.timeMs) || 0,
            activeMs: Number(r.activeMs ?? r.timeMs) || 0,
            skill: r.skill || null,
            conceptId: r.conceptId || null,
            itemId,
            revision,
            type: r.type || 'mcq',
            prompt: r.prompt || '',
            options: Array.isArray(r.options) ? [...r.options] : [],
            imagePath: r.imagePath || null,
            imageOptions: Array.isArray(r.imageOptions) ? [...r.imageOptions] : [],
          };

          if (!r.correct) {
            const defaultReason = r.answer === null || r.answer === undefined ? 'ran out of time' : 'missed';
            await ReviewItem.findOneAndUpdate(
              { userId, itemId, revision },
              {
                $set: {
                  lastSprintId: sprintId,
                  lastQuestionId: String(r.questionId),
                  skill: r.skill || null,
                  conceptId: r.conceptId || null,
                  missed: true,
                  retired: false,
                  dueDay: shiftStudyDay(localStudyDay, 1),
                  correctDays: [],
                  snapshot: snapshotPayload,
                },
                $setOnInsert: {
                  reason: defaultReason,
                  saved: false,
                  reported: false,
                },
              },
              { upsert: true, session }
            );
          } else if (isReview) {
            const existing = await ReviewItem.findOne({ userId, itemId, revision }).session(session);
            if (existing && !existing.retired && !existing.reported) {
              const days = Array.isArray(existing.correctDays) ? [...existing.correctDays] : [];
              if (!days.includes(localStudyDay)) {
                days.push(localStudyDay);
                existing.correctDays = days;
                if (days.length >= 2) {
                  existing.retired = true;
                  existing.dueDay = null;
                } else {
                  existing.dueDay = shiftStudyDay(localStudyDay, 3);
                }
                existing.lastSprintId = sprintId;
                existing.lastQuestionId = String(r.questionId);
                existing.snapshot = snapshotPayload;
                await existing.save({ session });
              }
            }
          }
        }

        const bulkOps = formattedResponses.map((r) => ({
          updateOne: {
            filter: { _id: r.questionId },
            update: { $inc: { timesAnswered: 1, timesCorrect: r.correct ? 1 : 0 } },
          },
        }));
        if (bulkOps.length > 0) {
          await Question.bulkWrite(bulkOps, { session });
        }

        const builtReceipt = {
          message: 'Sprint evaluated successfully',
          sprintId,
          completedAt,
          timezone: userTimezone,
          studyDay: localStudyDay,
          rated,
          mode,
          accuracy,
          totalCorrect,
          totalQuestions,
          xpEarned,
          xpMultiplier,
          xpTotal: user.xpTotal,
          gemsEarned,
          gems: totalGems,
          totalGems,
          timingFlagged: timing.timingFlagged,
          speedBonusXp,
          effectiveTotalTimeMs: timing.effectiveTotalTimeMs,
          pathProgressUpdate: pathProgressUpdate
            ? {
                ...pathProgressUpdate,
                progress: pathProgressUpdate.progress.map((p) => ({
                  nodeId: p.nodeId,
                  state: p.state,
                  accuracy: p.accuracy,
                  completedAt: p.completedAt instanceof Date ? p.completedAt.toISOString() : p.completedAt,
                  timesCompleted: p.timesCompleted,
                })),
              }
            : null,
          streak: {
            current: user.streak.current,
            currentStreak: user.streak.current,
            freezesAvailable: user.streak.freezesAvailable,
            freezeUsed: streakUpdates.freezeUsed,
          },
          leagueId: user.currentLeague || 'Bronze',
          eloBefore,
          eloAfter,
          eloDeltas,
          ratingDeltas: eloDeltas,
          results,
        };

        await QuizSession.create(
          [
            {
              _id: quizSessionId,
              userId,
              sprintId,
              requestHash,
              sprintType,
              mode,
              nodeId: activeNodeId,
              rated,
              timezone: userTimezone,
              studyDay: localStudyDay,
              receipt: builtReceipt,
              pendingEffects: ['leaderboard', 'seen', 'achievements', 'clearSession'],
              responses: formattedResponses.map((r) => ({
                questionId: r.questionId,
                answer: r.answer,
                correct: r.correct,
                timeMs: r.timeMs,
                activeMs: r.activeMs,
                skill: r.skill,
                conceptId: r.conceptId,
                itemId: r.itemId,
                revision: r.revision,
                type: r.type,
                prompt: r.prompt,
                options: r.options,
                imagePath: r.imagePath,
                imageOptions: r.imageOptions,
                correctAnswer: r.correctAnswer,
                explanation: r.explanation,
                strategyTip: r.strategyTip,
                wrongAnswerExplanations: r.wrongAnswerExplanations,
              })),
              totalTimeMs: timing.effectiveTotalTimeMs,
              ratingsAfter: eloAfter,
              accuracy,
              xpEarned,
              completedAt: now,
            },
          ],
          { session }
        );

        receipt = builtReceipt;
      });
    } catch (err) {
      if (staleRatings && attempts < 2) {
        continue;
      }
      if (isDuplicateKeyError(err)) {
        const winning = await loadExistingReceipt(userId, sprintId, requestHash);
        if (winning) return winning;
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  if (!receipt) {
    throw makeHttpError(409, 'Could not commit sprint due to concurrent updates', 'CONCURRENT_UPDATE');
  }

  await flushSprintEffects(sprintId).catch((err) => {
    console.warn(`[commitSprint] Deferred secondary effects for ${sprintId}:`, err.message);
  });

  return receipt;
}

module.exports = { commitSprint, normalizeRequestHash };
