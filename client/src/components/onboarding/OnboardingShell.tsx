import React, { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useHomeTypography } from '../home/useHomeTypography';
import {
  ONBOARDING_COLORS,
  ONBOARDING_STEPS,
  type OnboardingStepNumber,
} from './onboardingTheme';

export interface OnboardingShellProps {
  currentStep: OnboardingStepNumber;
  children: ReactNode;
  tintTop?: boolean;
  cardStyle?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

export function OnboardingShell({
  currentStep,
  children,
  tintTop = false,
  cardStyle,
  contentContainerStyle,
}: OnboardingShellProps) {
  const { width } = useWindowDimensions();
  const { colors: themeColors, isDark, fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);
  const isWide = width >= 640;

  const canvasBg = isDark ? themeColors.background : ONBOARDING_COLORS.canvasBg;
  const cardBg = isDark ? themeColors.card : ONBOARDING_COLORS.cardBg;
  const headerBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;
  const brandColor = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const mutedColor = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: canvasBg }]}>
      {isWide && (
        <View style={[styles.stepperBar, { backgroundColor: cardBg, borderBottomColor: headerBorder }]}>
          <Text style={[styles.brandMark, typography.heading, { color: brandColor }]}>
            GATE SPRINT
          </Text>
          <View style={styles.stepperRow} accessibilityRole="tablist">
            {ONBOARDING_STEPS.map((item, idx) => {
              const active = item.step === currentStep;
              const completed = item.step < currentStep;
              return (
                <React.Fragment key={item.step}>
                  {idx > 0 && (
                    <Text style={[styles.stepperArrow, { color: mutedColor }]}>→</Text>
                  )}
                  <View style={styles.stepperItem}>
                    <Text
                      style={[
                        styles.stepperNum,
                        typography.label,
                        { color: active ? brandColor : completed ? ONBOARDING_COLORS.ctaTeal : mutedColor },
                      ]}
                    >
                      {String(item.step).padStart(2, '0')}
                    </Text>
                    <Text
                      style={[
                        styles.stepperLabel,
                        active ? typography.label : typography.body,
                        { color: active ? brandColor : mutedColor },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </View>
                </React.Fragment>
              );
            })}
          </View>
        </View>
      )}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isWide && styles.scrollContentWide,
            contentContainerStyle,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.centerWrap, isWide && styles.centerWrapWide]}>
            <View
              style={[
                styles.card,
                { backgroundColor: cardBg },
                isWide
                  ? [
                      styles.cardWide,
                      { borderColor: isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle },
                    ]
                  : styles.cardMobile,
                cardStyle,
              ]}
            >
              {tintTop && !isDark && (
                <LinearGradient
                  colors={[ONBOARDING_COLORS.sprintyGlowTop, ONBOARDING_COLORS.cardBg]}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 0.55 }}
                  style={StyleSheet.absoluteFill}
                  pointerEvents="none"
                />
              )}
              {children}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export interface OnboardingButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'blue' | 'teal';
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function OnboardingButton({
  label,
  onPress,
  variant = 'teal',
  loading = false,
  disabled = false,
  testID,
  style,
}: OnboardingButtonProps) {
  const { fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);
  const isDisabled = disabled || loading;

  const baseColor =
    variant === 'blue' ? ONBOARDING_COLORS.ctaAuthBlue : ONBOARDING_COLORS.ctaTeal;
  const pressedColor =
    variant === 'blue'
      ? ONBOARDING_COLORS.ctaAuthBluePressed
      : ONBOARDING_COLORS.ctaTealPressed;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed && !isDisabled ? pressedColor : baseColor },
        isDisabled && styles.buttonDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : (
        <Text style={[styles.buttonText, typography.label]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  stepperBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 16,
  },
  brandMark: {
    fontSize: 16,
    letterSpacing: 0.6,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  stepperItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stepperNum: {
    fontSize: 12,
  },
  stepperLabel: {
    fontSize: 12,
  },
  stepperArrow: {
    fontSize: 12,
    opacity: 0.6,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 20,
  },
  scrollContentWide: {
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  centerWrap: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  centerWrapWide: {
    maxWidth: 440,
  },
  card: {
    width: '100%',
    overflow: 'hidden',
  },
  cardMobile: {
    borderRadius: 24,
    padding: 22,
  },
  cardWide: {
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 30,
    paddingVertical: 32,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.06,
    shadowRadius: 28,
    elevation: 4,
  },
  button: {
    width: '100%',
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    letterSpacing: 0.2,
  },
});
