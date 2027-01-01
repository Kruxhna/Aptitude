import React, { useCallback, useEffect, useState } from 'react';
import { svgHiddenProps } from '../../components/svgHiddenProps';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';
import type { LeagueTier } from '../../api';
import { useLeaderboardStore, type LeaderboardTab } from '../../stores/useLeaderboardStore';
import { usePathStore } from '../../stores/usePathStore';
import { useFeedback } from '../../services/FeedbackProvider';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { HomeButton } from '../../components/home/HomeButton';
import { ScallopedDivider } from '../../components/home/ScallopedDivider';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { LeaderboardPodiumCard } from '../../components/leaderboard/LeaderboardPodiumCard';
import { LeaguePromoCard } from '../../components/leaderboard/LeaguePromoCard';
import { LeagueTierModal } from '../../components/leaderboard/LeagueTierModal';

export default function LeaderboardScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const { feedback } = useFeedback();
  const { fontFamily, isReducedMotionActive: reducedMotion } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  // Granular atomic Zustand selectors
  const leaderboard = useLeaderboardStore((s) => s.leaderboard);
  const activeTab = useLeaderboardStore((s) => s.activeTab);
  const selectedLeague = useLeaderboardStore((s) => s.selectedLeague);
  const currentLeague = useLeaderboardStore((s) => s.currentLeague);
  const currentLeagueInfo = useLeaderboardStore((s) => s.currentLeagueInfo);
  const optedOut = useLeaderboardStore((s) => s.optedOut);
  const optedOutMessage = useLeaderboardStore((s) => s.optedOutMessage);
  const error = useLeaderboardStore(s => s.error);
  const isLoading = useLeaderboardStore((s) => s.isLoading);
  const fetchLeaderboard = useLeaderboardStore((s) => s.fetchLeaderboard);
  const setActiveTab = useLeaderboardStore((s) => s.setActiveTab);
  const setSelectedLeague = useLeaderboardStore((s) => s.setSelectedLeague);

  const pathNodes = usePathStore((s) => s.nodes);
  const pathStats = usePathStore((s) => s.stats);

  const [refreshing, setRefreshing] = useState(false);
  const [tierModalVisible, setTierModalVisible] = useState(false);

  const currentNode = pathNodes.find((n) => n.state === 'CURRENT');
  const activeTopic = currentNode?.topic || pathStats?.currentTopic || null;

  useEffect(() => {
    fetchLeaderboard().catch(() => {});
  }, [fetchLeaderboard]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    feedback.haptics?.lightTap?.();
    await fetchLeaderboard(true).catch(() => {});
    setRefreshing(false);
  }, [fetchLeaderboard, feedback]);

  const handleBack = useCallback(() => {
    feedback.haptics?.lightTap?.();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.push('/(tabs)' as any);
    }
  }, [feedback, router]);

  const handleSwitchTab = useCallback(
    (tab: LeaderboardTab) => {
      feedback.haptics?.lightTap?.();
      feedback.announce?.(tab === 'weekly' ? 'Showing weekly league standings' : 'Showing friends standings');
      setActiveTab(tab).catch(() => {});
    },
    [feedback, setActiveTab]
  );

  const handleSelectLeague = useCallback(
    (tier: LeagueTier) => {
      feedback.haptics?.lightTap?.();
      feedback.announce?.(`Showing ${tier} league leaderboard`);
      setSelectedLeague(tier).catch(() => {});
    },
    [feedback, setSelectedLeague]
  );

  const handleOpenTierModal = useCallback(() => {
    feedback.haptics?.lightTap?.();
    setTierModalVisible(true);
  }, [feedback]);

  const handleStartSprint = useCallback(() => {
    feedback.haptics?.mediumTap?.();
    feedback.audio?.sprintStart?.();
    router.push({
      pathname: '/sprint/[type]',
      params: currentNode?.id ? { type: 'standard', nodeId: currentNode.id } : { type: 'standard' },
    } as any);
  }, [feedback, router, currentNode]);

  const contentWidth = Math.min(520, Math.max(280, windowWidth - 32));

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      {/* Organic Background Teal Curves */}
      <View
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="none">
          <Path
            d="M0 110 Q 130 40 280 120 T 390 80 V 390 Q 220 330 0 420 Z"
            fill={HOME_COLORS.lbBlobTeal}
            opacity={0.75}
          />
          <Path
            d="M0 490 Q 160 420 390 520 V 660 H 0 Z"
            fill="#FFFFFF"
            opacity={0.05}
          />
        </Svg>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={HOME_COLORS.white} />
        }
      >
        <View style={[styles.topContainer, { width: contentWidth }]}>
          {/* Top Utility Header */}
          <View style={styles.headerRow}>
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={handleBack}
              accessibilityLabel="Back to home"
              testID="leaderboard-back-btn"
              style={styles.circleBtn}
            >
              <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path d="M15 6 7 12l8 6V6Z" fill={HOME_COLORS.white} strokeLinejoin="round" />
              </Svg>
            </HomeButton>

            <HomeButton
              reducedMotion={reducedMotion}
              onPress={handleOpenTierModal}
              accessibilityLabel="Open league tier selector"
              testID="leaderboard-tiers-btn"
              style={styles.circleBtn}
            >
              <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Circle cx={8} cy={8} r={2.4} fill={HOME_COLORS.white} />
                <Circle cx={16} cy={8} r={2.4} fill={HOME_COLORS.white} />
                <Circle cx={8} cy={16} r={2.4} fill={HOME_COLORS.white} />
                <Circle cx={16} cy={16} r={2.4} fill={HOME_COLORS.white} />
              </Svg>
            </HomeButton>
          </View>

          {/* Heading */}
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={[styles.title, typography.heading]}>
              Leaderboard
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/friends' as any);
                }}
                accessibilityLabel="Manage friends"
                testID="leaderboard-friends-btn"
                style={styles.tierBadgeBtn}
              >
                <Text style={[styles.tierBadgeText, typography.label]}>Friends +</Text>
              </HomeButton>
              {activeTab === 'weekly' && (
                <HomeButton
                  reducedMotion={reducedMotion}
                  onPress={handleOpenTierModal}
                  accessibilityLabel={`Viewing ${selectedLeague} tier. Tap to change`}
                  style={styles.tierBadgeBtn}
                >
                  <Text style={[styles.tierBadgeText, typography.label]}>{selectedLeague} Tier</Text>
                </HomeButton>
              )}
            </View>
          </View>

          {/* Segmented Control */}
          <View style={styles.segmentRow} accessibilityRole="tablist">
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={() => handleSwitchTab('weekly')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'weekly' }}
              accessibilityLabel="Weekly league leaderboard"
              testID="tab-weekly"
              style={[styles.segmentPill, activeTab === 'weekly' ? styles.segmentActive : styles.segmentInactive]}
            >
              <Text style={[styles.segmentText, typography.label, activeTab === 'weekly' ? styles.segmentTextActive : styles.segmentTextInactive]}>
                Weekly
              </Text>
            </HomeButton>

            <HomeButton
              reducedMotion={reducedMotion}
              onPress={() => handleSwitchTab('friends')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'friends' }}
              accessibilityLabel="Friends leaderboard"
              testID="tab-friends"
              style={[styles.segmentPill, activeTab === 'friends' ? styles.segmentActive : styles.segmentInactive]}
            >
              <Text style={[styles.segmentText, typography.label, activeTab === 'friends' ? styles.segmentTextActive : styles.segmentTextInactive]}>
                Friends
              </Text>
            </HomeButton>
          </View>

          {/* Podium / Standings Card */}
          {error ? <HomeButton onPress={onRefresh} accessibilityLabel="Retry leaderboard">
            <Text style={[styles.segmentTextInactive, typography.label]}>Standings unavailable · Retry</Text>
          </HomeButton> : <LeaderboardPodiumCard
            entries={leaderboard}
            activeTab={activeTab}
            isLoading={isLoading}
            optedOut={optedOut}
            optedOutMessage={optedOutMessage}
            typography={typography}
            reducedMotion={reducedMotion}
            onPressRow={() => {
              feedback.haptics?.lightTap?.();
              setTierModalVisible(true);
            }}
            onSwitchToWeekly={() => handleSwitchTab('weekly')}
            onOpenSettings={() => router.push('/(tabs)/settings' as any)}
          />}
        </View>

        {/* Bottom Scalloped Cream Sheet & Promo Card */}
        <View style={styles.bottomSection}>
          <ScallopedDivider
            topColor="transparent"
            bottomColor={HOME_COLORS.sheetCream}
            notchColor={HOME_COLORS.white}
          />
          <View style={[styles.creamSheet, { paddingBottom: Math.max(116, bottom + 96) }]}>
            <View style={{ width: contentWidth, alignSelf: 'center' }}>
              {currentLeagueInfo && !error && <LeaguePromoCard
                leagueInfo={currentLeagueInfo}
                activeTopic={activeTopic}
                typography={typography}
                reducedMotion={reducedMotion}
                onPressLearnMore={handleOpenTierModal}
                onPressCard={handleStartSprint}
              />}
            </View>
          </View>
        </View>
      </ScrollView>

      <LeagueTierModal
        visible={tierModalVisible}
        selectedLeague={selectedLeague}
        currentLeague={currentLeague}
        typography={typography}
        reducedMotion={reducedMotion}
        onSelectLeague={handleSelectLeague}
        onStartSprint={handleStartSprint}
        onClose={() => setTierModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: HOME_COLORS.lbCanvasTeal,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingTop: 8,
  },
  topContainer: {
    alignSelf: 'center',
    gap: 16,
    paddingBottom: 22,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: HOME_COLORS.lbGlassTeal,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    color: HOME_COLORS.white,
    fontSize: 30,
    letterSpacing: -0.6,
  },
  tierBadgeBtn: {
    backgroundColor: HOME_COLORS.lbGlassTeal,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    minHeight: 44,
  },
  tierBadgeText: {
    color: HOME_COLORS.white,
    fontSize: 12,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 10,
  },
  segmentPill: {
    flex: 1,
    height: 46,
    borderRadius: 999,
  },
  segmentActive: {
    backgroundColor: HOME_COLORS.white,
  },
  segmentInactive: {
    backgroundColor: HOME_COLORS.lbGlassTeal,
  },
  segmentText: {
    fontSize: 15,
  },
  segmentTextActive: {
    color: HOME_COLORS.inkPrimary,
  },
  segmentTextInactive: {
    color: HOME_COLORS.white,
  },
  bottomSection: {
    width: '100%',
    flexGrow: 1,
  },
  creamSheet: {
    flex: 1,
    backgroundColor: HOME_COLORS.sheetCream,
    paddingTop: 8,
    paddingHorizontal: 16,
  },
});
