import React, { useEffect, useState, useRef } from 'react';
import {
  Alert,
  AppState,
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
import { useQuizStore } from '../../stores/useQuizStore';
import { useUserStore } from '../../stores/useUserStore';
import { usePathStore } from '../../stores/usePathStore';
import { enqueueOfflineSprint, isNetworkOnline } from '../../services/syncQueue';
import { saveDraft, loadDraft, clearDraft, type SprintDraft } from '../../services/sprintDraft';
import { prefetchQuestionImages } from '../../services/imagePrefetch';
import { mapShortcutKeyToIndex, type QuizAnswer, type QuizResponseRecord } from '../../services/quizAnswer';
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

export function computeDeadlineRemainingMs(deadlineMs: number, nowMs = Date.now()): number {
  return Math.max(0, deadlineMs - nowMs);
}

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
    let eliminated: number[] = [];
    if (level === 3 && question.options && question.options.length >= 3 && typeof question.correctAnswer === 'number') {
      eliminated = question.options
        .map((_, idx) => idx)
        .filter((idx) => idx !== question.correctAnswer)
        .slice(0, 2);
    }
    return { ok: true, hint: fallbackHint, eliminated, hintsRemaining: null, charged: false };
  }

  try {
    const idempotencyKey = `hint_${sprintId}_${questionId}_${level}_${Date.now()}`;
    const res = await api.requestHint({ sprintId, questionId, level }, idempotencyKey);
    const eliminated = Array.isArray(res.eliminatedOptionIndexes)
      ? res.eliminatedOptionIndexes.filter((idx) => Number.isInteger(idx))
      : [];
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

export async function completeSprintSubmission(params: {
  session: SprintSession;
  responses: QuizResponseRecord[];
  sprintType: string;
  activeNodeId?: string;
  online: boolean;
}): Promise<{
  result: SprintSubmissionResponse | null;
  status: 'saved' | 'pending' | 'rejected' | 'expired';
  queuedOffline: boolean;
  reason?: string;
}> {
  const { session, responses, sprintType, activeNodeId, online } = params;
  const resolvedNodeId = activeNodeId || normalizeNodeIdParam(session.nodeId ?? undefined);

  if (isLocalFallbackSession(session)) {
    return {
      result: null,
      status: 'rejected',
      queuedOffline: false,
      reason: 'Local demo practice cannot produce a server-verified score.',
    };
  }

  const sprintId = session.sprintId || session.id || `sprint_${Date.now()}`;
  const queueServerSessionOffline = async (reason: string) => {
    await enqueueOfflineSprint({
      userId: useUserStore.getState().userId || undefined,
      sprintId,
      type: sprintType || 'standard',
      nodeId: resolvedNodeId,
      responses,
      totalQuestions: session.questions.length,
      totalCorrect: 0,
      optimisticXp: 0,
    });
    return { result: null, status: 'pending' as const, queuedOffline: true, reason };
  };

  if (!online) {
    return queueServerSessionOffline('Saved on this device — retry when online to get your verified score.');
  }

  try {
    // Always pass sprintId as Idempotency-Key from the very first request.
    const submissionResult = await api.submitSprint(
      { sprintId, responses },
      sprintId
    );

    if (typeof submissionResult.xpTotal === 'number') {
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

    return { result: submissionResult, status: 'saved', queuedOffline: false };
  } catch (err: any) {
    const httpStatus = err?.response?.status ?? err?.status;
    const code = err?.response?.data?.code ?? err?.code;
    const reason =
      err?.response?.data?.error || err?.message || 'Submission could not be saved.';

    if (httpStatus === 410 || code === 'SPRINT_EXPIRED') {
      return { result: null, status: 'expired', queuedOffline: false, reason };
    }
    if (typeof httpStatus === 'number' && [400, 403, 404, 409, 422].includes(httpStatus)) {
      return { result: null, status: 'rejected', queuedOffline: false, reason };
    }

    return queueServerSessionOffline(reason);
  }
}

export default function ActiveSprintScreen() {
  const { type, mode: paramMode, nodeId: paramNodeId, reviewSession: paramReviewSession } = useLocalSearchParams<{
    type: string;
    mode?: string;
    nodeId?: string | string[];
    reviewSession?: string;
  }>();
  const activeNodeId = normalizeNodeIdParam(paramNodeId);
  const router = useRouter();
  const { feedback } = useFeedback();
  const mascot = useMascot();
  const theme = useTheme();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recoveryState, setRecoveryState] = useState<{
    status: 'pending' | 'rejected' | 'expired';
    reason: string;
    responses: readonly QuizResponseRecord[];
  } | null>(null);
  const [pendingDraft, setPendingDraft] = useState<SprintDraft | null>(null);
  const [draftWriteError, setDraftWriteError] = useState<string | null>(null);
  const [offlineToastVisible, setOfflineToastVisible] = useState(false);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintError, setHintError] = useState<{ code?: string; message: string } | null>(null);
  const [rankedHintBalance, setRankedHintBalance] = useState<number>(() => {
    const entry = (useUserStore.getState().inventory || []).find((i) => i.itemId === 'hint_pack_5');
    return Math.max(0, Number(entry?.quantity) || 0);
  });

  // Granular atomic Zustand selectors
  const session = useQuizStore((s) => s.session);
  const currentIndex = useQuizStore((s) => s.currentIndex);
  const selectedAnswer = useQuizStore((s) => s.selectedAnswer);
  const isAnswered = useQuizStore((s) => s.isAnswered);
  const isLastAnswerCorrect = useQuizStore((s) => s.isLastAnswerCorrect);
  const feedbackStatus = useQuizStore((s) => s.feedbackStatus);
  const verifiedFeedback = useQuizStore((s) => s.verifiedFeedback);
  const sessionStreak = useQuizStore((s) => s.sessionStreak);
  const hintsRemaining = useQuizStore((s) => s.hintsRemaining);
  const eliminatedOptions = useQuizStore((s) => s.eliminatedOptions);
  const activeHintText = useQuizStore((s) => s.activeHintText);
  const showFeedback = useQuizStore((s) => s.showFeedback);
  const showConfetti = useQuizStore((s) => s.showConfetti);
  const isSubmitting = useQuizStore((s) => s.isSubmitting);
  const responses = useQuizStore((s) => s.responses);

  // Actions
  const initSession = useQuizStore((s) => s.initSession);
  const submitOptionAnswer = useQuizStore((s) => s.submitOptionAnswer);
  const timeOutQuestion = useQuizStore((s) => s.timeOutQuestion);
  const useHint = useQuizStore((s) => s.useHint);
  const skipQuestion = useQuizStore((s) => s.skipQuestion);
  const advanceToNextQuestion = useQuizStore((s) => s.advanceToNextQuestion);
  const applyServerHint = useQuizStore((s) => s.applyServerHint);
  const setVerifiedFeedback = useQuizStore((s) => s.setVerifiedFeedback);
  const setFeedbackError = useQuizStore((s) => s.setFeedbackError);
  const setFeedbackChecking = useQuizStore((s) => s.setFeedbackChecking);
  const setShowConfetti = useQuizStore((s) => s.setShowConfetti);
  const setSubmitting = useQuizStore((s) => s.setSubmitting);
  const setSubmissionResult = useQuizStore((s) => s.setSubmissionResult);

  // Horizontal fade-in animation for questions
  const questionOpacity = useSharedValue(1);
  const questionTranslateX = useSharedValue(0);
  const foregroundAccumulatedMsRef = useRef<number>(0);
  const foregroundStartedAtRef = useRef<number | null>(Date.now());
  const questionDeadlinesRef = useRef<Record<string, number>>({});
  const appStateRef = useRef<string>(AppState?.currentState || 'active');
  const finishingRef = useRef(false);

  const resetForegroundClock = () => {
    foregroundAccumulatedMsRef.current = 0;
    foregroundStartedAtRef.current = appStateRef.current === 'active' ? Date.now() : null;
  };

  const pauseForegroundClock = () => {
    if (foregroundStartedAtRef.current !== null) {
      foregroundAccumulatedMsRef.current += Math.max(0, Date.now() - foregroundStartedAtRef.current);
      foregroundStartedAtRef.current = null;
    }
  };

  const consumeForegroundMs = () => {
    pauseForegroundClock();
    return Math.max(100, Math.round(foregroundAccumulatedMsRef.current));
  };

  useEffect(() => {
    if (typeof AppState?.addEventListener !== 'function') return;
    const sub = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      const qState = useQuizStore.getState();
      if (nextState === 'active') {
        if (!qState.showFeedback && qState.selectedAnswer === null && foregroundStartedAtRef.current === null) {
          foregroundStartedAtRef.current = Date.now();
        }
      } else {
        pauseForegroundClock();
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    fetchSprint();
  }, [type, paramMode, activeNodeId, paramReviewSession]);

  const triggerQuestionEntryAnimation = () => {
    questionOpacity.value = 0;
    questionTranslateX.value = 60;
    questionOpacity.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) });
    questionTranslateX.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.quad) });
  };

  const fetchSprint = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      setRecoveryState(null);
      const sprintMode = (paramMode === 'learn' ? 'learn' : 'test') as SprintMode;
      let data: SprintSession;
      if (paramReviewSession) {
        data = JSON.parse(paramReviewSession);
      } else {
        data = await fetchSprintSession(type, paramMode, activeNodeId);
      }
      finishingRef.current = false;
      questionDeadlinesRef.current = {};
      initSession(data, type || 'standard', sprintMode);
      resetForegroundClock();
      triggerQuestionEntryAnimation();
    } catch (err: any) {
      setLoadError(err?.message || 'Service unavailable. Check your connection and retry.');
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
    ? currentQuestion.parTimeSeconds || PER_QUESTION_TIMERS[currentQuestion.skill] || 30
    : 30;
  const timerEnabled = Boolean(session && session.mode === 'test' && session.timerEnabled !== false);
  const currentQuestionKey = currentQuestion ? (currentQuestion._id || currentQuestion.id) : '';
  const questionDeadlineMs =
    timerEnabled && currentQuestionKey
      ? (questionDeadlinesRef.current[currentQuestionKey] ??= Date.now() + timerSeconds * 1000)
      : null;

  const verifyLearnAnswer = async (questionId: string, answer: QuizAnswer) => {
    const activeSession = useQuizStore.getState().session;
    if (!activeSession || activeSession.mode !== 'learn') return;
    if (isLocalFallbackSession(activeSession)) {
      setFeedbackError(questionId);
      return;
    }
    setFeedbackChecking(questionId);
    try {
      const res = await api.checkSprintAnswer({
        sprintId: activeSession.sprintId || activeSession.id || '',
        questionId,
        answer,
      });
      setVerifiedFeedback(questionId, res);
    } catch {
      setFeedbackError(questionId);
    }
  };

  const persistDraftSafe = (nextResponses: readonly QuizResponseRecord[], nextIndex: number, status: SprintDraft['status'] = 'active') => {
    const activeUserId = useUserStore.getState().userId;
    const activeSession = useQuizStore.getState().session || session;
    if (!activeUserId || !activeSession) return;
    saveDraft(activeUserId, {
      sprintId: activeSession.sprintId || activeSession.id || '',
      sprintType: type || 'standard',
      nodeId: activeNodeId ?? activeSession.nodeId ?? null,
      session: activeSession,
      responses: [...nextResponses],
      currentIndex: nextIndex,
      deadlineMs: questionDeadlineMs,
      expiresAt: activeSession.expiresAt || null,
      status,
      updatedAt: Date.now(),
    })
      .then(() => setDraftWriteError(null))
      .catch(() => setDraftWriteError('Could not save draft locally. Keep this screen open until you finish.'));
  };

  useEffect(() => {
    const activeUserId = useUserStore.getState().userId;
    if (!activeUserId) return;
    loadDraft(activeUserId)
      .then((draft) => {
        if (!draft) return;
        const hasPendingActive =
          draft.status === 'active' &&
          draft.responses.length > 0 &&
          draft.responses.length < draft.session.questions.length;
        const hasUnresolvedFinish =
          (draft.status === 'pending' || draft.status === 'rejected' || draft.status === 'expired') &&
          draft.responses.length > 0;
        if (hasPendingActive || hasUnresolvedFinish) {
          setPendingDraft(draft);
        }
      })
      .catch(() => {});
  }, []);

  const handleResumeDraft = () => {
    if (!pendingDraft) return;
    finishingRef.current = false;
    useQuizStore.setState({
      session: pendingDraft.session,
      sprintType: pendingDraft.sprintType,
      sprintMode: pendingDraft.session.mode || 'test',
      responses: pendingDraft.responses,
      currentIndex: Math.min(pendingDraft.currentIndex, pendingDraft.session.questions.length - 1),
      selectedAnswer: null,
      isAnswered: false,
      showFeedback: false,
    });
    setPendingDraft(null);
    resetForegroundClock();
  };

  const handleDiscardDraft = () => {
    const activeUserId = useUserStore.getState().userId;
    setPendingDraft(null);
    if (activeUserId) void clearDraft(activeUserId).catch(() => {});
  };

  const handleConfirmExit = () => {
    const hasProgress = useQuizStore.getState().responses.length > 0;
    if (!hasProgress) {
      router.back();
      return;
    }
    Alert.alert(
      'Leave sprint?',
      'Your progress is saved as a draft on this device so you can resume later.',
      [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => router.back() },
      ]
    );
  };

  const handleAnswerSubmit = (answer: QuizAnswer) => {
    const state = useQuizStore.getState();
    if (finishingRef.current || state.selectedAnswer !== null || state.showFeedback || state.isAnswered) return;

    const activeQ = state.session?.questions[state.currentIndex];
    const activeQId = activeQ?._id || activeQ?.id || `q_${state.currentIndex}`;
    const beforeLen = state.responses.length;
    const timeSpent = consumeForegroundMs();
    const { responses: nextResponses } = submitOptionAnswer(answer, timeSpent);
    if (nextResponses.length === beforeLen) return;
    persistDraftSafe(nextResponses, state.currentIndex);

    if (state.sprintMode === 'learn' && state.session && !isLocalFallbackSession(state.session)) {
      void verifyLearnAnswer(activeQId, answer);
    }
  };

  useEffect(() => {
    const options = currentQuestion?.options;
    if (Platform.OS !== 'web' || !currentQuestion || !options?.length) return;
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' || tag === 'textarea' || target?.isContentEditable ||
        target?.closest('[role="dialog"], [aria-modal="true"]') ||
        selectedAnswer !== null || showFeedback || isAnswered
      ) return;
      const optionIndex = mapShortcutKeyToIndex(event.key, options.length);
      if (optionIndex !== null) {
        event.preventDefault();
        handleAnswerSubmit(optionIndex);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [currentQuestion, selectedAnswer, showFeedback, isAnswered, handleAnswerSubmit]);

  const handleTimeOut = () => {
    const state = useQuizStore.getState();
    if (finishingRef.current || state.selectedAnswer !== null || state.showFeedback || state.isAnswered) return;
    const beforeLen = state.responses.length;
    const timeSpent = Math.max(consumeForegroundMs(), timerSeconds * 1000);
    const nextResponses = timeOutQuestion(timeSpent);
    if (nextResponses.length === beforeLen) return;
    persistDraftSafe(nextResponses, state.currentIndex);
  };

  const handleUseHint = async () => {
    if (!session || !currentQuestion || hintLoading || hintLevel >= 3 || selectedAnswer !== null || showFeedback) return;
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
    applyServerHint(res.hint, res.eliminated, res.hintsRemaining);
  };

  const handleSkipQuestion = () => {
    const state = useQuizStore.getState();
    if (finishingRef.current || state.selectedAnswer !== null || state.showFeedback) return;
    const beforeLen = state.responses.length;
    const timeSpent = consumeForegroundMs();
    const committed = skipQuestion(timeSpent);
    if (committed.length === beforeLen) return;
    persistDraftSafe(committed, Math.min(state.currentIndex + 1, (state.session?.questions.length || 1) - 1));

    feedback.haptics.mediumTap();
    feedback.audio.buttonTap();
    handleAdvance(committed);
  };

  const handleAdvance = (overrideResponses?: readonly QuizResponseRecord[]) => {
    mascot.setEmotion('IDLE_HOVER');
    setHintLevel(0);
    setHintError(null);
    const { isFinished, responses: storeSnapshot } = advanceToNextQuestion();

    if (isFinished) {
      void finishSprint(overrideResponses ?? storeSnapshot);
    } else {
      resetForegroundClock();
      triggerQuestionEntryAnimation();
    }
  };

  const finishSprint = async (finalResponses: readonly QuizResponseRecord[]) => {
    const activeSession = useQuizStore.getState().session || session;
    if (!activeSession || finishingRef.current || useQuizStore.getState().isSubmitting) return;

    finishingRef.current = true;
    persistDraftSafe(finalResponses, useQuizStore.getState().currentIndex, 'pending');
    setSubmitting(true);
    const online = await isNetworkOnline();
    const { result, status, queuedOffline, reason } = await completeSprintSubmission({
      session: activeSession,
      responses: [...finalResponses],
      sprintType: type || 'standard',
      activeNodeId,
      online,
    });

    if (!result) {
      setSubmitting(false);
      finishingRef.current = false;
      setOfflineToastVisible(queuedOffline);
      setRecoveryState({
        status: status === 'saved' ? 'pending' : status,
        reason: reason || 'Could not confirm your score yet.',
        responses: finalResponses,
      });
      return;
    }

    const activeUserId = useUserStore.getState().userId;
    if (activeUserId) void clearDraft(activeUserId).catch(() => {});
    setSubmissionResult(result);
    setSubmitting(false);
    router.replace({
      pathname: '/sprint/results' as any,
      params: result.sprintId
        ? { sprintId: result.sprintId }
        : { data: JSON.stringify(result) },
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

  // ── Load Error / Recovery States (never invent substitute quizzes or fake scores) ──
  if (loadError) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <Text style={[styles.loadingText, { color: theme.text, textAlign: 'center', marginBottom: 16 }]}>
          {loadError}
        </Text>
        <TouchableOpacity
          onPress={fetchSprint}
          style={[styles.hintBtn, { backgroundColor: theme.card, borderColor: theme.cardBorder, paddingVertical: 12, paddingHorizontal: 24 }]}
          accessibilityRole="button"
          accessibilityLabel="Retry loading sprint"
        >
          <Text style={[styles.hintBtnText, { color: theme.text }]}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (recoveryState) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: theme.background }]}>
        <Text style={[styles.loadingText, { color: theme.text, textAlign: 'center', marginBottom: 8 }]}>
          {recoveryState.status === 'pending'
            ? 'Attempt saved on device — score not confirmed yet'
            : recoveryState.status === 'expired'
            ? 'Sprint expired before saving'
            : 'Submission could not be graded'}
        </Text>
        <Text style={{ color: theme.textMuted, textAlign: 'center', marginBottom: 20 }}>
          {recoveryState.reason}
        </Text>
        {recoveryState.status === 'pending' ? (
          <TouchableOpacity
            onPress={() => void finishSprint(recoveryState.responses)}
            style={[styles.hintBtn, { backgroundColor: theme.card, borderColor: theme.cardBorder, paddingVertical: 12, paddingHorizontal: 24, marginBottom: 12 }]}
            accessibilityRole="button"
            accessibilityLabel="Retry submission"
          >
            <Text style={[styles.hintBtnText, { color: theme.text }]}>Retry save</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={() => router.replace('/(tabs)')}
          accessibilityRole="button"
          accessibilityLabel="Back to home"
        >
          <Text style={{ color: colors.primary, fontWeight: '700' }}>Back to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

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
      {/* ── Confetti Milestone Celebration Overlay ── */}
      <ConfettiOverlay
        visible={showConfetti}
        streakCount={sessionStreak}
        onDismiss={() => setShowConfetti(false)}
      />

      {/* ── Top Bar: Close + Progress + Streak Flame + Hints ── */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={handleConfirmExit}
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

        {/* Dynamic Streak Flame Counter */}
        <View style={styles.streakWrap}>
          <StreakFlame count={sessionStreak} size="sm" showLabel={true} />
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
          disabled={hintLoading || hintLevel >= 3 || selectedAnswer !== null || showFeedback}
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
            (selectedAnswer !== null || showFeedback) && { opacity: 0.4 },
          ]}
          onPress={handleSkipQuestion}
          disabled={selectedAnswer !== null || showFeedback}
          accessible={true}
          accessibilityLabel="Skip question"
          accessibilityRole="button"
        >
          <Text style={[styles.skipBtnText, { color: theme.textMuted }]}>Skip ↷</Text>
        </TouchableOpacity>
      </View>

      {pendingDraft ? (
        <View style={[styles.actionRow, { justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 6 }]}>
          <Text style={{ color: theme.text, fontSize: 12, flex: 1 }}>
            Unfinished draft ({pendingDraft.responses.length}/{pendingDraft.session.questions.length})
          </Text>
          <TouchableOpacity onPress={handleResumeDraft} accessibilityRole="button" accessibilityLabel="Resume draft">
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>Resume</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleDiscardDraft} accessibilityRole="button" accessibilityLabel="Discard draft">
            <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>Discard</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {draftWriteError ? (
        <View style={[styles.actionRow, { justifyContent: 'flex-start', paddingHorizontal: 16, marginBottom: 6 }]}>
          <Text style={{ color: '#DC2626', fontSize: 12 }}>{draftWriteError}</Text>
        </View>
      ) : null}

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
        {/* Animated Timer Bar (disabled in Learn mode; absolute deadline in Ranked) */}
        {timerEnabled ? (
          <View style={styles.timerWrap}>
            <TimerBar
              key={`timer_${currentQuestionKey || currentIndex}`}
              durationSeconds={timerSeconds}
              deadlineMs={questionDeadlineMs}
              isPaused={selectedAnswer !== null || showFeedback}
              isActive={!loading && !isSubmitting}
              onTimeOut={handleTimeOut}
              onCriticalThreshold={() => {
                mascot.setEmotion('WORRIED_SWEAT', 4000);
              }}
            />
          </View>
        ) : null}

        {/* Horizontal Slide Animated Question Container */}
        <Animated.View style={[styles.questionArea, questionAnimatedStyle]}>
          {currentQuestion && (
            <QuestionCard
              question={currentQuestion}
              onAnswer={handleAnswerSubmit}
              selectedAnswer={selectedAnswer}
              verifiedCorrectAnswer={
                verifiedFeedback?.questionId === currentQuestionKey
                  ? verifiedFeedback.correctAnswer
                  : undefined
              }
              eliminatedOptions={eliminatedOptions}
              activeHint={activeHintText}
            />
          )}
        </Animated.View>
      </View>

      {/* ── Verified / Neutral Per-Question Quiz Feedback Banner ── */}
      <QuizFeedback
        visible={showFeedback}
        status={feedbackStatus === 'idle' ? 'recorded' : feedbackStatus}
        isCorrect={isLastAnswerCorrect}
        xp_gained={0}
        strategyTip={
          feedbackStatus === 'verified' ? currentQuestion?.strategyTip : undefined
        }
        explanation={
          feedbackStatus === 'verified' && verifiedFeedback?.questionId === currentQuestionKey
            ? verifiedFeedback.wrongAnswerExplanation || verifiedFeedback.explanation
            : undefined
        }
        onRetryCheck={
          feedbackStatus === 'error' && currentQuestionKey && selectedAnswer !== null && selectedAnswer !== 'TIMEOUT'
            ? () => void verifyLearnAnswer(currentQuestionKey, selectedAnswer)
            : undefined
        }
        onContinue={() => handleAdvance()}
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
