import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useUserStore } from '../stores/useUserStore';
import { useAccessibility } from '../services/AccessibilityProvider';
import { useFeedback } from '../services/FeedbackProvider';
import { HomeButton } from '../components/home/HomeButton';
import { HOME_COLORS } from '../components/home/homeTheme';
import { useHomeTypography } from '../components/home/useHomeTypography';
import { buildAchievementViews } from '../components/achievements/achievementsData';
import { AchievementBadgeCard } from '../components/achievements/AchievementBadgeCard';

export default function AchievementsScreen() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { fontFamily, isReducedMotionActive } = useAccessibility();
  const { feedback } = useFeedback();
  const typography = useHomeTypography(fontFamily);

  const achievements = useUserStore((s) => s.achievements);
  const currentStreak = useUserStore((s) => s.currentStreak);
  const battleWins = useUserStore((s) => s.battleStats?.wins ?? 0);

  const badges = useMemo(
    () =>
      buildAchievementViews({
        unlocked: achievements,
        currentStreak,
        battleWins,
      }),
    [achievements, currentStreak, battleWins]
  );

  const earnedCount = badges.filter((b) => b.earned).length;
  const gemsEarned = badges
    .filter((b) => b.earned)
    .reduce((sum, b) => sum + b.gemReward, 0);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <HomeButton
          reducedMotion={isReducedMotionActive}
          onPress={() => {
            feedback.haptics?.lightTap?.();
            if (router.canGoBack()) router.back();
            else router.push('/(tabs)/dashboard' as any);
          }}
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Text style={[styles.backText, typography.heading]}>‹</Text>
        </HomeButton>
        <Text accessibilityRole="header" style={[styles.headerTitle, typography.heading]}>
          Achievements
        </Text>
        <View style={styles.countPill}>
          <Text style={[styles.countText, typography.label]}>
            {earnedCount} / {badges.length}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(40, bottom + 24) }]}
      >
        <View style={styles.container}>
          <View style={styles.summaryCard}>
            <View>
              <Text style={[styles.summaryLabel, typography.body]}>Badges Unlocked</Text>
              <Text style={[styles.summaryValue, typography.heading]}>
                {earnedCount} of {badges.length}
              </Text>
            </View>
            <View style={styles.summaryRight}>
              <Text style={[styles.summaryLabel, typography.body]}>Badge Rewards</Text>
              <Text style={[styles.summaryReward, typography.heading]}>💎 +{gemsEarned}</Text>
            </View>
          </View>

          <View style={styles.list}>
            {badges.map((badge) => (
              <AchievementBadgeCard key={badge.id} badge={badge} typography={typography} />
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME_COLORS.profileCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: HOME_COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.profileBellBorder,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: HOME_COLORS.neutralCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { color: HOME_COLORS.inkPrimary, fontSize: 22, lineHeight: 24 },
  headerTitle: { color: HOME_COLORS.inkPrimary, fontSize: 20 },
  countPill: {
    backgroundColor: HOME_COLORS.settingsMintBadgeBg,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  countText: { color: HOME_COLORS.settingsMintText, fontSize: 13 },
  scroll: { paddingHorizontal: 16, paddingTop: 16, alignItems: 'center' },
  container: { width: '100%', maxWidth: 520, gap: 14 },
  summaryCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: HOME_COLORS.olympiadBg,
    borderRadius: 24,
    padding: 18,
  },
  summaryRight: { alignItems: 'flex-end' },
  summaryLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  summaryValue: { color: HOME_COLORS.white, fontSize: 22 },
  summaryReward: { color: HOME_COLORS.olympiadHighlight, fontSize: 20 },
  list: { gap: 10 },
});
