import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { api, SprintSubmissionResponse } from '../../api';
import { useUserStore } from '../../stores/useUserStore';
import {
  AchievementUnlockModal,
  type UnlockedBadgeSummary,
} from '../../components/achievements/AchievementUnlockModal';
import { SkillBadge } from '../../components/SkillBadge';
import { AnswerReview } from '../../components/sprint/AnswerReview';
import { SprintyMascot } from '../../components/SprintyMascot';
import { colors, duo } from '../../theme';

export default function SprintResultsScreen() {
  const { sprintId, data } = useLocalSearchParams<{ sprintId?: string; data?: string }>();
  const router = useRouter();

  const [fetchedResult, setFetchedResult] = useState<(SprintSubmissionResponse & { verified?: boolean }) | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState<boolean>(Boolean(sprintId));
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [newBadges, setNewBadges] = useState<UnlockedBadgeSummary[]>([]);
  const shownUnlockRef = useRef(false);
  const priorIdsRef = useRef<Set<string>>(
    new Set((useUserStore.getState().achievements || []).map((a) => a.id))
  );

  useEffect(() => {
    if (!sprintId) return;
    let active = true;
    setLoadingReceipt(true);
    setReceiptError(null);
    api
      .getSprintHistoryDetail(sprintId)
      .then((receipt) => {
        if (active) setFetchedResult(receipt);
      })
      .catch((err: any) => {
        if (active) setReceiptError(err?.message || 'Could not load saved sprint receipt.');
      })
      .finally(() => {
        if (active) setLoadingReceipt(false);
      });
    return () => {
      active = false;
    };
  }, [sprintId]);

  let resultsData: (SprintSubmissionResponse & { verified?: boolean }) | null = fetchedResult;
  if (!resultsData && !sprintId && data) {
    try {
      resultsData = JSON.parse(data);
    } catch (e) {
      console.error('Failed to parse results data:', e);
    }
  }

  useEffect(() => {
    if (!resultsData) return;
    let active = true;
    const timer = setTimeout(async () => {
      if (!active || shownUnlockRef.current) return;
      try {
        const me = await api.getUserMe();
        if (!active || shownUnlockRef.current) return;
        const latest = Array.isArray(me.achievements) ? me.achievements : [];
        const unlocked = latest.filter((a) => a?.id && !priorIdsRef.current.has(a.id));
        useUserStore.getState().setUserFromResponse(me);
        if (unlocked.length > 0) {
          shownUnlockRef.current = true;
          setNewBadges(unlocked);
        }
      } catch {
        // Ignore offline/network failures on badge refresh
      }
    }, 800);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [Boolean(resultsData)]);

  if (loadingReceipt) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.heroSub}>Loading saved receipt…</Text>
      </View>
    );
  }

  if (!resultsData) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>{receiptError || 'No results data found.'}</Text>
        <TouchableOpacity
          style={styles.doneBtn}
          onPress={() => router.replace('/(tabs)' as any)}
        >
          <Text style={styles.doneBtnText}>Return to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const accuracyPct = Math.round((resultsData.accuracy || 0) * 100);
  const isGreatScore = accuracyPct >= 80;
  const isOkScore = accuracyPct >= 50 && accuracyPct < 80;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* ── Hero Card (Duolingo celebration) ── */}
      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: isGreatScore
              ? colors.duoGreenLight
              : isOkScore
              ? '#FFF4CC'
              : colors.duoRedLight,
            borderColor: isGreatScore
              ? colors.duoGreen
              : isOkScore
              ? colors.duoGold
              : colors.duoRed,
            borderBottomColor: isGreatScore
              ? colors.duoGreenDark
              : isOkScore
              ? colors.duoGoldDark
              : colors.duoRedDark,
          },
        ]}
      >
        {/* SPRINTY Mascot Hero Celebration */}
        <SprintyMascot
          size="lg"
          overrideEmotion={isGreatScore ? 'EXCITED_JUMP' : 'IDLE_HOVER'}
        />

        <Text
          style={[
            styles.heroTitle,
            {
              color: isGreatScore
                ? colors.duoGreenDark
                : isOkScore
                ? colors.duoGoldDark
                : colors.duoRedDark,
            },
          ]}
        >
          {isGreatScore
            ? 'Excellent!'
            : isOkScore
            ? 'Good effort!'
            : 'Keep practicing!'}
        </Text>

        <Text style={styles.accuracyBig}>{accuracyPct}%</Text>
        <Text style={styles.heroSub}>
          {resultsData.totalCorrect} of {resultsData.totalQuestions} Correct
        </Text>
      </View>

      {/* ── XP, Gems & Streak Row ── */}
      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <Text style={styles.metricEmoji}>⚡</Text>
          <Text style={styles.metricValue}>+{resultsData.xpEarned}</Text>
          <Text style={styles.metricLabel}>XP Earned</Text>
        </View>
        {(resultsData.gemsEarned || 0) > 0 && (
          <View style={styles.metricCard}>
            <Text style={styles.metricEmoji}>💎</Text>
            <Text style={styles.metricValue}>+{resultsData.gemsEarned}</Text>
            <Text style={styles.metricLabel}>Gems Earned</Text>
          </View>
        )}
        <View style={styles.metricCard}>
          <Text style={styles.metricEmoji}>🔥</Text>
          <Text style={styles.metricValue}>
            {resultsData.streak?.currentStreak || 1}
          </Text>
          <Text style={styles.metricLabel}>Day Streak</Text>
        </View>
      </View>

      {/* ── Skill ELO Deltas ── */}
      <Text style={styles.sectionTitle}>
        {resultsData.rated === false ? 'SKILL ELO ADJUSTMENTS · UNRATED' : 'SKILL ELO ADJUSTMENTS'}
      </Text>
      <View style={styles.deltasRow}>
        {Object.entries(resultsData.ratingDeltas || {}).map(
          ([skill, delta]: [string, any]) => {
            const numDelta = Number(delta) || 0;
            const isPositive = numDelta > 0;
            const isNegative = numDelta < 0;
            return (
              <View key={skill} style={styles.deltaCard}>
                <SkillBadge skill={skill as any} />
                <Text
                  style={[
                    styles.deltaValue,
                    isPositive && styles.deltaPositive,
                    isNegative && styles.deltaNegative,
                  ]}
                >
                  {isPositive ? `+${numDelta}` : numDelta === 0 ? '±0' : `${numDelta}`}
                </Text>
              </View>
            );
          }
        )}
      </View>

      {/* ── Answer Review ── */}
      <Text style={styles.sectionTitle}>ANSWER REVIEW</Text>
      {resultsData.verified === false ? (
        <View style={styles.reviewCard}>
          <Text style={styles.reviewDetail}>Unverified legacy session — detailed answer snapshots are unavailable.</Text>
        </View>
      ) : (
        (resultsData.results || []).map((item: any, idx: number) => (
          <AnswerReview
            key={item.questionId || idx}
            item={item}
            sprintId={resultsData.sprintId || sprintId || null}
            onRetryMissed={() => router.push('/review' as any)}
          />
        ))
      )}

      {/* ── Done Button (Duolingo 3D) ── */}
      <TouchableOpacity
        style={styles.doneBtn}
        activeOpacity={0.85}
        onPress={() => router.replace('/(tabs)' as any)}
      >
        <Text style={styles.doneBtnText}>CONTINUE</Text>
      </TouchableOpacity>
      <AchievementUnlockModal
    visible={newBadges.length > 0}
    badges={newBadges}
    onClose={() => setNewBadges([])}
  />
</ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    color: colors.duoRed,
    fontSize: 16,
    marginBottom: 16,
    fontWeight: '700',
  },

  // ── Hero Card ──
  heroCard: {
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderBottomWidth: duo.depthButton,
    padding: 28,
    alignItems: 'center',
    marginBottom: 20,
  },
  heroMascot: {
    width: 80,
    height: 80,
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 4,
  },
  accuracyBig: {
    fontSize: 52,
    fontWeight: '700',
    color: colors.text,
    marginVertical: 4,
  },
  heroSub: {
    fontSize: duo.fontBody,
    fontWeight: '700',
    color: colors.textDark,
  },

  // ── Metrics Row ──
  metricsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 24,
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    borderBottomWidth: duo.depthCard + 2,
    borderBottomColor: '#D5D5D5',
    paddingVertical: 16,
    alignItems: 'center',
  },
  metricEmoji: {
    fontSize: 24,
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  metricLabel: {
    fontSize: duo.fontSmall,
    fontWeight: '700',
    color: colors.textMuted,
    marginTop: 2,
  },

  // ── Section ──
  sectionTitle: {
    fontSize: duo.fontCaption,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 1,
    marginBottom: 12,
  },

  // ── Deltas ──
  deltasRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 24,
  },
  deltaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    borderBottomWidth: duo.depthCard + 2,
    borderBottomColor: '#D5D5D5',
    padding: 12,
    width: '47%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  deltaValue: {
    color: colors.textMuted,
    fontWeight: '700',
    fontSize: 14,
  },
  deltaPositive: {
    color: colors.duoGreen,
  },
  deltaNegative: {
    color: colors.duoRed,
  },

  // ── Review Cards ──
  reviewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    borderBottomWidth: duo.depthCard + 2,
    borderBottomColor: '#D5D5D5',
    padding: 16,
    marginBottom: 12,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  reviewStatus: {
    fontSize: 14,
    fontWeight: '700',
  },
  reviewDetail: {
    color: colors.text,
    fontSize: 14,
    marginTop: 4,
  },
  labelBold: {
    fontWeight: '700',
    color: colors.textMuted,
  },
  explanationBox: {
    backgroundColor: colors.backgroundSoft,
    borderRadius: duo.radiusProgress,
    padding: 10,
    marginTop: 10,
  },
  explanationTitle: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  explanationText: {
    color: colors.text,
    fontSize: duo.fontCaption,
    lineHeight: 18,
  },

  // ── Done Button (3D) ──
  doneBtn: {
    backgroundColor: colors.duoGreen,
    borderRadius: duo.radiusButton,
    borderBottomWidth: duo.depthButton,
    borderBottomColor: colors.duoGreenDark,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 16,
    letterSpacing: 1,
  },
});
