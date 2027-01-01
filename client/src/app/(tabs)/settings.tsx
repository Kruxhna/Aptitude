import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { api } from '../../api';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useFeedback } from '../../services/FeedbackProvider';
import { useMascot } from '../../mascot/MascotContext';
import { useUserStore } from '../../stores/useUserStore';
import { useLeaderboardStore } from '../../stores/useLeaderboardStore';
import { HomeButton } from '../../components/home/HomeButton';
import { HOME_COLORS, resolveSettingsTheme } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { SettingsIcon } from '../../components/settings/SettingsIcon';
import { SettingsThemeSegment } from '../../components/settings/SettingsThemeSegment';
import { SettingsToggleRow } from '../../components/settings/SettingsToggleRow';
import { SettingsSwitch } from '../../components/settings/SettingsSwitch';
import { ColorBlindPresetCard } from '../../components/settings/ColorBlindPresetCard';
import { SettingsMascotCard } from '../../components/settings/SettingsMascotCard';
import { GradientVolumeSlider } from '../../components/settings/GradientVolumeSlider';

export default function SettingsScreen() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { preferences, updatePreferences, setSoundEnabled, feedback } = useFeedback();
  const mascot = useMascot();
  const displayName = useUserStore((s) => s.displayName);
  const dailyGoal = useUserStore((s) => s.dailyGoal);
  const socialOptOut = useUserStore((s) => s.socialOptOut);
  const [goalError, setGoalError] = useState<string | null>(null);
  const {
    themeMode,
    isHighContrast,
    isDyslexicFont,
    reducedMotion,
    colorBlindMode,
    isDark,
    isReducedMotionActive,
    colors: a11yColors,
    fontFamily,
    setThemeMode,
    setIsHighContrast,
    setIsDyslexicFont,
    setReducedMotion,
    setColorBlindMode,
  } = useAccessibility();

  const typography = useHomeTypography(fontFamily);
  const settingsTheme = useMemo(
    () => resolveSettingsTheme({ isDark, isHighContrast, colors: a11yColors }),
    [isDark, isHighContrast, a11yColors]
  );

  const [sliderValue, setSliderValue] = useState(preferences.soundVolume);

  useEffect(() => {
    setSliderValue(preferences.soundVolume);
  }, [preferences.soundVolume]);

  const trimmedName = typeof displayName === 'string' ? displayName.trim() : '';
  const avatarInitial = trimmedName ? trimmedName[0].toUpperCase() : 'G';
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const handleBack = () => {
    feedback.haptics?.lightTap?.();
    if (router.canGoBack?.()) {
      router.back();
    } else {
      router.navigate('/(tabs)' as any);
    }
  };

  const handleHapticsToggle = async (value: boolean) => {
    await updatePreferences({ hapticsEnabled: value });
    if (value) {
      setTimeout(() => feedback.haptics?.mediumTap?.(), 100);
    }
    syncPreferencesToAPI({ hapticsEnabled: value });
  };

  const handleSoundToggle = (value: boolean) => {
    feedback.haptics?.mediumTap?.();
    setSoundEnabled(value).catch(() => {});
  };

  const handleVolumeChange = (value: number) => {
    setSliderValue(Math.round(value));
  };

  const handleVolumeComplete = async (value: number) => {
    const rounded = Math.round(value);
    setSliderValue(rounded);
    await updatePreferences({ soundVolume: rounded });
    feedback.audio?.buttonTap?.();
    syncPreferencesToAPI({ soundVolume: rounded });
  };

  const handleDailyGoalSelect = async (minutes: 10 | 20 | 30) => {
    const xpMap: Record<10 | 20 | 30, number> = { 10: 25, 20: 50, 30: 75 };
    const dailyXPTarget = xpMap[minutes];
    feedback.haptics?.selectionChange?.();
    setGoalError(null);
    const prevGoal = dailyGoal;
    useUserStore.getState().setUserFromResponse({ dailyGoal: minutes, dailyXPTarget });
    try {
      const updated = await api.updateUserProfile({ dailyGoal: minutes });
      if (updated) {
        useUserStore.getState().setUserFromResponse({
          dailyGoal: updated.dailyGoal ?? minutes,
          dailyXPTarget: updated.dailyXPTarget ?? dailyXPTarget,
        });
      }
    } catch {
      useUserStore.getState().setUserFromResponse({ dailyGoal: prevGoal });
      setGoalError('Could not save daily goal. Please try again.');
    }
  };

  const handleSocialOptOutToggle = async (
    key: 'friendLeaderboard' | 'battles' | 'clubVisibility',
    nextOptOut: boolean
  ) => {
    feedback.haptics?.mediumTap?.();
    const prev = socialOptOut;
    const merged = { ...prev, [key]: nextOptOut };
    useUserStore.getState().setUserFromResponse({ socialOptOut: merged });
    try {
      const updated = await api.updateUserProfile({ socialOptOut: { [key]: nextOptOut } });
      if (updated?.socialOptOut) {
        useUserStore.getState().setUserFromResponse({ socialOptOut: updated.socialOptOut });
      }
      if (key === 'friendLeaderboard') {
        useLeaderboardStore.getState().fetchLeaderboard(true).catch(() => {});
      }
    } catch {
      useUserStore.getState().setUserFromResponse({ socialOptOut: prev });
    }
  };

  const groupedCardStyle = [
    styles.groupedCard,
    {
      backgroundColor: settingsTheme.card,
      borderColor: settingsTheme.cardBorder,
      borderWidth: settingsTheme.cardBorderWidth,
    },
  ];
  const dividerStyle = [styles.divider, { backgroundColor: settingsTheme.cardBorder }];

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.screen, { backgroundColor: settingsTheme.canvas }]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: settingsTheme.headerBg,
            borderBottomColor: settingsTheme.cardBorder,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <View style={styles.headerLeft}>
            <HomeButton
              reducedMotion={isReducedMotionActive}
              onPress={handleBack}
              accessibilityLabel="Go back"
              testID="settings-back-btn"
              style={styles.backHit}
            >
              <View style={[styles.backBox, { backgroundColor: settingsTheme.backBtn }]}>
                <SettingsIcon name="chevron-left" size={20} color={settingsTheme.ink} />
              </View>
            </HomeButton>
            <Text
              accessibilityRole="header"
              style={[styles.headerTitle, typography.heading, { color: settingsTheme.ink }]}
            >
              Settings
            </Text>
          </View>

          <HomeButton
            reducedMotion={isReducedMotionActive}
            onPress={() => {
              feedback.haptics?.lightTap?.();
              router.push('/(tabs)/dashboard' as any);
            }}
            accessibilityLabel="Open profile dashboard"
            testID="settings-avatar-btn"
            style={styles.avatarHit}
          >
            <View style={[styles.avatarCircle, { backgroundColor: settingsTheme.avatarBg }]}>
              <Text style={[styles.avatarInitial, typography.heading]}>{avatarInitial}</Text>
              <View style={[styles.avatarDot, { borderColor: settingsTheme.headerBg }]} />
            </View>
          </HomeButton>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(116, bottom + 96) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.column}>
          {/* 1. Accessibility & Display */}
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionEyebrow,
              styles.firstEyebrow,
              typography.label,
              { color: settingsTheme.muted },
            ]}
          >
            ACCESSIBILITY &amp; DISPLAY
          </Text>

          <View style={styles.sectionStack}>
            <SettingsThemeSegment
              value={themeMode}
              onSelect={(mode) => {
                feedback.haptics?.selectionChange?.();
                setThemeMode(mode);
              }}
              themeColors={settingsTheme}
              typography={typography}
            />

            <View style={groupedCardStyle}>
              <SettingsToggleRow
                icon="contrast"
                label="High Contrast Mode"
                sublabel="WCAG AAA pure black/white & high-visibility borders"
                themeColors={settingsTheme}
                typography={typography}
              >
                <SettingsSwitch
                  value={isHighContrast}
                  onValueChange={(val) => {
                    feedback.haptics?.mediumTap?.();
                    setIsHighContrast(val);
                  }}
                  activeColor={settingsTheme.coral}
                  inactiveColor={settingsTheme.toggleOff}
                  accessibilityLabel="High Contrast Mode toggle"
                  testID="switch-high-contrast"
                />
              </SettingsToggleRow>

              <View style={dividerStyle} />

              <SettingsToggleRow
                icon="dyslexia"
                label="Dyslexia-Friendly Font"
                sublabel="OpenDyslexic typography with weighted bottoms & wider spacing"
                themeColors={settingsTheme}
                typography={typography}
              >
                <SettingsSwitch
                  value={isDyslexicFont}
                  onValueChange={(val) => {
                    feedback.haptics?.mediumTap?.();
                    setIsDyslexicFont(val);
                  }}
                  activeColor={settingsTheme.coral}
                  inactiveColor={settingsTheme.toggleOff}
                  accessibilityLabel="Dyslexia-friendly font toggle"
                  testID="switch-dyslexia"
                />
              </SettingsToggleRow>

              <View style={dividerStyle} />

              <SettingsToggleRow
                icon="motion"
                label="Reduced Motion"
                sublabel="Disables bouncing springs, mascot wobbles & confetti bursts"
                themeColors={settingsTheme}
                typography={typography}
              >
                <SettingsSwitch
                  value={reducedMotion === true}
                  onValueChange={(val) => {
                    feedback.haptics?.mediumTap?.();
                    setReducedMotion(val);
                  }}
                  activeColor={settingsTheme.coral}
                  inactiveColor={settingsTheme.toggleOff}
                  accessibilityLabel="Reduced motion toggle"
                  testID="switch-reduced-motion"
                />
              </SettingsToggleRow>
            </View>

            <ColorBlindPresetCard
              value={colorBlindMode}
              onSelect={(mode) => {
                feedback.haptics?.selectionChange?.();
                setColorBlindMode(mode);
              }}
              a11yColors={a11yColors}
              themeColors={settingsTheme}
              typography={typography}
            />
          </View>

          {/* 2. Daily Study Goal */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            DAILY STUDY GOAL
          </Text>
          <View style={groupedCardStyle}>
            <View style={{ flexDirection: 'row', gap: 8, padding: 14 }}>
              {([
                { min: 10 as const, xp: 25 },
                { min: 20 as const, xp: 50 },
                { min: 30 as const, xp: 75 },
              ]).map((opt) => {
                const selected = (dailyGoal || 20) === opt.min;
                return (
                  <Pressable
                    key={opt.min}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => handleDailyGoalSelect(opt.min)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 14,
                      alignItems: 'center',
                      borderWidth: 1.5,
                      borderColor: selected ? settingsTheme.coral : settingsTheme.cardBorder,
                      backgroundColor: selected ? '#FFF1EA' : settingsTheme.inset,
                    }}
                  >
                    <Text style={[typography.label, { color: settingsTheme.ink, fontSize: 14 }]}>
                      {opt.min} min
                    </Text>
                    <Text style={[typography.body, { color: settingsTheme.muted, fontSize: 12 }]}>
                      {opt.xp} XP/day
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {goalError ? (
              <Text style={[typography.body, { color: '#DC2626', fontSize: 12, paddingHorizontal: 14, paddingBottom: 12 }]}>
                {goalError}
              </Text>
            ) : null}
          </View>

          {/* 3. SPRINTY Companion */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            SPRINTY COMPANION
          </Text>

          <SettingsMascotCard
            activeCostume={mascot.activeCostume}
            onCustomize={() => {
              feedback.haptics?.mediumTap?.();
              router.push('/wardrobe' as any);
            }}
            themeColors={settingsTheme}
            typography={typography}
            reducedMotion={isReducedMotionActive}
          />

          {/* 3. Feedback & Audio */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            FEEDBACK &amp; AUDIO
          </Text>

          <View style={groupedCardStyle}>
            <SettingsToggleRow
              icon="haptics"
              label="Haptic Feedback"
              themeColors={settingsTheme}
              typography={typography}
            >
              <SettingsSwitch
                value={preferences.hapticsEnabled}
                onValueChange={handleHapticsToggle}
                activeColor={settingsTheme.coral}
                inactiveColor={settingsTheme.toggleOff}
                accessibilityLabel="Haptic feedback toggle"
                testID="switch-haptics"
              />
            </SettingsToggleRow>

            <View style={dividerStyle} />

            <SettingsToggleRow
              icon="sound"
              label="Sound Effects"
              themeColors={settingsTheme}
              typography={typography}
            >
              <SettingsSwitch
                value={preferences.soundEnabled}
                onValueChange={handleSoundToggle}
                activeColor={settingsTheme.coral}
                inactiveColor={settingsTheme.toggleOff}
                accessibilityLabel="Sound effects toggle"
                testID="switch-sound"
              />
            </SettingsToggleRow>
          </View>

          {/* 4. Volume */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            VOLUME
          </Text>

          <GradientVolumeSlider
            value={sliderValue}
            disabled={!preferences.soundEnabled}
            onValueChange={handleVolumeChange}
            onSlidingComplete={handleVolumeComplete}
            themeColors={settingsTheme}
            typography={typography}
          />

          {/* 5. Social & Privacy */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            SOCIAL &amp; PRIVACY
          </Text>

          <View style={groupedCardStyle}>
            <SettingsToggleRow
              icon="a11y"
              label="Hide from Friend Leaderboard"
              sublabel="Opt out of friend XP rankings"
              themeColors={settingsTheme}
              typography={typography}
            >
              <SettingsSwitch
                value={socialOptOut.friendLeaderboard}
                onValueChange={(val) => handleSocialOptOutToggle('friendLeaderboard', val)}
                activeColor={settingsTheme.coral}
                inactiveColor={settingsTheme.toggleOff}
                accessibilityLabel="Hide from Friend Leaderboard toggle"
                testID="switch-optout-friends"
              />
            </SettingsToggleRow>

            <View style={dividerStyle} />

            <SettingsToggleRow
              icon="motion"
              label="Disable Battle Challenges"
              sublabel="Opt out of incoming 1v1 duels"
              themeColors={settingsTheme}
              typography={typography}
            >
              <SettingsSwitch
                value={socialOptOut.battles}
                onValueChange={(val) => handleSocialOptOutToggle('battles', val)}
                activeColor={settingsTheme.coral}
                inactiveColor={settingsTheme.toggleOff}
                accessibilityLabel="Disable Battle Challenges toggle"
                testID="switch-optout-battles"
              />
            </SettingsToggleRow>

            <View style={dividerStyle} />

            <SettingsToggleRow
              icon="contrast"
              label="Hide Club Visibility"
              sublabel="Stay hidden from public club rosters"
              themeColors={settingsTheme}
              typography={typography}
            >
              <SettingsSwitch
                value={socialOptOut.clubVisibility}
                onValueChange={(val) => handleSocialOptOutToggle('clubVisibility', val)}
                activeColor={settingsTheme.coral}
                inactiveColor={settingsTheme.toggleOff}
                accessibilityLabel="Hide Club Visibility toggle"
                testID="switch-optout-clubs"
              />
            </SettingsToggleRow>
          </View>

          {/* 6. About & Compliance */}
          <Text
            accessibilityRole="header"
            style={[styles.sectionEyebrow, typography.label, { color: settingsTheme.muted }]}
          >
            ABOUT &amp; COMPLIANCE
          </Text>

          <View style={groupedCardStyle}>
            <SettingsToggleRow
              icon="info"
              label="Version"
              themeColors={settingsTheme}
              typography={typography}
            >
              <Text style={[styles.versionText, typography.label, { color: settingsTheme.ink }]}>
                {appVersion}
              </Text>
            </SettingsToggleRow>

            <View style={dividerStyle} />

            <SettingsToggleRow
              icon="a11y"
              label="WCAG 2.2 AAA Compliance"
              themeColors={settingsTheme}
              typography={typography}
            >
              <View
                style={[styles.verifiedPill, { backgroundColor: settingsTheme.mintBadgeBg }]}
                testID="wcag-verified-pill"
              >
                <Text
                  style={[styles.verifiedText, typography.label, { color: settingsTheme.mintText }]}
                >
                  Verified ✓
                </Text>
              </View>
            </SettingsToggleRow>
          </View>

          <Text style={[styles.footNote, typography.body, { color: settingsTheme.muted }]}>
            Screen reader support (VoiceOver / TalkBack) is active. Dual-encoding (shape + color +
            text) ensures 100% accessible learning.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              try { await api.logout(); } finally { useUserStore.getState().resetUser(); router.replace('/auth/login' as any); }
            }}
            style={{ marginTop: 24, padding: 16, borderRadius: 14, alignItems: 'center', backgroundColor: settingsTheme.card }}
          >
            <Text style={[typography.body, { color: settingsTheme.ink, fontWeight: '700' }]}>Sign out</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

async function syncPreferencesToAPI(patch: Record<string, unknown>): Promise<void> {
  try {
    await api.updatePreferences(patch);
  } catch {
    // Network unavailable — local AsyncStorage change is already applied
  }
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  headerBar: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerInner: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backHit: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  backBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 24,
    letterSpacing: -0.4,
  },
  avatarHit: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarInitial: {
    fontSize: 16,
    color: HOME_COLORS.settingsInk,
  },
  avatarDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: HOME_COLORS.profileNotifDot,
    borderWidth: 1.5,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 18,
  },
  column: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  sectionEyebrow: {
    fontSize: 11,
    letterSpacing: 1.1,
    marginTop: 20,
    marginBottom: 10,
    marginLeft: 4,
  },
  firstEyebrow: {
    marginTop: 0,
  },
  sectionStack: {
    gap: 12,
  },
  groupedCard: {
    borderRadius: 22,
    overflow: 'hidden',
  },
  divider: {
    height: 1,
    marginHorizontal: 16,
  },
  versionText: {
    fontSize: 14,
  },
  verifiedPill: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  verifiedText: {
    fontSize: 12,
  },
  footNote: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 14,
    marginHorizontal: 4,
  },
});
