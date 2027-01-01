import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path } from 'react-native-svg';
import { api } from '../../api';
import { SpriteAnimator } from '../../components/SpriteAnimator';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { svgHiddenProps } from '../../components/svgHiddenProps';
import { OnboardingButton, OnboardingShell } from '../../components/onboarding/OnboardingShell';
import { ONBOARDING_COLORS } from '../../components/onboarding/onboardingTheme';

interface GoalOption {
  minutes: 10 | 20 | 30;
  label: string;
  xp: number;
  iconBg: string;
  iconColor: string;
  icon: 'quick' | 'standard' | 'deep';
}

const GOAL_OPTIONS: ReadonlyArray<GoalOption> = [
  {
    minutes: 10,
    label: 'Quick',
    xp: 25,
    iconBg: ONBOARDING_COLORS.goalQuickBg,
    iconColor: ONBOARDING_COLORS.goalQuickIcon,
    icon: 'quick',
  },
  {
    minutes: 20,
    label: 'Standard',
    xp: 50,
    iconBg: ONBOARDING_COLORS.goalStandardBg,
    iconColor: ONBOARDING_COLORS.goalStandardIcon,
    icon: 'standard',
  },
  {
    minutes: 30,
    label: 'Deep',
    xp: 75,
    iconBg: ONBOARDING_COLORS.goalDeepBg,
    iconColor: ONBOARDING_COLORS.goalDeepIcon,
    icon: 'deep',
  },
];

function GoalIcon({ kind, color }: { kind: GoalOption['icon']; color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" {...svgHiddenProps}>
      {kind === 'quick' && (
        <Path
          d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"
          fill={color}
        />
      )}
      {kind === 'standard' && (
        <>
          <Circle cx={12} cy={12} r={8.5} stroke={color} strokeWidth={2.2} />
          <Circle cx={12} cy={12} r={4.5} stroke={color} strokeWidth={2} />
          <Circle cx={12} cy={12} r={1.8} fill={color} />
        </>
      )}
      {kind === 'deep' && (
        <Path
          d="M12.5 3s4.5 3.6 4.5 8a5 5 0 1 1-10 0c0-2.5 1.4-4.5 2.5-5.5.1 1.6 1 2.7 1.8 3-.3-2 .2-3.9 1.2-5.5Z"
          fill={color}
        />
      )}
    </Svg>
  );
}

export default function GoalsScreen() {
  const router = useRouter();
  const { colors: themeColors, isDark, isReducedMotionActive, fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const [selectedMinutes, setSelectedMinutes] = useState<10 | 20 | 30>(20);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showPermissionModal, setShowPermissionModal] = useState(false);

  const textPrimary = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const textLabel = isDark ? themeColors.text : ONBOARDING_COLORS.textLabel;
  const textSecondary = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;
  const cardBg = isDark ? themeColors.backgroundSoft : ONBOARDING_COLORS.cardBg;
  const cardBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;

  const handleContinue = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.saveGoal(selectedMinutes);
    } catch (err: any) {
      console.error('Failed to save goal:', err);
      setSaveError(err?.message || 'Could not save your daily goal. Please try again.');
      setSaving(false);
      return;
    } finally {
      setSaving(false);
    }

    const alreadyPrimed = await AsyncStorage.getItem('notificationPrimed');
    if (!alreadyPrimed) {
      setShowPermissionModal(true);
    } else {
      router.replace('/onboarding/tutorial');
    }
  };

  const handleEnableNotifications = async () => {
    try {
      await AsyncStorage.setItem('notificationPrimed', 'true');
      await AsyncStorage.setItem('notificationsEnabled', 'true');
    } catch (err) {
      console.error('Failed to save notification preference:', err);
    }
    setShowPermissionModal(false);
    router.replace('/onboarding/tutorial');
  };

  const handleDismissNotifications = async () => {
    await AsyncStorage.setItem('notificationPrimed', 'true');
    setShowPermissionModal(false);
    router.replace('/onboarding/tutorial');
  };

  return (
    <OnboardingShell currentStep={4}>
      <Text style={[styles.title, typography.heading, { color: textPrimary }]}>
        Set your daily goal
      </Text>
      <Text style={[styles.subtitle, typography.body, { color: textSecondary }]}>
        How much time do you want to spend each day?
      </Text>

      <View style={styles.cards} accessibilityRole="radiogroup">
        {GOAL_OPTIONS.map((option) => {
          const isSelected = selectedMinutes === option.minutes;
          return (
            <Pressable
              key={option.minutes}
              testID={`goal-card-${option.minutes}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected, checked: isSelected }}
              onPress={() => setSelectedMinutes(option.minutes)}
              style={[
                styles.goalCard,
                {
                  backgroundColor: isSelected
                    ? isDark
                      ? '#123A36'
                      : ONBOARDING_COLORS.selectedTealBg
                    : cardBg,
                  borderColor: isSelected ? ONBOARDING_COLORS.selectedTealBorder : cardBorder,
                  borderWidth: isSelected ? 2 : 1,
                },
              ]}
            >
              <View style={[styles.iconBadge, { backgroundColor: option.iconBg }]}>
                <GoalIcon kind={option.icon} color={option.iconColor} />
              </View>
              <View style={styles.textStack}>
                <Text style={[styles.goalTier, typography.label, { color: textLabel }]}>
                  {option.label}
                </Text>
                <Text style={[styles.goalDuration, typography.heading, { color: textPrimary }]}>
                  {option.minutes} min
                </Text>
                <Text style={[styles.goalXp, typography.body, { color: textSecondary }]}>
                  {option.xp} XP/day
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {saveError ? (
        <Text style={[styles.subtitle, typography.body, { color: ONBOARDING_COLORS.statusWrong, marginBottom: 12 }]}>
          {saveError}
        </Text>
      ) : null}

      <OnboardingButton
        label="Continue"
        variant="teal"
        loading={saving}
        disabled={saving}
        onPress={handleContinue}
        testID="goals-continue"
      />

      <Modal
        visible={showPermissionModal}
        transparent
        animationType={isReducedMotionActive ? 'none' : 'fade'}
        onRequestClose={handleDismissNotifications}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: isDark ? themeColors.card : ONBOARDING_COLORS.cardBg }]}>
            <SpriteAnimator
              source={require('../../../assets/sprites/sprinty_idle_hover_sprite.png')}
              style={styles.modalMascot}
              frameCount={4}
              fps={8}
            />
            <Text style={[styles.modalTitle, typography.heading, { color: textPrimary }]}>
              Never miss a day!
            </Text>
            <Text style={[styles.modalBody, typography.body, { color: textSecondary }]}>
              Get 1 gentle reminder a day for your GATE Aptitude sprint.
            </Text>

            {saveError ? (
        <Text style={[styles.subtitle, typography.body, { color: ONBOARDING_COLORS.statusWrong, marginBottom: 12 }]}>
          {saveError}
        </Text>
      ) : null}

      <OnboardingButton
              label="Enable Notifications"
              variant="teal"
              onPress={handleEnableNotifications}
              style={styles.modalBtn}
            />
            <Pressable
              onPress={handleDismissNotifications}
              style={styles.modalSecondary}
              accessibilityRole="button"
            >
              <Text style={[styles.modalSecondaryText, typography.label, { color: textSecondary }]}>
                Not Now
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 22,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 22,
  },
  cards: {
    gap: 12,
    marginBottom: 24,
  },
  goalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 16,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textStack: {
    flex: 1,
  },
  goalTier: {
    fontSize: 13,
    marginBottom: 1,
  },
  goalDuration: {
    fontSize: 18,
    marginBottom: 1,
  },
  goalXp: {
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
  },
  modalMascot: {
    width: 68,
    height: 68,
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 20,
    textAlign: 'center',
    marginBottom: 6,
  },
  modalBody: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  modalBtn: {
    marginBottom: 8,
  },
  modalSecondary: {
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  modalSecondaryText: {
    fontSize: 14,
  },
});
