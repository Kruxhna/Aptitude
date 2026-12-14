import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LeaderboardEntry, LeaderboardTab } from '../../stores/useLeaderboardStore';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';
import { LeaderboardRankBar } from './LeaderboardRankBar';

export interface LeaderboardPodiumCardProps {
  entries: LeaderboardEntry[];
  activeTab: LeaderboardTab;
  isLoading: boolean;
  optedOut: boolean;
  optedOutMessage?: string | null;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPressRow?: (entry: LeaderboardEntry) => void;
  onSwitchToWeekly?: () => void;
  onOpenSettings?: () => void;
}

export function LeaderboardPodiumCard({
  entries,
  activeTab,
  isLoading,
  optedOut,
  optedOutMessage,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onPressRow,
  onSwitchToWeekly,
  onOpenSettings,
}: LeaderboardPodiumCardProps) {
  const maxScore = entries.reduce((max, item) => Math.max(max, item.xp), 0);

  if (isLoading && entries.length === 0) {
    return (
      <View style={styles.card} testID="leaderboard-loading">
        {[0, 1, 2].map((idx) => (
          <View key={idx} style={styles.skeletonBar} />
        ))}
      </View>
    );
  }

  if (activeTab === 'friends' && optedOut) {
    return (
      <View style={styles.card} testID="friends-opted-out">
        <View style={styles.emptyBox}>
          <Text style={[styles.emptyTitle, typography.heading]}>Friends leaderboard paused</Text>
          <Text style={[styles.emptyCopy, typography.body]}>
            {optedOutMessage || 'You have opted out of friend leaderboards.'}
          </Text>
          {onOpenSettings && (
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={onOpenSettings}
              accessibilityLabel="Open Settings"
              style={styles.emptyActionBtn}
            >
              <Text style={[styles.emptyActionText, typography.label]}>Manage in Settings</Text>
            </HomeButton>
          )}
        </View>
      </View>
    );
  }

  if (entries.length === 0) {
    return (
      <View style={styles.card} testID="leaderboard-empty">
        <View style={styles.emptyBox}>
          <Text style={[styles.emptyTitle, typography.heading]}>
            {activeTab === 'friends' ? 'No friends ranked yet' : 'No standings yet'}
          </Text>
          <Text style={[styles.emptyCopy, typography.body]}>
            {activeTab === 'friends'
              ? 'Complete sprints with friends or view the weekly league standings.'
              : 'Complete a daily sprint to claim a spot in this league.'}
          </Text>
          {activeTab === 'friends' && onSwitchToWeekly && (
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={onSwitchToWeekly}
              accessibilityLabel="Switch to Weekly leaderboard"
              style={styles.emptyActionBtn}
            >
              <Text style={[styles.emptyActionText, typography.label]}>View Weekly League</Text>
            </HomeButton>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card} testID="leaderboard-podium-card">
      {entries.map((entry) => (
        <LeaderboardRankBar
          key={entry.userId}
          entry={entry}
          maxScore={maxScore}
          typography={typography}
          reducedMotion={reducedMotion}
          onPress={onPressRow}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: HOME_COLORS.lbGlassTeal,
    borderRadius: 32,
    padding: 14,
    gap: 12,
  },
  skeletonBar: {
    height: 84,
    borderRadius: 24,
    backgroundColor: HOME_COLORS.lbStripeBase,
    opacity: 0.72,
  },
  emptyBox: {
    paddingVertical: 22,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    color: HOME_COLORS.white,
    fontSize: 19,
    textAlign: 'center',
  },
  emptyCopy: {
    color: HOME_COLORS.creamSurface,
    fontSize: 14,
    textAlign: 'center',
    opacity: 0.9,
  },
  emptyActionBtn: {
    marginTop: 6,
    backgroundColor: HOME_COLORS.white,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  emptyActionText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
});
