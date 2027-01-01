import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { loadDraft, onDraftChange, SprintDraft } from '../services/sprintDraft';
import { useUserStore } from '../stores/useUserStore';
import { useTheme } from '../hooks/use-theme';
import { SpringPressable } from './SpringPressable';
import { ThemedText } from './themed-text';

export function SprintResumeCard() {
  const userId = useUserStore(s => s.userId);
  const [state, setState] = useState<{ owner: string; draft: SprintDraft | null }>();
  const [error, setError] = useState(false);
  const router = useRouter();
  const theme = useTheme();
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const update = (draft: SprintDraft | null) => {
      setError(false);
      setState({ owner: userId, draft });
    };
    const unsubscribe = onDraftChange((owner, draft) => {
      if (owner === userId) { live = false; update(draft); }
    });
    loadDraft(userId).then(draft => { if (live) update(draft); }).catch(() => { if (live) setError(true); });
    return () => { live = false; unsubscribe(); };
  }, [userId]);

  if (error) return <ThemedText>Could not load saved practice. Start a sprint to retry.</ThemedText>;
  const draft = state?.owner === userId ? state?.draft : null;
  if (!draft) return null;
  const { session, status } = draft;
  const saved = status === 'saved';
  const action = saved ? 'View results' : status === 'active' ? 'Resume sprint' : 'Review unsaved attempt';
  const open = () => {
    if (saved) router.push({ pathname: '/sprint/results', params: { sprintId: session.sprintId } });
    else router.push({ pathname: '/sprint/[type]', params: { type: session.type, resume: session.sprintId } });
  };
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
    <ThemedText weight="800">{saved ? 'Sprint saved' : status === 'active'
      ? `Question ${draft.currentIndex + 1} of ${session.questions.length}` : 'Sprint not confirmed'}</ThemedText>
    {!!draft.reason && <ThemedText>{draft.reason}</ThemedText>}
    <SpringPressable onPress={open} accessibilityLabel={action}>
      <ThemedText weight="800">{action} →</ThemedText>
    </SpringPressable>
  </View>;
}

const styles = StyleSheet.create({ card: { gap: 6, padding: 16, borderWidth: 2, borderRadius: 18 } });
