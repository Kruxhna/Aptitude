import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { api, type SprintHistoryItem } from '../api';
import { colors, duo } from '../theme';

export default function SprintHistoryScreen() {
  const router = useRouter();
  const [items, setItems] = useState<SprintHistoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cursor?: string | null) => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getSprintHistory(cursor);
      setItems((prev) => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
    } catch (err: any) {
      setError(err?.message || 'Could not load sprint history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>History</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading && items.length === 0 ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
        ) : error && items.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void load()} accessibilityRole="button">
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.center}>
            <Text style={styles.emptyText}>No completed sprints yet.</Text>
          </View>
        ) : (
          items.map((item) => {
            const pct = Math.round((item.accuracy || 0) * 100);
            const dateLabel = item.completedAt
              ? new Date(item.completedAt).toLocaleString()
              : 'Unknown date';
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.card}
                accessibilityRole="button"
                onPress={() => {
                  const targetId = item.sprintId || item.id;
                  router.push({ pathname: '/sprint/results' as any, params: { sprintId: targetId } });
                }}
              >
                <View style={styles.cardTop}>
                  <Text style={styles.cardTitle}>
                    {item.mode === 'learn' ? 'Learn' : 'Ranked'} · {item.totalCorrect}/{item.totalQuestions} ({pct}%)
                  </Text>
                  <Text style={[styles.badge, !item.verified && styles.badgeUnverified]}>
                    {item.verified ? (item.rated ? 'Rated' : 'Saved') : 'Unverified'}
                  </Text>
                </View>
                <Text style={styles.cardSub}>
                  {dateLabel} · +{item.xpEarned} XP
                </Text>
              </TouchableOpacity>
            );
          })
        )}

        {nextCursor ? (
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => void load(nextCursor)}
            disabled={loading}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>{loading ? 'Loading…' : 'Load more'}</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  backText: { color: colors.primary, fontWeight: '700', fontSize: 15 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  content: { padding: 16, gap: 10 },
  center: { alignItems: 'center', marginTop: 48, gap: 12 },
  errorText: { color: colors.duoRed, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: colors.textMuted, fontSize: 15 },
  retryBtn: {
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.cardBorder,
    backgroundColor: '#FFFFFF',
  },
  retryText: { color: colors.text, fontWeight: '700' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    padding: 14,
    gap: 4,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  cardSub: { fontSize: 12, color: colors.textMuted },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.duoGreenDark,
    backgroundColor: colors.duoGreenLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  badgeUnverified: {
    color: colors.textMuted,
    backgroundColor: colors.backgroundSoft,
  },
});
