import React, { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, apiClient, ApiError, SprintCheck, SprintMode, SprintSession } from '../../api';
import { useQuizStore, QuizResponseRecord } from '../../stores/useQuizStore';
import { useUserStore } from '../../stores/useUserStore';
import { flushOfflineQueue } from '../../services/syncQueue';
import { SprintDraft, loadDraft, saveDraft, discardDraft, onDraftChange } from '../../services/sprintDraft';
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

export type RequestSprintHintResult =
  | { ok: true; hint: string; eliminated: number[]; hintsRemaining: number | null; charged: boolean }
  | { ok: false; code?: string; message: string };

export async function requestSprintHint(params: {
  sprintId: string;
  questionId: string;
  level: 1 | 2 | 3;
}): Promise<RequestSprintHintResult> {
  const { sprintId, questionId, level } = params;
  try {
    const idempotencyKey = `hint_${sprintId}_${questionId}_${level}_v1`;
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

function Action({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme();
  return <SpringPressable disabled={disabled} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
    style={[styles.action, { borderColor: theme.cardBorder, backgroundColor: theme.card, opacity: disabled ? 0.6 : 1 }]}>
    <ThemedText weight="700">{label}</ThemedText>
  </SpringPressable>;
}

export default function ActiveSprintScreen() {
  const userId = useUserStore(s => s.userId);
  return userId ? <LearnerSprint key={userId} userId={userId} /> : null;
}

function snapshot(status: SprintDraft['status'] = 'active'): SprintDraft {
  const { session, currentIndex, responses, deadline, elapsedMs, hintLevel, activeHintText, eliminatedOptions } =
    useQuizStore.getState();
  if (!session) throw new Error('No session');
  return { session, currentIndex, responses, deadline, elapsedMs, hintLevel, activeHintText, eliminatedOptions, status };
}

function LearnerSprint({ userId }: { userId: string }) {
  const { type, mode, nodeId, reviewIds, resume } = useLocalSearchParams<{
    type: string; mode?: string; nodeId?: string; reviewIds?: string; resume?: string;
  }>();
  const router = useRouter();
  const { session, currentIndex, isSubmitting, initSession, resetQuiz } = useQuizStore();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [existing, setExisting] = useState<SprintDraft | null>(null);
  const [writeError, setWriteError] = useState<SprintDraft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const live = useRef(false);
  const theme = useTheme();
  const mounted = () => live.current && useUserStore.getState().userId === userId;
  const leave = () => router.canGoBack() ? router.back() : router.replace('/(tabs)');
  const results = (sprintId: string) => router.replace({ pathname: '/sprint/results', params: { sprintId } });
  const restore = (draft: SprintDraft) => {
    const { session, currentIndex, responses, deadline, elapsedMs, hintLevel, activeHintText, eliminatedOptions } = draft;
    useQuizStore.setState({ session, currentIndex, responses, deadline, elapsedMs, isSubmitting: false,
      hintLevel: hintLevel ?? 0, activeHintText: activeHintText ?? null, eliminatedOptions: eliminatedOptions ?? [] });
    setExisting(null);
  };

  const sync = async (draft: SprintDraft, manual = false) => {
    setSyncing(true);
    try {
      const updated = await flushOfflineQueue(userId, manual);
      if (!mounted()) return;
      if (updated?.status === 'saved') results(updated.session.sprintId);
      else setExisting(updated ?? draft);
    } catch {
      if (mounted()) setWriteError(draft);
    } finally {
      if (mounted()) setSyncing(false);
    }
  };

  const persist = async (draft: SprintDraft) => {
    try {
      await saveDraft(userId, draft);
    } catch {
      if (mounted()) setWriteError(draft);
      return false;
    }
    if (!mounted()) return false;
    setWriteError(null);
    if (draft.status === 'pending') await sync(draft);
    if (draft.status === 'expired') setExisting(draft);
    return true;
  };

  const finishSprint = async (records: readonly QuizResponseRecord[]) => {
    await persist({ ...snapshot('pending'), responses: records });
  };

  useEffect(() => {
    let cancelled = false;
    live.current = true;
    setError('');
    const start = async () => {
      const draft = await loadDraft(userId);
      if (cancelled || !mounted()) return;
      if (draft && draft.status !== 'saved') {
        if (draft.status === 'active' && resume === draft.session.sprintId) restore(draft);
        else setExisting(draft);
        return;
      }
      if (resume && !retry) {
        if (draft?.status === 'saved' && draft.session.sprintId === resume) results(resume);
        else setError('This draft is no longer available. Retry to start a new sprint.');
        return;
      }
      const data = reviewIds
        ? (await apiClient.post<SprintSession>('/review/start', { questionIds: reviewIds.split(',') })).data
        : await fetchSprintSession(type, mode, nodeId);
      if (cancelled || !mounted()) return;
      if (!data?.sprintId || !data.questions?.length || !Number.isFinite(Date.parse(data.expiresAt))) {
        throw new Error('Invalid session');
      }
      initSession(data);
      await persist(snapshot());
    };
    start().catch((err) => {
      const detail = err?.response?.status === 422 ? err.response.data?.error : undefined;
      if (!cancelled && mounted()) setError(detail || 'Could not open this sprint. Check your connection and device storage.');
    });
    const unsubscribe = onDraftChange((owner, updated) => {
      if (owner === userId && mounted()) setExisting(old =>
        old && updated?.session.sprintId === old.session.sprintId ? updated : old);
    });
    return () => { cancelled = true; live.current = false; unsubscribe(); resetQuiz(); };
  }, [userId, type, mode, nodeId, reviewIds, resume, retry, initSession, resetQuiz]);

  useEffect(() => {
    if (!session || isSubmitting || existing || writeError) return;
    const expire = () => {
      if (Date.now() >= Date.parse(session.expiresAt) && useQuizStore.getState().session === session &&
          !useQuizStore.getState().isSubmitting) {
        void persist({ ...snapshot('expired'), reason: 'This session expired. Discard to start over.' });
      }
    };
    const timer = setTimeout(expire, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    const listener = AppState.addEventListener('change', state => { if (state === 'active') expire(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [session, isSubmitting, existing, writeError]);

  const close = () => {
    if (writeError || syncing) return;
    if (session && !isSubmitting && !existing) setConfirm(true);
    else leave();
  };
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  });
  const discard = async () => {
    try {
      await discardDraft(userId);
      if (mounted()) {
        useUserStore.getState().setPendingSync(false);
        setExisting(null);
        setRetry(n => n + 1);
      }
    } catch { setError('Could not remove the draft. Check device storage.'); }
  };

  return <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
    <View style={styles.header}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Close sprint" onPress={close}>
        <ThemedText type="subtitle">×</ThemedText>
      </SpringPressable>
      {session && !existing && <ThemedText weight="800" style={styles.fill}>
        {session.isReview ? 'Review' : session.mode === 'learn' ? 'Learn' : 'Ranked'} · {currentIndex + 1} of {session.questions.length}
      </ThemedText>}
    </View>
    {writeError ? <View style={styles.body}>
      <ThemedText accessibilityRole="alert">Could not save on this device. Free some space and retry before leaving.</ThemedText>
      <Action label="Retry save" onPress={() => persist(writeError)} />
    </View> : error ? <View style={styles.body}><ThemedText>{error}</ThemedText>
      <Action label="Retry" onPress={() => setRetry(n => n + 1)} /></View>
    : existing ? <ScrollView contentContainerStyle={styles.body}>
      <ThemedText type="subtitle">{existing.status === 'active' ? 'Unfinished sprint'
        : existing.status === 'saved' ? 'Sprint saved' : 'Sprint not confirmed'}</ThemedText>
      <ThemedText>{existing.responses.length} of {existing.session.questions.length} responses recorded</ThemedText>
      {!!existing.reason && <ThemedText>{existing.reason}</ThemedText>}
      {existing.status === 'active' && <Action label="Resume" onPress={() => restore(existing)} />}
      {existing.status === 'saved' ? <Action label="View results" onPress={() => results(existing.session.sprintId)} /> : <>
        {existing.status === 'pending' && <Action label="Retry submission" onPress={() => sync(existing, true)} disabled={syncing} />}
        <Action label="Discard and start over" onPress={discard} disabled={syncing} />
      </>}
    </ScrollView>
    : !session || isSubmitting ? <ThemedText style={styles.body}>
      {isSubmitting ? 'Submitting answers…' : 'Loading questions…'}</ThemedText>
    : <QuestionStep key={session.sprintId + ':' + currentIndex} session={session} finishSprint={finishSprint}
        persist={persist} confirm={confirm} cancelExit={() => setConfirm(false)} leave={leave} />}
  </SafeAreaView>;
}

function QuestionStep({ session, finishSprint, persist, confirm, cancelExit, leave }: {
  persist: (draft: SprintDraft) => Promise<boolean>;
  confirm: boolean; cancelExit: () => void; leave: () => void;
  session: SprintSession; finishSprint: (records: readonly QuizResponseRecord[]) => Promise<void>;
}) {
  const { currentIndex, responses, deadline, commitResponse, advance, activeHintText, eliminatedOptions } = useQuizStore();
  const question = session.questions[currentIndex];
  const questionId = question._id || question.id;
  const record = responses[currentIndex];
  const [mediaReady,setMediaReady] = useState(question.type!=='spatial' || !!record);
  const [mediaFailed,setMediaFailed] = useState(false);
  const [mediaTry,setMediaTry] = useState(0);
  const loaded = useRef(new Set<number>());
  const learn = session.mode === 'learn';
  const scroll = useRef<ScrollView>(null);
  const viewportHeight = useRef(0);
  const [check, setCheck] = useState<SprintCheck>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const hintLevel = useQuizStore(s => s.hintLevel);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintError, setHintError] = useState('');
  const clock = useRef({ elapsed: useQuizStore.getState().elapsedMs,
    started: !mediaReady || AppState.currentState === 'background' ? null : Date.now() });

  const diagram = (index:number,ok:boolean)=>{
    if (!current() || mediaReady || mediaFailed || record) return;
    if (!ok) { setMediaFailed(true); return; }
    loaded.current.add(index);
    if (loaded.current.size !== 5) return;
    if (AppState.currentState==='active') clock.current.started=Date.now();
    if (!learn && session.timerEnabled && useQuizStore.getState().deadline===null) {
      useQuizStore.setState({deadline:Date.now()+(question.parTimeSeconds??30)*1000});
      void persist(snapshot());
    }
    setMediaReady(true);
  };
  useEffect(()=>{
    if (mediaReady || mediaFailed || confirm) return;
    const timer=setTimeout(()=>setMediaFailed(true),12000);
    return ()=>clearTimeout(timer);
  },[mediaReady,mediaFailed,confirm,mediaTry]);

  const current = () => {
    const state = useQuizStore.getState();
    return session === state.session && currentIndex === state.currentIndex && !state.isSubmitting;
  };
  const elapsed = () => {
    const { started, elapsed } = clock.current;
    return elapsed + (started == null ? 0 : Math.max(0, Math.min(Date.now(), deadline ?? Infinity) - started));
  };

  useEffect(() => {
    if (record || !mediaReady) return;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') clock.current.started ??= Date.now();
      else if (current() && !useQuizStore.getState().responses[currentIndex]) {
        clock.current = { elapsed: elapsed(), started: null };
        useQuizStore.setState({ elapsedMs: clock.current.elapsed });
        void persist(snapshot());
      }
    });
    return () => listener.remove();
  }, [record,mediaReady]);

  useEffect(() => {
    if (!learn || typeof record?.answer !== 'number') return;
    let live = true;
    setCheckFailed(false);
    api.checkSprint({ sprintId: session.sprintId, questionId, answer: record.answer })
      .then(value => { if (live) setCheck(value); })
      .catch(() => { if (live) setCheckFailed(true); });
    return () => { live = false; };
  }, [learn, record, session, questionId, retry]);

  const proceed = (records: readonly QuizResponseRecord[]) => {
    if (!current()) return;
    advance(records, finishSprint);
    if (!useQuizStore.getState().isSubmitting) void persist(snapshot());
  };

  const answer = (choice: QuizResponseRecord['answer']) => {
    if (!mediaReady || confirm || !current() || Date.now() >= Date.parse(session.expiresAt) ||
        useQuizStore.getState().responses[currentIndex]) return;
    const value = deadline != null && Date.now() >= deadline ? null : choice;
    const records = commitResponse({ questionId, answer: value, timeMs: elapsed() });
    if (typeof value !== 'number') proceed(records);
    else void persist(snapshot());
  };

  const hint = async () => {
    if (hintLoading || hintLevel === 3 || record) return;
    setHintError('');
    setHintLoading(true);
    const level = (hintLevel + 1) as 1 | 2 | 3;
    const result = await requestSprintHint({ sprintId: session.sprintId, questionId, level });
    if (!current() || useQuizStore.getState().responses[currentIndex]) return;
    setHintLoading(false);
    if (result.ok) {
      useQuizStore.setState({ hintLevel: level, activeHintText: result.hint, eliminatedOptions: result.eliminated });
      void persist(snapshot());
    } else setHintError(result.message);
  };

  if (confirm) return <View style={styles.body}>
    <ThemedText type="subtitle">Leave this sprint?</ThemedText>
    <ThemedText>Your answers will stay on this device.{deadline ? ' The Ranked timer keeps running.' : ''}</ThemedText>
    <Action label="Keep practicing" onPress={cancelExit} />
    <Action label="Save and leave" onPress={async () => {
      useQuizStore.setState({ elapsedMs: elapsed() });
      if (await persist(snapshot())) leave();
    }} />
  </View>;

  if (mediaFailed) return <View style={styles.body}>
    <ThemedText accessibilityRole="alert">A diagram didn’t load. This question hasn’t been graded.</ThemedText>
    <Action label="Retry diagrams" onPress={()=>{
      loaded.current.clear();
      setMediaTry(n=>n+1);
      setMediaFailed(false);
    }} />
    <Action label="Leave ungraded" onPress={leave} />
  </View>;

  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {mediaReady && !record && deadline !== null && <View style={styles.timer}>
      <TimerBar deadline={deadline} durationSeconds={question.parTimeSeconds ?? 30} onTimeOut={() => answer(null)} />
    </View>}
    <ScrollView ref={scroll} onLayout={event => { viewportHeight.current = event.nativeEvent.layout.height; }}
      contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {!mediaReady && <ThemedText>Loading diagrams…</ThemedText>}
      {mediaReady && !record && <View style={styles.actions}>
        <Action label={hintLoading ? 'Loading hint…' : (learn ? 'Free hint' : 'Use a hint token') + ' · ' + hintLevel + '/3'}
          onPress={hint} disabled={hintLoading || hintLevel === 3} />
        <Action label="Skip question" onPress={() => answer('SKIPPED')} />
      </View>}
      {!!hintError && <ThemedText accessibilityRole="alert">{hintError}</ThemedText>}
      <QuestionCard key={mediaTry} onDiagram={diagram} question={question} nextQuestion={session.questions[currentIndex + 1]}
        onAnswer={answer} selectedAnswer={record?.answer} disabled={!!record || !mediaReady}
        eliminatedOptions={eliminatedOptions} activeHint={activeHintText} />
      {record && <View onLayout={event => {
        const { y, height } = event.nativeEvent.layout;
        const context = Math.max(0, viewportHeight.current - height - 32);
        scroll.current?.scrollTo({ y: Math.max(0, y - context), animated: false });
      }}>
        <QuizFeedback question={question} check={check} checking={learn && !check && !checkFailed}
        failed={checkFailed} onRetry={() => setRetry(n => n + 1)} onContinue={() => proceed(responses)} />
      </View>}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  action: { minHeight: 48, borderWidth: 2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  timer: { paddingHorizontal: 16 },
  body: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 16, paddingBottom: 48, gap: 16 },
});
