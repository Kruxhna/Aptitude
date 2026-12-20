import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export interface UnlockedBadgeSummary {
  id: string;
  title?: string;
  description?: string;
  icon?: string;
  gemReward?: number;
}

export interface AchievementUnlockModalProps {
  visible: boolean;
  badges: UnlockedBadgeSummary[];
  typography?: HomeTypography;
  onClose: () => void;
}

export function AchievementUnlockModal({
  visible,
  badges,
  typography = HOME_SYSTEM_TYPE,
  onClose,
}: AchievementUnlockModalProps) {
  if (!visible || badges.length === 0) return null;
  const totalGems = badges.reduce((sum, badge) => sum + (Number(badge.gemReward) || 0), 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={styles.sheet} testID="achievement-unlock-modal">
          <Text style={[styles.eyebrow, typography.label]}>ACHIEVEMENT UNLOCKED</Text>
          <Text style={[styles.heading, typography.heading]}>
            {badges.length > 1 ? `${badges.length} New Badges!` : badges[0].title || 'New Badge!'}
          </Text>

          <View style={styles.list}>
            {badges.map((badge) => (
              <View key={badge.id} style={styles.row}>
                <Text style={styles.icon}>{badge.icon || '🏆'}</Text>
                <View style={styles.textCol}>
                  <Text style={[styles.title, typography.label]}>{badge.title || badge.id}</Text>
                  {badge.description ? (
                    <Text style={[styles.desc, typography.body]}>{badge.description}</Text>
                  ) : null}
                </View>
                {(badge.gemReward || 0) > 0 ? (
                  <Text style={[styles.reward, typography.label]}>💎 +{badge.gemReward}</Text>
                ) : null}
              </View>
            ))}
          </View>

          {totalGems > 0 ? (
            <Text style={[styles.totalText, typography.label]}>Total reward: +{totalGems} Gems</Text>
          ) : null}

          <HomeButton
            onPress={onClose}
            accessibilityLabel="Dismiss achievement unlock modal"
            testID="achievement-unlock-close"
            style={styles.closeBtn}
          >
            <Text style={[styles.closeText, typography.label]}>Awesome!</Text>
          </HomeButton>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26,20,17,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 28,
    backgroundColor: HOME_COLORS.creamSurface,
    padding: 22,
    gap: 14,
  },
  eyebrow: { color: HOME_COLORS.tealDome, fontSize: 11, letterSpacing: 1, textAlign: 'center' },
  heading: { color: HOME_COLORS.inkPrimary, fontSize: 22, textAlign: 'center' },
  list: { gap: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: HOME_COLORS.white,
    borderRadius: 18,
    padding: 12,
    gap: 10,
  },
  icon: { fontSize: 24 },
  textCol: { flex: 1, minWidth: 0 },
  title: { color: HOME_COLORS.inkPrimary, fontSize: 14 },
  desc: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  reward: { color: HOME_COLORS.olympiadBg, fontSize: 12 },
  totalText: { color: HOME_COLORS.settingsMintText, fontSize: 13, textAlign: 'center' },
  closeBtn: {
    backgroundColor: HOME_COLORS.olympiadBg,
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
  },
  closeText: { color: HOME_COLORS.white, fontSize: 15 },
});
