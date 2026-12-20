import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api, toApiError } from '../../api';
import { useUserStore } from '../../stores/useUserStore';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { OnboardingButton, OnboardingShell } from '../../components/onboarding/OnboardingShell';
import { ONBOARDING_COLORS } from '../../components/onboarding/onboardingTheme';
import { authStyles, EyeToggleIcon } from './register';

export default function LoginScreen() {
  const router = useRouter();
  const { colors: themeColors, isDark, fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const textPrimary = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const textSecondary = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;
  const inputBg = isDark ? themeColors.backgroundSoft : ONBOARDING_COLORS.cardBg;
  const inputBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;
  const inputText = isDark ? themeColors.text : ONBOARDING_COLORS.textPrimary;
  const placeholderColor = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;

  async function submit() {
    if (busy) return;
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(trimmedEmail)) {
      setError('Enter a valid email address');
      return;
    }
    if (!password) {
      setError('Password is required');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const result = await api.login(trimmedEmail, password);
      useUserStore.getState().setUserFromResponse(result.user);
      try {
        const status = await api.getOnboardingStatus();
        router.replace(
          !status.onboardingCompleted
            ? status.placementCompleted
              ? '/onboarding/goals'
              : '/onboarding/placement'
            : '/'
        );
      } catch {
        router.replace('/');
      }
    } catch (e: any) {
      const parsed = toApiError(e, 'Unable to sign in. Check your details and try again.');
      setError(parsed.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OnboardingShell currentStep={1}>
      <Text style={[authStyles.title, typography.heading, { color: textPrimary }]}>
        Welcome back
      </Text>
      <Text style={[authStyles.subtitle, typography.body, { color: textSecondary }]}>
        Sign in to continue your GATE practice
      </Text>

      <View style={authStyles.form}>
        <TextInput
          style={[
            authStyles.input,
            typography.body,
            { backgroundColor: inputBg, borderColor: inputBorder, color: inputText },
          ]}
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          keyboardType="email-address"
          returnKeyType="next"
          placeholder="Email"
          placeholderTextColor={placeholderColor}
          value={email}
          onChangeText={setEmail}
        />

        <View
          style={[
            authStyles.passwordRow,
            { backgroundColor: inputBg, borderColor: inputBorder },
          ]}
        >
          <TextInput
            style={[authStyles.passwordInput, typography.body, { color: inputText }]}
            secureTextEntry={!showPassword}
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            placeholder="Password"
            placeholderTextColor={placeholderColor}
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
          />
          <Pressable
            onPress={() => setShowPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel="Toggle password visibility"
            hitSlop={8}
            style={authStyles.eyeBtn}
          >
            <EyeToggleIcon visible={showPassword} color={textSecondary} />
          </Pressable>
        </View>

        {!!error && (
          <View style={authStyles.errorBox} accessibilityRole="alert">
            <Text style={[authStyles.errorText, typography.body]}>{error}</Text>
          </View>
        )}

        <OnboardingButton
          label="Sign in"
          variant="blue"
          loading={busy}
          disabled={busy}
          onPress={submit}
          testID="login-submit"
          style={authStyles.submitBtn}
        />

        <Text style={[authStyles.footer, typography.body, { color: textSecondary }]}>
          New to GATE Sprint?{' '}
          <Link href={'/auth/register' as any} style={[authStyles.footerLink, typography.label]}>
            Create an account
          </Link>
        </Text>
      </View>
    </OnboardingShell>
  );
}

export const styles = authStyles;
