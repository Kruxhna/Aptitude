import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { api } from '../../api';
import { SprintyMascot } from '../../components/SprintyMascot';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useFeedback } from '../../services/FeedbackProvider';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { useUserStore } from '../../stores/useUserStore';
import { OnboardingButton, OnboardingShell } from '../../components/onboarding/OnboardingShell';
import { ONBOARDING_COLORS } from '../../components/onboarding/onboardingTheme';

interface Slide {
  id: string;
  badge: string;
  title: string;
  body: string;
}

const SLIDES: ReadonlyArray<Slide> = [
  {
    id: 'intro',
    badge: 'SPRINTY!',
    title: "Hi! I'm SPRINTY! 👋",
    body: "I'll be your daily practice companion. Let's crack GATE Aptitude together!",
  },
  {
    id: 'elo',
    badge: 'ADAPTIVE',
    title: 'Personalized ELO Sprints',
    body: 'Every sprint matches questions to your skill level so you grow without burning out.',
  },
  {
    id: 'streaks',
    badge: 'DAILY HABIT',
    title: 'Build Your Daily Streak',
    body: 'Follow your skill path, earn Gems in ranked sprints, and climb weekly leagues.',
  },
];

export default function TutorialScreen() {
  const router = useRouter();
  const { colors: themeColors, isDark, isReducedMotionActive, fontFamily } = useAccessibility();
  const { feedback } = useFeedback();
  const typography = useHomeTypography(fontFamily);

  const [activeSlide, setActiveSlide] = useState(0);
  const [completing, setCompleting] = useState(false);

  const floatY = useSharedValue(0);

  useEffect(() => {
    if (isReducedMotionActive) {
      floatY.value = 0;
      return;
    }
    floatY.value = withRepeat(
      withSequence(
        withTiming(-8, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
    return () => cancelAnimation(floatY);
  }, [isReducedMotionActive]);

  const floatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));

  const handleStartSprint = useCallback(async () => {
    if (completing) return;
    setCompleting(true);
    try {
      await api.completeOnboarding();
      useUserStore.getState().setUserFromResponse({ onboardingCompleted: true } as any);
      feedback?.haptics?.successNotification?.();
      feedback?.audio?.levelUp?.();
    } catch (err) {
      console.error('Failed to complete onboarding:', err);
    } finally {
      setCompleting(false);
    }
    router.replace('/(tabs)');
  }, [completing, feedback, router]);

  const slide = SLIDES[activeSlide] || SLIDES[0];
  const textPrimary = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const textSecondary = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;
  const pillBg = isDark ? themeColors.backgroundSoft : ONBOARDING_COLORS.cardBg;
  const pillBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;

  return (
    <OnboardingShell currentStep={5} tintTop>
      <View style={styles.root}>
        <View style={styles.mascotStage}>
          <View
            style={[
              styles.speechPill,
              { backgroundColor: pillBg, borderColor: pillBorder },
            ]}
          >
            <Text style={[styles.speechPillText, typography.label, { color: textPrimary }]}>
              {slide.badge}
            </Text>
          </View>
          <Animated.View style={[styles.mascotScale, floatStyle]}>
            <SprintyMascot
              size="lg"
              overrideEmotion={activeSlide === 0 ? 'IDLE_HOVER' : 'EXCITED_JUMP'}
            />
          </Animated.View>
        </View>

        <Text style={[styles.title, typography.heading, { color: textPrimary }]}>
          {slide.title}
        </Text>
        <Text style={[styles.body, typography.body, { color: textSecondary }]}>
          {slide.body}
        </Text>

        <View style={styles.dotsRow} accessibilityRole="tablist">
          {SLIDES.map((s, idx) => {
            const active = idx === activeSlide;
            return (
              <Pressable
                key={s.id}
                testID={`tutorial-dot-${idx}`}
                accessibilityRole="tab"
                accessibilityLabel={`Slide ${idx + 1}: ${s.title}`}
                accessibilityState={{ selected: active }}
                hitSlop={10}
                onPress={() => setActiveSlide(idx)}
                style={[
                  styles.dot,
                  active
                    ? styles.dotActive
                    : { backgroundColor: isDark ? themeColors.border : ONBOARDING_COLORS.dotInactive },
                ]}
              />
            );
          })}
        </View>

        <OnboardingButton
          label="START SPRINT 🚀"
          variant="teal"
          loading={completing}
          disabled={completing}
          onPress={handleStartSprint}
          testID="tutorial-start-sprint"
        />
      </View>
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    paddingTop: 18,
  },
  mascotStage: {
    height: 196,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  mascotScale: {
    transform: [{ scale: 1.25 }],
  },
  speechPill: {
    position: 'absolute',
    top: 12,
    right: '14%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    zIndex: 2,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  speechPillText: {
    fontSize: 11,
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 22,
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
    marginBottom: 32,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 20,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    width: 18,
    backgroundColor: ONBOARDING_COLORS.ctaTeal,
  },
});
