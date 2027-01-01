import React, { useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, ApiError, Question, SprintCheck, SprintMode, SprintSession, SprintSubmissionResponse } from '../../api';
import { useQuizStore, QuizResponseRecord } from '../../stores/useQuizStore';
import { useUserStore } from '../../stores/useUserStore';
import { usePathStore } from '../../stores/usePathStore';
import { enqueueOfflineSprint, isNetworkOnline } from '../../services/syncQueue';
import { QuestionCard } from '../../components/QuestionCard';
import { TimerBar } from '../../components/TimerBar';
import { QuizFeedback } from '../../components/QuizFeedback';
import { ThemedText } from '../../components/themed-text';
import { SpringPressable } from '../../components/SpringPressable';
import { useTheme } from '../../hooks/use-theme';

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

function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme();
  return <SpringPressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
    style={[styles.action, { borderColor: theme.cardBorder, backgroundColor: theme.card, opacity: disabled ? 0.6 : 1 }]}>
    <ThemedText weight="700">{label}</ThemedText>
  </SpringPressable>;
}

export default function ActiveSprintScreen() {
  const { type, mode, nodeId } = useLocalSearchParams<{ type: string; mode?: string; nodeId?: string }>();
  const router = useRouter();
  const { session, currentIndex, isSubmitting, initSession, resetQuiz } = useQuizStore();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const theme = useTheme();

  useEffect(() => {
    let live = true;
    setError('');
    fetchSprintSession(type, mode, nodeId).then(data => {
      if (live) initSession(data);
    }).catch(() => { if (live) setError('Could not start this sprint. Connect and try again.'); });
    return () => { live = false; resetQuiz(); };
  }, [type, mode, nodeId, retry, initSession, resetQuiz]);

  const finishSprint = async (records: readonly QuizResponseRecord[]) => {
    if (!session) return;
    const online = await isNetworkOnline();
    const { result } = await completeSprintSubmission({
      session, responses: [...records], sprintType: type, activeNodeId: nodeId, online,
    });
    router.replace({ pathname: '/sprint/results', params: { data: JSON.stringify(result) } });
  };

  return <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
    <View style={styles.header}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Close sprint" onPress={() => router.back()}>
        <ThemedText type="subtitle">×</ThemedText>
      </SpringPressable>
      {session && <ThemedText weight="800" style={styles.fill}>
        {session.mode === 'learn' ? 'Learn' : 'Ranked'} · {currentIndex + 1} of {session.questions.length}
      </ThemedText>}
    </View>
    {error ? <View style={styles.body}><ThemedText>{error}</ThemedText>
      <Action label="Retry" onPress={() => setRetry(n => n + 1)} /></View>
      : !session || isSubmitting ? <ThemedText style={styles.body}>
        {isSubmitting ? 'Submitting answers…' : 'Loading questions…'}</ThemedText>
      : <QuestionStep key={session.sprintId + ':' + currentIndex} session={session} finishSprint={finishSprint} />}
  </SafeAreaView>;
}

function QuestionStep({ session, finishSprint }: {
  session: SprintSession; finishSprint: (records: readonly QuizResponseRecord[]) => Promise<void>;
}) {
  const { currentIndex, responses, deadline, commitResponse, advance, activeHintText, eliminatedOptions } = useQuizStore();
  const question = session.questions[currentIndex];
  const questionId = question._id || question.id;
  const record = responses[currentIndex];
  const learn = session.mode === 'learn';
  const [check, setCheck] = useState<SprintCheck>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [hintLevel, setHintLevel] = useState(0);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintError, setHintError] = useState('');
  const clock = useRef({ elapsed: 0, started: Date.now() as number | null });

  const current = () => {
    const state = useQuizStore.getState();
    return session === state.session && currentIndex === state.currentIndex && !state.isSubmitting;
  };
  const elapsed = () => {
    const { started, elapsed } = clock.current;
    return elapsed + (started == null ? 0 : Math.max(0, Math.min(Date.now(), deadline ?? Infinity) - started));
  };

  useEffect(() => {
    if (record) return;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') clock.current.started ??= Date.now();
      else clock.current = { elapsed: elapsed(), started: null };
    });
    return () => listener.remove();
  }, [record]);

  useEffect(() => {
    if (!learn || typeof record?.answer !== 'number') return;
    let live = true;
    setCheckFailed(false);
    api.checkSprint({ sprintId: session.sprintId, questionId, answer: record.answer })
      .then(value => { if (live) setCheck(value); })
      .catch(() => { if (live) setCheckFailed(true); });
    return () => { live = false; };
  }, [learn, record, session, questionId, retry]);

  const answer = (choice: QuizResponseRecord['answer']) => {
    if (!current() || useQuizStore.getState().responses[currentIndex]) return;
    const value = deadline != null && Date.now() >= deadline ? null : choice;
    const records = commitResponse({ questionId, answer: value, timeMs: elapsed() });
    if (typeof value !== 'number') advance(records, finishSprint);
  };

  const hint = async () => {
    if (hintLoading || hintLevel === 3 || record) return;
    setHintError('');
    setHintLoading(true);
    const level = (hintLevel + 1) as 1 | 2 | 3;
    const result = await requestSprintHint({ sprintId: session.sprintId, questionId, question, level, isOffline: false });
    if (!current() || useQuizStore.getState().responses[currentIndex]) return;
    setHintLoading(false);
    if (result.ok) {
      setHintLevel(level);
      useQuizStore.setState({ activeHintText: result.hint, eliminatedOptions: result.eliminated });
    } else setHintError(result.message);
  };

  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {!record && deadline !== null && <View style={styles.timer}>
      <TimerBar deadline={deadline} durationSeconds={question.parTimeSeconds ?? 30} onTimeOut={() => answer(null)} />
    </View>}
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {!record && <View style={styles.actions}>
        <Action label={hintLoading ? 'Loading hint…' : (learn ? 'Free hint' : 'Use a hint token') + ' · ' + hintLevel + '/3'}
          onPress={hint} disabled={hintLoading || hintLevel === 3} />
        <Action label="Skip question" onPress={() => answer('SKIPPED')} />
      </View>}
      {!!hintError && <ThemedText accessibilityRole="alert">{hintError}</ThemedText>}
      <QuestionCard question={question} nextQuestion={session.questions[currentIndex + 1]}
        onAnswer={answer} selectedAnswer={record?.answer} disabled={!!record}
        eliminatedOptions={eliminatedOptions} activeHint={activeHintText} />
      {record && <QuizFeedback question={question} check={check} checking={learn && !check && !checkFailed}
        failed={checkFailed} onRetry={() => setRetry(n => n + 1)} onContinue={() => advance(responses, finishSprint)} />}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  action: { minHeight: 48, borderWidth: 2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  timer: { paddingHorizontal: 16 },
  body: { padding: 16, paddingBottom: 48, gap: 16 },
});
