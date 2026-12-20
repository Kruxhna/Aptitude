import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { api } from '../../api';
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
    setBusy(true); setError('');
    try {
      const result = await api.register(email, password, displayName);
      useUserStore.getState().setUserFromResponse(result.user);
      router.replace('/onboarding/placement');
    } catch (e: any) { setError(e.response?.data?.error || 'Unable to create the account. Check your details and try again.'); }
    finally { setBusy(false); }
  }
  return <View style={styles.page}><Text style={styles.title}>Create your account</Text><Text style={styles.subtitle}>Your progress stays with you on every device.</Text>
    <TextInput style={styles.input} placeholder="Display name" value={displayName} onChangeText={setDisplayName} />
    <TextInput style={styles.input} autoCapitalize="none" keyboardType="email-address" placeholder="Email" value={email} onChangeText={setEmail} />
    <TextInput style={styles.input} secureTextEntry placeholder="Password (10+ characters)" value={password} onChangeText={setPassword} />
    {!!error && <Text style={styles.error}>{error}</Text>}
    <Pressable style={styles.button} disabled={busy} onPress={submit}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Create account</Text>}</Pressable>
    <Link href={'/auth/login' as any} style={styles.link}>Already have an account? Sign in</Link>
  </View>;
}
