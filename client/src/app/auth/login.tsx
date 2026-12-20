import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api } from '../../api';
import { useUserStore } from '../../stores/useUserStore';

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setError('');
    try {
      const result = await api.login(email, password);
      useUserStore.getState().setUserFromResponse(result.user);
      try {
        const status = await api.getOnboardingStatus();
        router.replace(!status.onboardingCompleted ? (status.placementCompleted ? '/onboarding/goals' : '/onboarding/placement') : '/');
      } catch {
        router.replace('/');
      }
    } catch (e: any) { setError(e.response?.data?.error || 'Unable to sign in. Check your details and try again.'); }
    finally { setBusy(false); }
  }
  return <View style={styles.page}><Text style={styles.title}>Welcome back</Text><Text style={styles.subtitle}>Sign in to continue your GATE practice.</Text>
    <TextInput style={styles.input} autoCapitalize="none" keyboardType="email-address" placeholder="Email" value={email} onChangeText={setEmail} />
    <TextInput style={styles.input} secureTextEntry placeholder="Password" value={password} onChangeText={setPassword} />
    {!!error && <Text style={styles.error}>{error}</Text>}
    <Pressable style={styles.button} disabled={busy} onPress={submit}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign in</Text>}</Pressable>
    <Link href={'/auth/register' as any} style={styles.link}>Create an account</Link>
  </View>;
}

export const styles = StyleSheet.create({ page: { flex: 1, justifyContent: 'center', padding: 28, gap: 14, backgroundColor: '#FFF9EF' }, title: { fontSize: 30, fontWeight: '800', color: '#17233B' }, subtitle: { fontSize: 16, color: '#61708A', marginBottom: 14 }, input: { backgroundColor: '#fff', borderRadius: 12, padding: 15, borderWidth: 1, borderColor: '#DCE3EC' }, button: { backgroundColor: '#208AEF', borderRadius: 12, padding: 16, alignItems: 'center', minHeight: 54, justifyContent: 'center' }, buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 }, error: { color: '#B42318' }, link: { textAlign: 'center', color: '#176BC0', padding: 12 } });
