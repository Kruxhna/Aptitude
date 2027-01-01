import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { svgHiddenProps } from '../../components/svgHiddenProps';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import {
  api,
  type CurrentLeagueResponse,
  type HistoryResponse,
  type ProgressResponse,
} from '../../api';
import { useUserStore, type UserElo } from '../../stores/useUserStore';
import { usePathStore, type PathStats } from '../../stores/usePathStore';
import { useFeedback } from '../../services/FeedbackProvider';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { SprintyMascot } from '../../components/SprintyMascot';
import { HomeButton } from '../../components/home/HomeButton';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { ProfileHeroBanner } from '../../components/profile/ProfileHeroBanner';
import { ProfileCornerScoopCard } from '../../components/profile/ProfileCornerScoopCard';
import { ProgressPerformanceCard } from '../../components/profile/ProgressPerformanceCard';

const SKILLS_ORDER = [
  { key: 'verbal', label: 'Verbal', accent: HOME_COLORS.lavenderAccent },
  { key: 'quantitative', label: 'Quantitative', accent: HOME_COLORS.peachAccent },
  { key: 'logical', label: 'Logical', accent: HOME_COLORS.tealDome },
  { key: 'spatial', label: 'Spatial', accent: HOME_COLORS.promoPink },
] as const;

const GENERIC_NAMES = new Set(['gate aspirant', 'anonymous', 'user', 'guest']);

export function deriveProfileDashboardMetrics(params: {
  displayName?: string | null;
  elo: UserElo;
  totalXp: number;
  currentStreak: number;
  freezesAvailable: number;
  achievementsCount: number;
  lastActiveAt?: string | null;
  pathStats: PathStats | null;
  progress: ProgressResponse | null;
  history: HistoryResponse | null;
}) {
  const {
    displayName,
    elo,
    totalXp,
    currentStreak,
    freezesAvailable,
    achievementsCount,
    pathStats,
    progress,
    history,
  } = params;

  const trimmed = typeof displayName === 'string' ? displayName.trim() : '';
  const firstName =
    trimmed && !GENERIC_NAMES.has(trimmed.toLowerCase())
      ? trimmed.split(/\s+/)[0]
      : 'Aspirant';

  const skillCards = SKILLS_ORDER.map(({ key, label, accent }) => {
    const serverSkill = progress?.skills?.[key];
    const rating = Math.round(serverSkill?.elo ?? elo[key] ?? 1000);
    const normalizedScore =
      typeof serverSkill?.score === 'number'
        ? Math.max(0, Math.min(100, Math.round(serverSkill.score)))
        : Math.max(0, Math.min(100, Math.round(((rating - 800) / 600) * 100)));
    return { key, label, elo: rating, score: normalizedScore, accent };
  });

  const overallMastery = Math.round(
    skillCards.reduce((sum, s) => sum + s.score, 0) / skillCards.length
  );
  const avgElo = Math.round(
    skillCards.reduce((sum, s) => sum + s.elo, 0) / skillCards.length
  );

  // Count distinct recorded history days across skills
  const historyDays = new Set<string>();
  const rawHistory = history?.history;
  if (rawHistory && !Array.isArray(rawHistory) && typeof rawHistory === 'object') {
    Object.values(rawHistory).forEach((list) => {
      if (Array.isArray(list)) {
        list.forEach((pt: any) => {
          if (pt?.date) historyDays.add(pt.date);
        });
      }
    });
  }

  const completedPathLessons = pathStats?.completedCount ?? 0;
  const lessonsCount = completedPathLessons > 0 ? completedPathLessons : historyDays.size;

  const totalActiveMs = Array.isArray(history?.daily)
    ? history!.daily.reduce(
        (sum, d) => sum + (Number.isFinite(d?.activeMs) ? Math.max(0, d.activeMs) : 0),
        0
      )
    : 0;
  const studyMinutes = Math.round(totalActiveMs / 60000);

  const hasUnreadNotification = achievementsCount > 0 || freezesAvailable > 0 || currentStreak === 0;

  return {
    firstName,
    overallMastery,
    avgElo,
    lessonsCount,
    studyMinutes,
    skillCards,
    hasUnreadNotification,
  };
}

export default function DashboardScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const { feedback } = useFeedback();
  const { fontFamily, isReducedMotionActive: reducedMotion } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const displayName = useUserStore((s) => s.displayName);
  const userElo = useUserStore((s) => s.elo);
  const totalXp = useUserStore((s) => s.totalXp);
  const gems = useUserStore((s) => s.gems);
  const currentStreak = useUserStore((s) => s.currentStreak);
  const freezesAvailable = useUserStore((s) => s.freezesAvailable);
  const achievements = useUserStore((s) => s.achievements);
  const currentLeague = useUserStore((s) => s.currentLeague);
  const battlesOptedOut = useUserStore((s) => s.socialOptOut?.battles ?? false);
  const lastActiveAt = useUserStore((s) => s.lastActiveAt);
  const fetchUserProfile = useUserStore((s) => s.fetchUserProfile);

  const pathNodes = usePathStore((s) => s.nodes);
  const pathStats = usePathStore((s) => s.stats);
  const fetchPathTree = usePathStore((s) => s.fetchPathTree);

  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [leagueInfo, setLeagueInfo] = useState<CurrentLeagueResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);

  const loadProfileAnalytics = useCallback(
    async (forceRefresh = false) => {
      const [, , progRes, histRes, leagueRes] = await Promise.allSettled([
        fetchUserProfile(),
        fetchPathTree(forceRefresh),
        api.getProgress(),
        api.getHistory(),
        api.getCurrentLeague(),
      ]);
      if (progRes.status === 'fulfilled' && progRes.value) setProgress(progRes.value);
      if (histRes.status === 'fulfilled' && histRes.value) setHistory(histRes.value);
      if (leagueRes.status === 'fulfilled' && leagueRes.value) setLeagueInfo(leagueRes.value);
    },
    [fetchUserProfile, fetchPathTree]
  );

  useEffect(() => {
    loadProfileAnalytics(false).catch(() => {});
  }, [loadProfileAnalytics]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    feedback.haptics?.lightTap?.();
    await loadProfileAnalytics(true).catch(() => {});
    setRefreshing(false);
  }, [feedback, loadProfileAnalytics]);

  const metrics = useMemo(
    () =>
      deriveProfileDashboardMetrics({
        displayName,
        elo: userElo,
        totalXp,
        currentStreak,
        freezesAvailable,
        achievementsCount: achievements.length,
        lastActiveAt,
        pathStats,
        progress,
        history,
      }),
    [
      displayName,
      userElo,
      totalXp,
      currentStreak,
      freezesAvailable,
      achievements.length,
      lastActiveAt,
      pathStats,
      progress,
      history,
    ]
  );

  const currentNode = pathNodes.find((n) => n.state === 'CURRENT');
  const activeNodeId = currentNode?.id || pathStats?.currentNodeId;
  const activeLeague = leagueInfo?.currentLeague || currentLeague || 'Bronze';

  const handleLaunchOlympiad = useCallback(() => {
    feedback.haptics?.mediumTap?.();
    feedback.audio?.sprintStart?.();
    router.push({
      pathname: '/sprint/[type]',
      params: { type: 'standard' },
    } as any);
  }, [feedback, router]);

  const contentWidth = Math.min(520, Math.max(280, windowWidth - 32));

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(116, bottom + 96) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={HOME_COLORS.olympiadBg}
          />
        }
      >
        <View style={[styles.container, { width: contentWidth }]}>
          {/* Top User Header */}
          <View style={styles.headerRow}>
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={() => {
                feedback.haptics?.lightTap?.();
                router.push('/wardrobe' as any);
              }}
              accessibilityLabel="Open SPRINTY wardrobe"
              testID="profile-avatar-btn"
              style={styles.avatarCircle}
            >
              <SprintyMascot size="sm" overrideEmotion="IDLE_HOVER" />
            </HomeButton>

            <View style={styles.headerTextCol}>
              <Text numberOfLines={1} style={[styles.helloText, typography.heading]}>
                Hello, {metrics.firstName}
              </Text>
              <View style={styles.progressSubRow}>
                <Svg width={14} height={14} viewBox="0 0 24 24" {...svgHiddenProps}>
                  <Path d="M13 2 4 14h7l-1 8 10-12h-7l1-8Z" fill={HOME_COLORS.olympiadBg} />
                </Svg>
                <Text style={[styles.progressSubText, typography.body]}>
                  Skill estimate: <Text style={typography.label}>{metrics.overallMastery}%</Text>
                </Text>
              </View>
            </View>

            <HomeButton
              reducedMotion={reducedMotion}
              onPress={() => {
                feedback.haptics?.lightTap?.();
                setNotifVisible(true);
              }}
              accessibilityLabel="View achievements and streak notifications"
              testID="profile-bell-btn"
              style={styles.bellCircle}
            >
              <Svg width={21} height={21} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path
                  d="M15 17H5l1.4-1.4A2 2 0 0 0 7 14.2V10a5 5 0 0 1 10 0v4.2a2 2 0 0 0 .6 1.4L19 17h-4Zm-1 0a2 2 0 1 1-4 0"
                  stroke={HOME_COLORS.inkPrimary}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </Svg>
              {metrics.hasUnreadNotification && <View style={styles.bellBadgeDot} />}
            </HomeButton>
          </View>

          {/* Hero Olympiad Card */}
          <ProfileHeroBanner
            leagueName={activeLeague}
            typography={typography}
            reducedMotion={reducedMotion}
            onPressAction={handleLaunchOlympiad}
          />

          {/* 2-Column Corner Scoop KPI Row */}
          <View style={styles.kpiRow}>
            <ProfileCornerScoopCard
              label="Lessons"
              value={metrics.lessonsCount}
              surfaceColor={HOME_COLORS.peachSurface}
              accentColor={HOME_COLORS.peachAccent}
              icon="checklist"
              typography={typography}
              reducedMotion={reducedMotion}
              testID="profile-kpi-lessons"
              onPress={() => {
                feedback.haptics?.lightTap?.();
                router.push('/(tabs)/sprint' as any);
              }}
            />
            <ProfileCornerScoopCard
              label="Minutes"
              value={metrics.studyMinutes}
              surfaceColor={HOME_COLORS.lavenderSurface}
              accentColor={HOME_COLORS.lavenderAccent}
              icon="clock"
              typography={typography}
              reducedMotion={reducedMotion}
              testID="profile-kpi-minutes"
              onPress={() => {
                feedback.haptics?.lightTap?.();
                setNotifVisible(true);
              }}
            />
          </View>

          {/* Stepped Ribbon Progress Performance Card */}
          <ProgressPerformanceCard
            history={history}
            progress={progress}
            typography={typography}
            reducedMotion={reducedMotion}
            onSelectColumn={(col) => {
              feedback.haptics?.lightTap?.();
              feedback.announce?.(`${col.label}: ${col.sublabel}`);
            }}
            onToggleMode={(nextMode) => {
              feedback.haptics?.lightTap?.();
              feedback.announce?.(
                nextMode === 'skills'
                  ? 'Showing skill mastery breakdown'
                  : 'Showing monthly lessons performance'
              );
            }}
          />

          {/* Below-Fold Skill ELO Breakdown */}
          <View style={styles.skillsCard} testID="profile-skill-breakdown">
            <View style={styles.skillsHeader}>
              <Text style={[styles.skillsTitle, typography.heading]}>Skill ELO Breakdown</Text>
              <Text style={[styles.avgEloPill, typography.label]}>Skill estimate · Avg {metrics.avgElo}</Text>
            </View>

            <View style={styles.skillsGrid}>
              {metrics.skillCards.map((skill) => (
                <View key={skill.key} style={styles.skillItem}>
                  <View style={styles.skillTop}>
                    <Text style={[styles.skillName, typography.label]}>{skill.label}</Text>
                    <Text style={[styles.skillScore, typography.body]}>
                      {skill.elo} ({skill.score}%)
                    </Text>
                  </View>
                  <View style={styles.skillBarTrack}>
                    <View
                      style={[
                        styles.skillBarFill,
                        { width: `${skill.score}%`, backgroundColor: skill.accent },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Quick Actions & Streak/Gems Summary */}
          <View style={styles.quickRow}>
            <View style={styles.quickSummary}>
              <Text style={[styles.quickSummaryTitle, typography.label]}>
                🔥 {currentStreak}d streak · 💎 {gems} gems
              </Text>
              <Text style={[styles.quickSummarySub, typography.body]}>
                {totalXp.toLocaleString()} XP earned · {freezesAvailable} freeze ready
              </Text>
            </View>
            <View style={styles.quickButtons}>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/history' as any);
                }}
                accessibilityLabel="Open Sprint History"
                testID="profile-history-cta"
                style={styles.secondaryQuickBtn}
              >
                <Text style={[styles.secondaryQuickText, typography.label]}>History</Text>
              </HomeButton>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/review' as any);
                }}
                accessibilityLabel="Open Review Queue"
                testID="profile-review-cta"
                style={styles.secondaryQuickBtn}
              >
                <Text style={[styles.secondaryQuickText, typography.label]}>Review</Text>
              </HomeButton>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/shop' as any);
                }}
                accessibilityLabel="Open Gem Shop and Boosts"
                testID="profile-shop-cta"
                style={styles.secondaryQuickBtn}
              >
                <Text style={[styles.secondaryQuickText, typography.label]}>Shop</Text>
              </HomeButton>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/achievements' as any);
                }}
                accessibilityLabel="Open Achievements and Badges"
                testID="profile-achievements-cta"
                style={styles.secondaryQuickBtn}
              >
                <Text style={[styles.secondaryQuickText, typography.label]}>Badges</Text>
              </HomeButton>
              {!battlesOptedOut && (
                <HomeButton
                  reducedMotion={reducedMotion}
                  onPress={() => {
                    feedback.haptics?.lightTap?.();
                    router.push('/battle' as any);
                  }}
                  accessibilityLabel="Open 1v1 Battle Arena"
                  testID="profile-battle-cta"
                  style={styles.secondaryQuickBtn}
                >
                  <Text style={[styles.secondaryQuickText, typography.label]}>Battles</Text>
                </HomeButton>
              )}
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/wardrobe' as any);
                }}
                accessibilityLabel="Open SPRINTY Wardrobe"
                testID="profile-wardrobe-cta"
                style={styles.wardrobeBtn}
              >
                <Text style={[styles.wardrobeBtnText, typography.label]}>Wardrobe</Text>
              </HomeButton>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Achievements & Streak Modal */}
      <Modal
        visible={notifVisible}
        transparent
        animationType={reducedMotion ? 'none' : 'fade'}
        onRequestClose={() => setNotifVisible(false)}
        accessibilityViewIsModal={true}
      >
        <View style={styles.modalBackdrop} accessibilityViewIsModal>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setNotifVisible(false)}
            accessible={false}
          />
          <View style={styles.modalSheet} testID="profile-notifications-modal">
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={[styles.modalTitle, typography.heading]}>
                Activity & Streak
              </Text>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => setNotifVisible(false)}
                accessibilityLabel="Close notifications"
                style={styles.modalCloseBtn}
              >
                <Text style={[styles.modalCloseText, typography.label]}>Done</Text>
              </HomeButton>
            </View>

            <View style={styles.modalMetricCard}>
              <Text style={[styles.modalCardHeading, typography.label]}>
                Daily Streak: {currentStreak} days 🔥
              </Text>
              <Text style={[styles.modalCardCopy, typography.body]}>
                {freezesAvailable > 0
                  ? `${freezesAvailable} streak freeze available to protect your streak.`
                  : 'Complete a sprint today to protect your streak.'}
              </Text>
            </View>

            <View style={styles.modalMetricCard}>
              <Text style={[styles.modalCardHeading, typography.label]}>
                {activeLeague} League · {totalXp.toLocaleString()} XP
              </Text>
              <Text style={[styles.modalCardCopy, typography.body]}>
                {achievements.length > 0
                  ? `${achievements.length} achievement(s) unlocked.`
                  : 'Complete sprints cleanly under par time to unlock league promotions and badges.'}
              </Text>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: HOME_COLORS.profileCanvas,
  },
  scrollContent: {
    paddingTop: 12,
    alignItems: 'center',
  },
  container: {
    gap: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: HOME_COLORS.profileAvatarBg,
    overflow: 'hidden',
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  helloText: {
    color: '#111318',
    fontSize: 22,
    letterSpacing: -0.4,
  },
  progressSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  progressSubText: {
    color: HOME_COLORS.inkMuted,
    fontSize: 13,
  },
  bellCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: HOME_COLORS.white,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.profileBellBorder,
  },
  bellBadgeDot: {
    position: 'absolute',
    top: 12,
    right: 13,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: HOME_COLORS.profileNotifDot,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.white,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 14,
  },
  skillsCard: {
    width: '100%',
    backgroundColor: HOME_COLORS.neutralCard,
    borderRadius: 28,
    padding: 20,
    gap: 14,
  },
  skillsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skillsTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 18,
  },
  avgEloPill: {
    color: HOME_COLORS.olympiadBg,
    backgroundColor: HOME_COLORS.lavenderSurface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
    overflow: 'hidden',
  },
  skillsGrid: {
    gap: 10,
  },
  skillItem: {
    gap: 4,
  },
  skillTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  skillName: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 13,
  },
  skillScore: {
    color: HOME_COLORS.inkMuted,
    fontSize: 12,
  },
  skillBarTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: HOME_COLORS.profileBellBorder,
    overflow: 'hidden',
  },
  skillBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: HOME_COLORS.lavenderSurface,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 12,
  },
  quickSummary: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  quickSummaryTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
  quickSummarySub: {
    color: HOME_COLORS.inkMuted,
    fontSize: 12,
  },
  quickButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
  },
  secondaryQuickBtn: {
    backgroundColor: HOME_COLORS.white,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME_COLORS.profileBellBorder,
  },
  secondaryQuickText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 13,
  },
  wardrobeBtn: {
    backgroundColor: HOME_COLORS.olympiadBg,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
  wardrobeBtnText: {
    color: HOME_COLORS.white,
    fontSize: 13,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,31,41,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: HOME_COLORS.profileCanvas,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 22,
  },
  modalCloseBtn: {
    backgroundColor: HOME_COLORS.lavenderSurface,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  modalCloseText: {
    color: HOME_COLORS.olympiadBg,
    fontSize: 14,
  },
  modalMetricCard: {
    backgroundColor: HOME_COLORS.neutralCard,
    borderRadius: 20,
    padding: 14,
    gap: 4,
  },
  modalCardHeading: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 15,
  },
  modalCardCopy: {
    color: HOME_COLORS.inkMuted,
    fontSize: 13,
  },
});
