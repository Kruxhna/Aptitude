import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import Svg, { Path, Circle } from 'react-native-svg';
import { api, toApiError } from '../../api';
import { useUserStore } from '../../stores/useUserStore';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { svgHiddenProps } from '../../components/svgHiddenProps';
import { OnboardingButton, OnboardingShell } from '../../components/onboarding/OnboardingShell';
import { ONBOARDING_COLORS } from '../../components/onboarding/onboardingTheme';

export function EyeToggleIcon({ visible, color }: { visible: boolean; color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" {...svgHiddenProps}>
      <Path
        d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={1.8} />
      {!visible && (
        <Path d="M4 4l16 16" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      )}
    </Svg>
  );
}

export default function RegisterScreen() {
  const router = useRouter();
  const { colors: themeColors, isDark, fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const [displayName, setDisplayName] = useState('');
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
    const trimmedName = displayName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setError('Display name is required');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(trimmedEmail)) {
      setError('Enter a valid email address');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const result = await api.register(trimmedEmail, password, trimmedName);
      useUserStore.getState().setUserFromResponse(result.user);
      router.replace('/onboarding/placement');
    } catch (e: any) {
      const parsed = toApiError(e, 'Unable to create the account. Check your details and try again.');
      setError(parsed.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <OnboardingShell currentStep={1}>
      <Text style={[authStyles.title, typography.heading, { color: textPrimary }]}>
        Create your account
      </Text>
      <Text style={[authStyles.subtitle, typography.body, { color: textSecondary }]}>
        Your progress stays with you on every device
      </Text>

      <View style={authStyles.form}>
        <TextInput
          style={[
            authStyles.input,
            typography.body,
            { backgroundColor: inputBg, borderColor: inputBorder, color: inputText },
          ]}
          placeholder="Display name"
          placeholderTextColor={placeholderColor}
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
          value={displayName}
          onChangeText={setDisplayName}
        />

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
            autoComplete="new-password"
            textContentType="newPassword"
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
            accessibilityState={{ selected: showPassword }}
            testID="toggle-password-visibility"
            hitSlop={8}
            style={authStyles.eyeBtn}
          >
            <EyeToggleIcon visible={showPassword} color={textSecondary} />
          </Pressable>
        </View>

        <Text style={[authStyles.hint, typography.body, { color: textSecondary }]}>
          At least 8 characters.
        </Text>

        {!!error && (
          <View style={authStyles.errorBox} accessibilityRole="alert">
            <Text style={[authStyles.errorText, typography.body]}>{error}</Text>
          </View>
        )}

        <OnboardingButton
          label="Create account"
          variant="blue"
          loading={busy}
          disabled={busy}
          onPress={submit}
          testID="register-submit"
          style={authStyles.submitBtn}
        />

        <Text style={[authStyles.footer, typography.body, { color: textSecondary }]}>
          Already have an account?{' '}
          <Link href={'/auth/login' as any} style={[authStyles.footerLink, typography.label]}>
            Sign in
          </Link>
        </Text>
      </View>
    </OnboardingShell>
  );
}

export const authStyles = StyleSheet.create({
  title: {
    fontSize: 24,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 22,
  },
  form: {
    gap: 12,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  passwordRow: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 8,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
  },
  eyeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 12,
    marginTop: -4,
  },
  errorBox: {
    backgroundColor: ONBOARDING_COLORS.errorBg,
    borderColor: ONBOARDING_COLORS.errorBorder,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    color: ONBOARDING_COLORS.errorText,
    fontSize: 13,
  },
  submitBtn: {
    marginTop: 4,
  },
  footer: {
    textAlign: 'center',
    fontSize: 13,
    marginTop: 8,
  },
  footerLink: {
    color: ONBOARDING_COLORS.ctaAuthBlue,
  },
});
