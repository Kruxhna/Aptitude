import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api, toApiError } from '../../api';
import { useUserStore } from '../../stores/useUserStore';
import { styles } from './login';

export default function RegisterScreen() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>Create your account</Text>
        <Text style={styles.subtitle}>Your progress stays with you on every device.</Text>
        <TextInput
          style={styles.input}
          placeholder="Display name"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
          value={displayName}
          onChangeText={setDisplayName}
        />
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
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="go"
          placeholder="Password"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={submit}
        />
        <Text style={styles.hint}>At least 8 characters.</Text>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Pressable
          style={[styles.button, busy && styles.buttonDisabled]}
          disabled={busy}
          onPress={submit}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Create account</Text>}
        </Pressable>
        <Link href={'/auth/login' as any} style={styles.link}>
          Already have an account? Sign in
        </Link>
      </View>
    </View>
  );
}
