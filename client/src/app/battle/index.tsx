import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useBattleStore } from '../../stores/useBattleStore';
import { useUserStore } from '../../stores/useUserStore';
import { useAccessibility } from '../../services/AccessibilityProvider';
import {
  disconnectBattleSocket,
  joinBattleQueue,
  leaveBattleQueue,
} from '../../services/battleSocket';
import { HomeButton } from '../../components/home/HomeButton';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';

export default function BattleMatchmakingScreen() {
  const router = useRouter();
  const { fontFamily, isReducedMotionActive } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const optedOut = useUserStore((s) => s.socialOptOut?.battles ?? false);
  const status = useBattleStore((s) => s.status);
  const battleId = useBattleStore((s) => s.battleId);
  const queuedElo = useBattleStore((s) => s.queuedElo);
  const searchRadius = useBattleStore((s) => s.searchRadius);
  const lastError = useBattleStore((s) => s.lastError);
  const resetBattle = useBattleStore((s) => s.resetBattle);

  useEffect(() => {
    if (status === 'MATCHED' && battleId) {
      router.replace(`/battle/${battleId}` as any);
    }
  }, [status, battleId, router]);

  useEffect(() => {
    return () => {
      if (useBattleStore.getState().status === 'SEARCHING') {
        leaveBattleQueue();
        disconnectBattleSocket();
      }
    };
  }, []);

  const handleJoin = () => {
    joinBattleQueue().catch(() => {});
  };

  const handleCancel = () => {
    leaveBattleQueue();
    resetBattle();
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <HomeButton
          reducedMotion={isReducedMotionActive}
          onPress={() => {
            if (status === 'SEARCHING') handleCancel();
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)/dashboard' as any);
          }}
          accessibilityLabel="Back"
          style={styles.backBtn}
        >
          <Text style={[styles.backText, typography.heading]}>‹</Text>
        </HomeButton>
        <Text accessibilityRole="header" style={[styles.title, typography.heading]}>
          1v1 Battle Arena
        </Text>
        <View style={styles.spacer} />
      </View>

      <View style={styles.body}>
        {optedOut ? (
          <View style={styles.card}>
            <Text style={styles.emoji}>🛡️</Text>
            <Text style={[styles.heading, typography.heading]}>Battles Disabled</Text>
            <Text style={[styles.sub, typography.body]}>
              You opted out of 1v1 battle challenges in Settings.
            </Text>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.emoji}>⚔️</Text>
            <Text style={[styles.heading, typography.heading]}>
              {status === 'SEARCHING' ? 'Finding Opponent…' : 'Ready to Duel?'}
            </Text>

            {status === 'SEARCHING' ? (
              <>
                <ActivityIndicator size="large" color={HOME_COLORS.olympiadBg} />
                <Text style={[styles.sub, typography.body]}>
                  Searching within ±{searchRadius} ELO
                  {queuedElo ? ` (Your ELO: ${queuedElo})` : ''}
                </Text>
                <HomeButton
                  reducedMotion={isReducedMotionActive}
                  onPress={handleCancel}
                  testID="battle-cancel-queue"
                  style={styles.cancelBtn}
                >
                  <Text style={[styles.cancelText, typography.label]}>Cancel Queue</Text>
                </HomeButton>
              </>
            ) : (
              <>
                <Text style={[styles.sub, typography.body]}>
                  5 speed-weighted questions · +25 Gems for the winner.
                </Text>
                {lastError ? (
                  <Text style={[styles.errorText, typography.body]} testID="battle-error">
                    {lastError}
                  </Text>
                ) : null}
                <HomeButton
                  reducedMotion={isReducedMotionActive}
                  onPress={handleJoin}
                  testID="battle-join-queue"
                  style={styles.joinBtn}
                >
                  <Text style={[styles.joinText, typography.label]}>
                    {lastError ? 'Retry Matchmaking' : 'Find Match'}
                  </Text>
                </HomeButton>
              </>
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME_COLORS.settingsCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: HOME_COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.settingsCardBorder,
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
  title: { color: HOME_COLORS.inkPrimary, fontSize: 20 },
  spacer: { width: 38 },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: HOME_COLORS.white,
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.settingsCardBorder,
    padding: 26,
    alignItems: 'center',
    gap: 14,
  },
  emoji: { fontSize: 42 },
  heading: { color: HOME_COLORS.inkPrimary, fontSize: 22, textAlign: 'center' },
  sub: { color: HOME_COLORS.inkMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  errorText: { color: '#B91C1C', fontSize: 13, textAlign: 'center' },
  joinBtn: {
    width: '100%',
    backgroundColor: HOME_COLORS.olympiadBg,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  joinText: { color: HOME_COLORS.white, fontSize: 15 },
  cancelBtn: {
    width: '100%',
    backgroundColor: HOME_COLORS.neutralCard,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelText: { color: HOME_COLORS.inkPrimary, fontSize: 14 },
});
