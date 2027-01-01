import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { api, type ReviewFilter, type ReviewItem } from '../api';
import { AnswerReview } from '../components/sprint/AnswerReview';
import { colors, duo } from '../theme';

const FILTERS: { id: ReviewFilter; label: string }[] = [
  { id: 'due', label: 'Due' },
  { id: 'missed', label: 'Missed' },
  { id: 'saved', label: 'Saved' },
];

export default function ReviewScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<ReviewFilter>('due');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async (nextFilter: ReviewFilter) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getReviewItems(nextFilter);
      setItems(Array.isArray(data.items) ? data.items : []);
      setDueCount(Number(data.dueCount) || 0);
      setSelectedIds([]);
    } catch (err: any) {
      setError(err?.message || 'Could not load review items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < 5
        ? [...prev, id]
        : prev
    );
  };

  const handleStart = async (ids: string[]) => {
    if (ids.length === 0 || starting) return;
    setStarting(true);
    setError(null);
    try {
      const session = await api.startReviewSession(ids.slice(0, 5));
      router.push({
        pathname: '/sprint/[type]',
        params: { type: 'quick', mode: 'learn', reviewSession: JSON.stringify(session) },
      } as any);
    } catch (err: any) {
      setError(err?.message || 'Could not start review session.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Go back" style={styles.backBtn}>
          <Text style={styles.backText}>←</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>
          Review Queue ({dueCount} due)
        </Text>
      </View>

      <View style={styles.tabs} accessibilityRole="tablist">
        {FILTERS.map((f) => (
          <Pressable
            key={f.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === f.id }}
            style={[styles.tab, filter === f.id && styles.tabActive]}
            onPress={() => setFilter(f.id)}
          >
            <Text style={[styles.tabText, filter === f.id && styles.tabTextActive]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>

      {error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => load(filter)} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Loading review queue…</Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Nothing in {filter} right now.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {items.map((item) => {
            const selected = selectedIds.includes(item._id);
            return (
              <View key={item._id} style={styles.itemWrap}>
                <View style={styles.itemTopBar}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => toggleSelect(item._id)}
                    style={[styles.checkPill, selected && styles.checkPillActive]}
                  >
                    <Text style={styles.checkText}>{selected ? '✓ Selected' : 'Select'}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry now"
                    onPress={() => handleStart([item._id])}
                    style={styles.retryNowBtn}
                  >
                    <Text style={styles.retryNowText}>Retry now</Text>
                  </Pressable>
                </View>
                {item.snapshot ? (
                  <AnswerReview
                    item={item.snapshot}
                    sprintId={item.lastSprintId}
                    initialSaved={item.saved}
                    initialReported={item.reported}
                    initialReason={item.reason}
                  />
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}

      {selectedIds.length > 0 ? (
        <View style={styles.stickyFooter}>
          <Pressable
            disabled={starting}
            onPress={() => handleStart(selectedIds)}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {starting ? 'Starting…' : `Retry selected (${selectedIds.length}/5)`}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  backBtn: { padding: 8 },
  backText: { fontSize: 20, fontWeight: '700', color: colors.text },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 12 },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  tabActive: { backgroundColor: '#1A1411', borderColor: '#1A1411' },
  tabText: { fontSize: 13, fontWeight: '700', color: colors.text },
  tabTextActive: { color: '#FFFFFF' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  muted: { color: colors.textMuted, fontSize: 14 },
  errorText: { color: colors.duoRedDark, fontSize: 14, textAlign: 'center' },
  list: { padding: 16, paddingBottom: 96, gap: 12 },
  itemWrap: { gap: 6 },
  itemTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  checkPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: '#FFFFFF',
  },
  checkPillActive: { backgroundColor: '#E9FAF7', borderColor: '#0EB5A3' },
  checkText: { fontSize: 12, fontWeight: '700', color: colors.text },
  retryNowBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#0EB5A3',
  },
  retryNowText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  stickyFooter: { padding: 16, backgroundColor: colors.background, borderTopWidth: 1, borderColor: colors.cardBorder },
  primaryBtn: {
    backgroundColor: '#0EB5A3',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: duo.radiusButton,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
});
