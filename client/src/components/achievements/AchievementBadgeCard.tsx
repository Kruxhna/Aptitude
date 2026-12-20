import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AchievementView } from './achievementsData';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export interface AchievementBadgeCardProps {
  badge: AchievementView;
  typography?: HomeTypography;
}

export function AchievementBadgeCard({
  badge,
  typography = HOME_SYSTEM_TYPE,
}: AchievementBadgeCardProps) {
  return (
    <View
      style={[styles.card, badge.earned ? styles.earnedCard : styles.lockedCard]}
      testID={`achievement-card-${badge.id}`}
    >
      <View style={[styles.iconBox, badge.earned ? styles.earnedIconBox : styles.lockedIconBox]}>
        <Text style={[styles.icon, !badge.earned && styles.iconLocked]}>{badge.icon}</Text>
      </View>

      <View style={styles.content}>
        <View style={styles.headerRow}>
          <Text numberOfLines={1} style={[styles.title, typography.label]}>
            {badge.title}
          </Text>
          <View style={[styles.statusPill, badge.earned ? styles.earnedPill : styles.lockedPill]}>
            <Text style={[styles.statusText, typography.label, badge.earned ? styles.earnedText : styles.lockedText]}>
              {badge.earned ? '✓ Earned' : '🔒 Locked'}
            </Text>
          </View>
        </View>

        <Text style={[styles.description, typography.body]}>{badge.description}</Text>

        <View style={styles.progressRow}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${badge.progressPercent}%`,
                  backgroundColor: badge.earned ? HOME_COLORS.tealDome : HOME_COLORS.olympiadBg,
                },
              ]}
            />
          </View>
          <Text style={[styles.progressText, typography.label]}>{badge.progressLabel}</Text>
          <Text style={[styles.rewardText, typography.label]}>💎 +{badge.gemReward}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 14,
    gap: 12,
  },
  earnedCard: {
    backgroundColor: HOME_COLORS.white,
    borderColor: HOME_COLORS.settingsMintBorder,
  },
  lockedCard: {
    backgroundColor: HOME_COLORS.neutralCard,
    borderColor: HOME_COLORS.settingsCardBorder,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  earnedIconBox: { backgroundColor: HOME_COLORS.settingsMintBadgeBg },
  lockedIconBox: { backgroundColor: HOME_COLORS.creamMuted },
  icon: { fontSize: 24 },
  iconLocked: { opacity: 0.45 },
  content: { flex: 1, minWidth: 0, gap: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  title: { color: HOME_COLORS.inkPrimary, fontSize: 15, flex: 1 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  earnedPill: { backgroundColor: HOME_COLORS.settingsMintBadgeBg },
  lockedPill: { backgroundColor: HOME_COLORS.creamMuted },
  statusText: { fontSize: 11 },
  earnedText: { color: HOME_COLORS.settingsMintText },
  lockedText: { color: HOME_COLORS.inkMuted },
  description: { color: HOME_COLORS.inkMuted, fontSize: 12, lineHeight: 17 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  progressTrack: {
    flex: 1,
    height: 7,
    borderRadius: 4,
    backgroundColor: HOME_COLORS.profileBellBorder,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },
  progressText: { color: HOME_COLORS.inkMuted, fontSize: 11 },
  rewardText: { color: HOME_COLORS.olympiadBg, fontSize: 11 },
});
