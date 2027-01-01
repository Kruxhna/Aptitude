import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { api, ApiError, Question, SprintMode, SprintSession, SprintSubmissionResponse } from '../../api';
import { useQuizStore, QuizResponseRecord } from '../../stores/useQuizStore';
import { useUserStore } from '../../stores/useUserStore';
import { usePathStore } from '../../stores/usePathStore';
import { enqueueOfflineSprint, isNetworkOnline } from '../../services/syncQueue';
import { prefetchQuestionImages } from '../../services/imagePrefetch';
import { QuestionCard } from '../../components/QuestionCard';
import { TimerBar } from '../../components/TimerBar';
import { QuizFeedback } from '../../components/QuizFeedback';
import { StreakFlame } from '../../components/StreakFlame';
import { ConfettiOverlay } from '../../components/ConfettiOverlay';
import { SprintyMascot } from '../../components/SprintyMascot';
import { colors, duo } from '../../theme';
import { useTheme } from '../../hooks/use-theme';
import { useFeedback } from '../../services/FeedbackProvider';
import { useMascot } from '../../mascot/MascotContext';

const PER_QUESTION_TIMERS: Record<string, number> = {
  verbal: 30,
  quantitative: 45,
  logical: 40,
  spatial: 35,
};

export function normalizeNodeIdParam(nodeId?: string | string[]): string | undefined {
  const value = Array.isArray(nodeId) ? nodeId[0] : nodeId;
  return value && value.trim().length > 0 ? value : undefined;
}

export async function fetchSprintSession(
  type: string | undefined,
  mode: string | undefined,
  nodeId?: string | string[]
) {
  const sprintType = type || 'standard';
  const sprintMode = (mode === 'learn' ? 'learn' : 'test') as SprintMode;
  const activeNodeId = normalizeNodeIdParam(nodeId);
  return activeNodeId
    ? api.getSprint(sprintType, sprintMode, activeNodeId)
    : api.getSprint(sprintType, sprintMode);
}

export function isLocalFallbackSession(
  session: Pick<SprintSession, 'sprintId' | 'id' | 'isOfflineFallback'> | null | undefined
): boolean {
  if (!session) return false;
  if (session.isOfflineFallback) return true;
  const sid = session.sprintId || session.id || '';
  return sid.startsWith('offline_sprint_');
}

export type RequestSprintHintResult =
  | { ok: true; hint: string; eliminated: number[]; hintsRemaining: number | null; charged: boolean }
  | { ok: false; code?: string; message: string };

export async function requestSprintHint(params: {
  sprintId: string;
  questionId: string;
  question: Question;
  level: 1 | 2 | 3;
  isOffline: boolean;
}): Promise<RequestSprintHintResult> {
  const { sprintId, questionId, question, level, isOffline } = params;
  if (isOffline) {
    const fallbackHint =
      question.hintLevels?.[`level${level}` as 'level1' | 'level2' | 'level3'] ||
      question.strategyTip ||
      'Eliminate clearly impossible distractors first.';
    const eliminated: number[] = [];
    return { ok: true, hint: fallbackHint, eliminated, hintsRemaining: null, charged: false };
  }

  try {
    const idempotencyKey = `hint_${sprintId}_${questionId}_${level}_${Date.now()}`;
    const res = await api.requestHint({ sprintId, questionId, level }, idempotencyKey);
    const eliminated = res.eliminatedOptionIndexes || [];
    return {
      ok: true,
      hint: res.hint,
      eliminated,
      hintsRemaining: res.hintsRemaining,
      charged: res.charged,
    };
  } catch (err) {
    if (err instanceof ApiError) {
      return { ok: false, code: err.code, message: err.message };
    }
    return { ok: false, message: 'Could not load hint right now.' };
  }
}

function buildLocalSprintResult(
  session: SprintSession,
  responses: QuizResponseRecord[],
  message: string
): SprintSubmissionResponse {
  const totalCorrect = responses.filter((r) => {
    const q = session.questions.find(
      (item) => item._id === r.questionId || item.id === r.questionId
    );
    return q?.correctAnswer !== undefined ? r.answer === q.correctAnswer : false;
  }).length;

  const totalQ = session.questions.length;
  const accuracy = totalQ > 0 ? totalCorrect / totalQ : 0;
  const xpEarned = totalCorrect * 15;
  const userState = useUserStore.getState();

  return {
    message,
    mode: session.mode || 'test',
    accuracy,
    totalCorrect,
    totalQuestions: totalQ,
    xpEarned,
    xpMultiplier: 1.0,
    xpTotal: userState.totalXp,
    streak: {
      current: userState.currentStreak,
      freezesAvailable: 1,
    },
    eloBefore: userState.elo,
    eloAfter: userState.elo,
    eloDeltas: {},
    ratingDeltas: {},
    results: session.questions.map((q, idx) => {
      const resp = responses[idx];
      const correct = q.correctAnswer !== undefined ? resp?.answer === q.correctAnswer : false;
      return {
        questionId: q._id || q.id,
        correct,
        userAnswer: resp?.answer ?? 'N/A',
        correctAnswer: q.correctAnswer ?? 'N/A',
        explanation: q.explanation || 'Reviewed offline.',
        timeMs: resp?.timeMs || 5000,
        skill: q.skill,
        strategyTip: q.strategyTip,
      };
    }),
  };
}

export async function completeSprintSubmission(params: {
  session: SprintSession;
  responses: QuizResponseRecord[];
  sprintType: string;
  activeNodeId?: string;
  online: boolean;
}): Promise<{ result: SprintSubmissionResponse; queuedOffline: boolean }> {
  const { session, responses, sprintType, activeNodeId, online } = params;
  const resolvedNodeId = activeNodeId || normalizeNodeIdParam(session.nodeId ?? undefined);

  // Local fallback quizzes cannot supply server-confirmed path completions or enqueue server replay
  if (isLocalFallbackSession(session)) {
    return {
      result: buildLocalSprintResult(
        session,
        responses,
        'Local practice completed — connect online to record path progress'
      ),
      queuedOffline: false,
    };
  }

  const sprintId = session.sprintId || session.id || `sprint_${Date.now()}`;

  const queueServerSessionOffline = async (message: string) => {
    const localResult = buildLocalSprintResult(session, responses, message);
    await enqueueOfflineSprint({
      sprintId,
      type: sprintType || 'standard',
      nodeId: resolvedNodeId,
      responses,
      totalQuestions: localResult.totalQuestions,
      totalCorrect: localResult.totalCorrect,
      optimisticXp: localResult.xpEarned,
    });
    return { result: localResult, queuedOffline: true };
  };

  if (!online) {
    return queueServerSessionOffline('Completed Offline — Queued for sync');
  }

  try {
    const submissionResult = await api.submitSprint({
      sprintId,
      responses,
    });

    if (submissionResult.xpTotal) {
      useUserStore.getState().setUserFromResponse({
        xpTotal: submissionResult.xpTotal,
        streak: submissionResult.streak,
        elo: submissionResult.eloAfter,
      });
    }

    if (resolvedNodeId) {
      try {
        await usePathStore.getState().fetchPathTree(true);
      } catch (refreshErr: any) {
        console.warn('[finishSprint] Path tree refresh failed independently:', refreshErr?.message || refreshErr);
      }
    }

    return { result: submissionResult, queuedOffline: false };
  } catch (err) {
    console.warn('[finishSprint] API error, saving server session to offline queue:', err);
    return queueServerSessionOffline('Saved offline — syncing when back online');
  }
}

export default function ActiveSprintScreen() {
  const { type, mode: paramMode, nodeId: paramNodeId } = useLocalSearchParams<{
    type: string;
    mode?: string;
    nodeId?: string | string[];
  }>();
  const activeNodeId = normalizeNodeIdParam(paramNodeId);
  const router = useRouter();
  const { feedback } = useFeedback();
  const mascot = useMascot();
  const theme = useTheme();

  const [loading, setLoading] = useState(true);
  const [offlineToastVisible, setOfflineToastVisible] = useState(false);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintError, setHintError] = useState<{ code?: string; message: string } | null>(null);
  const [rankedHintBalance, setRankedHintBalance] = useState<number>(() => {
    const entry = (useUserStore.getState().inventory || []).find((i) => i.itemId === 'hint_pack_5');
    return Math.max(0, Number(entry?.quantity) || 0);
  });

  const {session, currentIndex, responses, isSubmitting, eliminatedOptions, activeHintText,
    initSession, commitResponse, advance} = useQuizStore();
  const showFeedback = !!responses[currentIndex];
  const selectedAnswer = responses[currentIndex]?.answer;
  // Horizontal fade-in animation for questions
  const questionOpacity = useSharedValue(1);
  const questionTranslateX = useSharedValue(0);
  const questionStartTime = useRef<number>(Date.now());

  useEffect(() => {
    fetchSprint();
  }, [type, paramMode, activeNodeId]);

  const triggerQuestionEntryAnimation = () => {
    questionOpacity.value = 0;
    questionTranslateX.value = 60;
    questionOpacity.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) });
    questionTranslateX.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.quad) });
  };

  const fetchSprint = async () => {
    try {
      setLoading(true);
      const sprintMode = (paramMode === 'learn' ? 'learn' : 'test') as SprintMode;
      const data = await fetchSprintSession(type, paramMode, activeNodeId);
      initSession(data);
      questionStartTime.current = Date.now();
      triggerQuestionEntryAnimation();
    } catch (err: any) {
      console.warn('[ActiveSprintScreen] Error loading sprint:', err);
    } finally {
      setLoading(false);
    }
  };

  const currentQuestion: Question | undefined = session?.questions[currentIndex];
  const nextQuestion = session?.questions[currentIndex + 1];
  useEffect(() => {
    void prefetchQuestionImages(nextQuestion);
  }, [nextQuestion]);

  const timerSeconds = currentQuestion
    ? PER_QUESTION_TIMERS[currentQuestion.skill] || 30
    : 30;

  const handleAnswerSubmit = (answer: QuizResponseRecord['answer']) => {
    if (!currentQuestion || useQuizStore.getState().responses !== responses || showFeedback) return;
    const records = commitResponse({
      questionId: currentQuestion._id || currentQuestion.id, answer,
      timeMs: Math.max(0, Date.now() - questionStartTime.current),
    });
    if (answer === 'SKIPPED' || answer === null) handleAdvance(records);
  };

  const handleUseHint = async () => {
    if (!session || !currentQuestion || hintLoading || hintLevel >= 3 || showFeedback) return;
    feedback.haptics.lightTap();
    feedback.audio.buttonTap();
    setHintError(null);
    setHintLoading(true);
    const nextLevel = (hintLevel + 1) as 1 | 2 | 3;
    const isOffline = isLocalFallbackSession(session);
    const res = await requestSprintHint({
      sprintId: session.sprintId || session.id || '',
      questionId: currentQuestion._id || currentQuestion.id,
      question: currentQuestion,
      level: nextLevel,
      isOffline,
    });
    setHintLoading(false);

    if (!res.ok) {
      setHintError({ code: res.code, message: res.message });
      if (res.code === 'NO_HINT_PACKS') setRankedHintBalance(0);
      return;
    }

    setHintLevel(nextLevel);
    if (typeof res.hintsRemaining === 'number') {
      setRankedHintBalance(res.hintsRemaining);
    }
    useQuizStore.setState({ activeHintText: res.hint, eliminatedOptions: res.eliminated });
  };

  const handleAdvance = (records: readonly QuizResponseRecord[]) => {
    advance(records, finishSprint);
    setHintLevel(0);
    setHintError(null);
    questionStartTime.current = Date.now();
  };

  const finishSprint = async (records: readonly QuizResponseRecord[]) => {
    if (!session) return;
    const online = await isNetworkOnline();
    const { result } = await completeSprintSubmission({
      session, responses: [...records], sprintType: type || 'standard', activeNodeId, online,
    });
    router.replace({
      pathname: '/sprint/results',
      params: { data: JSON.stringify(result) },
    });
  };

  const questionAnimatedStyle = useAnimatedStyle(() => ({
    opacity: questionOpacity.value,
    transform: [{ translateX: questionTranslateX.value }],
  }));

  const loadingHoverY = useSharedValue(0);

  useEffect(() => {
    if (loading || isSubmitting) {
      loadingHoverY.value = withRepeat(
        withSequence(
          withTiming(-15, { duration: 1000, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1000, easing: Easing.inOut(Easing.sin) })
        ),
        -1,
        false
      );
    } else {
      loadingHoverY.value = 0;
    }
  }, [loading, isSubmitting]);

  const loadingAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: loadingHoverY.value }],
  }));

  // ── Loading State ──
  if (loading || !session) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <Animated.View style={[styles.loadingRobot, loadingAnimStyle]}>
          <SprintyMascot size="lg" overrideEmotion="IDLE_HOVER" />
        </Animated.View>
        <Text style={[styles.loadingText, { color: theme.text }]}>Fetching next questions...</Text>
      </View>
    );
  }

  // ── Submitting State ──
  if (isSubmitting) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <Animated.View style={[styles.loadingRobot, loadingAnimStyle]}>
          <SprintyMascot size="lg" overrideEmotion="EXCITED_JUMP" />
        </Animated.View>
        <Text style={[styles.loadingText, { color: theme.text }]}>
          {offlineToastVisible ? 'Saving locally for background sync...' : 'Scoring sprint results...'}
        </Text>
      </View>
    );
  }

  const totalQuestions = session.questions.length;
  const progressPct = ((currentIndex + 1) / totalQuestions) * 100;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      {/* ── Top Bar: Close + Progress + Streak Flame + Hints ── */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityLabel="Close sprint"
          accessibilityRole="button"
        >
          <Text style={[styles.closeBtnText, { color: theme.textMuted }]}>✕</Text>
        </TouchableOpacity>

        {/* Duolingo Rounded Progress Pill */}
        <View
          style={[
            styles.progressTrack,
            { backgroundColor: theme.backgroundElement, borderColor: theme.cardBorder },
          ]}
        >
          <View
            style={[
              styles.progressFill,
              { width: `${progressPct}%`, backgroundColor: theme.duoGreen },
            ]}
          />
        </View>


      </View>

      {/* ── Top Auxiliary Actions: Progressive 3-Level Hint & Skip ── */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[
            styles.hintBtn,
            {
              backgroundColor: theme.card,
              borderColor: theme.cardBorder,
            },
            (hintLoading || hintLevel >= 3 || (session.mode !== 'learn' && rankedHintBalance <= 0 && !isLocalFallbackSession(session))) && { opacity: 0.5 },
          ]}
          onPress={handleUseHint}
          disabled={hintLoading || hintLevel >= 3 || showFeedback}
          accessible={true}
          accessibilityLabel={
            session.mode === 'learn'
              ? `Use free hint level ${Math.min(3, hintLevel + 1)} of 3`
              : `Use Ranked hint level ${Math.min(3, hintLevel + 1)} of 3. ${rankedHintBalance} hint tokens remaining.`
          }
          accessibilityRole="button"
        >
          <Text style={styles.hintBtnIcon}>💡</Text>
          <Text style={[styles.hintBtnText, { color: theme.text }]}>
            {hintLevel >= 3
              ? 'Hints 3/3'
              : session.mode === 'learn'
                ? `Hint ${hintLevel + 1}/3 (Free)`
                : `Hint ${hintLevel + 1}/3 (${rankedHintBalance})`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.skipBtn,
            { backgroundColor: theme.card, borderColor: theme.cardBorder },
            (showFeedback) && { opacity: 0.4 },
          ]}
          onPress={() => handleAnswerSubmit('SKIPPED')}
          disabled={showFeedback}
          accessible={true}
          accessibilityLabel="Skip question"
          accessibilityRole="button"
        >
          <Text style={[styles.skipBtnText, { color: theme.textMuted }]}>Skip ↷</Text>
        </TouchableOpacity>
      </View>

      {hintError ? (
        <View style={[styles.actionRow, { justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 6 }]}>
          <Text style={{ color: '#DC2626', fontSize: 12, flex: 1 }}>{hintError.message}</Text>
          {hintError.code === 'NO_HINT_PACKS' ? (
            <TouchableOpacity onPress={() => router.push('/shop' as any)}>
              <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Shop →</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* ── Main Content Area ── */}
      <View style={styles.content}>
        {/* Animated Timer Bar */}
        <View style={styles.timerWrap}>
          <TimerBar
            key={`timer_${currentIndex}`}
            durationSeconds={timerSeconds}
            isPaused={showFeedback}
            isActive={!loading && !isSubmitting}
            onTimeOut={() => handleAnswerSubmit(null)}
            onCriticalThreshold={() => {
              mascot.setEmotion('WORRIED_SWEAT', 4000);
            }}
          />
        </View>

        {/* Horizontal Slide Animated Question Container */}
        <Animated.View style={[styles.questionArea, questionAnimatedStyle]}>
          {currentQuestion && (
            <QuestionCard
              question={currentQuestion}
              onAnswer={handleAnswerSubmit}
              selectedAnswer={selectedAnswer}
              eliminatedOptions={eliminatedOptions}
              activeHint={activeHintText}
            />
          )}
        </Animated.View>
      </View>

      {/* ── Immediate Per-Option Quiz Feedback Modal ── */}
      <QuizFeedback
        visible={showFeedback}
        isCorrect={false}
        xp_gained={0}
        strategyTip={currentQuestion?.strategyTip}
        explanation={currentQuestion?.explanation}
        onContinue={() => handleAdvance(responses)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingRobot: {
    marginBottom: 20,
  },
  loadingText: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
    color: colors.text,
  },

  // ── Top Bar ──
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  closeBtn: {
    padding: 6,
  },
  closeBtnText: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textMuted,
  },
  progressTrack: {
    flex: 1,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 7,
  },
  streakWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  // ── Action Row (Hints / Skip) ──
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
    marginTop: 2,
    marginBottom: 4,
  },
  hintBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    gap: 4,
  },
  hintBtnIcon: {
    fontSize: 13,
  },
  hintBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.text,
  },
  skipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  skipBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textMuted,
  },

  // ── Content ──
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  timerWrap: {
    width: '100%',
    marginBottom: 6,
  },
  questionArea: {
    flex: 1,
  },
});
