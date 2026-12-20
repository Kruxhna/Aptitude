import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api, toApiError } from '../../api';
import { useUserStore } from '../../stores/useUserStore';

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
        router.replace(!status.onboardingCompleted ? (status.placementCompleted ? '/onboarding/goals' : '/onboarding/placement') : '/');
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
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>Welcome back</Text>
        <Text style={styles.subtitle}>Sign in to continue your GATE practice.</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          keyboardType="email-address"
          returnKeyType="next"
          placeholder="Email"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          returnKeyType="go"
          placeholder="Password"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={submit}
        />
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Pressable
          style={[styles.button, busy && styles.buttonDisabled]}
          disabled={busy}
          onPress={submit}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign in</Text>}
        </Pressable>
        <Link href={'/auth/register' as any} style={styles.link}>
          Create an account
        </Link>
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 28, backgroundColor: '#FFF9EF' },
  card: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: 14 },
  title: { fontSize: 30, fontWeight: '800', color: '#17233B' },
  subtitle: { fontSize: 16, color: '#61708A', marginBottom: 14 },
  input: { backgroundColor: '#fff', borderRadius: 12, padding: 15, borderWidth: 1, borderColor: '#DCE3EC' },
  hint: { fontSize: 12, color: '#61708A', marginTop: -8 },
  button: { backgroundColor: '#208AEF', borderRadius: 12, padding: 16, alignItems: 'center', minHeight: 54, justifyContent: 'center' },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  error: { color: '#B42318' },
  link: { textAlign: 'center', color: '#176BC0', padding: 12 },
});
