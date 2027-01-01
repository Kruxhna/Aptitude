import React, { useEffect, useRef, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { api } from '../api';
import { getSessionOwner, getTokens } from '../services/authStorage';
import { colors } from '../theme';
import { AccessibilityProvider, useAccessibility } from '../services/AccessibilityProvider';
import { FeedbackProvider } from '../services/FeedbackProvider';
import { MascotProvider } from '../mascot/MascotContext';
import { initSyncQueueListener } from '../services/syncQueue';
import { requestAndRegisterPushToken } from '../services/localNotifications';
import { initQuestionCache } from '../services/questionCache';
import { detectDeviceTimezone, runStartupLifecycle } from '../services/startupLifecycle';
import { useQuizStore } from '../stores/useQuizStore';
import { usePathStore } from '../stores/usePathStore';
import { useLeaderboardStore } from '../stores/useLeaderboardStore';
import { useUserStore } from '../stores/useUserStore';
import { ConnectivityPill } from '../components/ConnectivityPill';

function AppNavigation() {
  const segments = useSegments();
  const { colors: themeColors, isDark } = useAccessibility();
  const userId = useUserStore((state) => state.userId);

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: themeColors.background,
          },
          headerTintColor: themeColors.text,
          contentStyle: {
            backgroundColor: themeColors.background,
          },
        }}
      >
        <Stack.Screen name="review" options={{title:"Mistake notebook"}} />
        <Stack.Screen name="history" options={{title:"Practice history"}} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth/login" options={{ headerShown: false }} />
        <Stack.Screen name="auth/register" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen
          name="wardrobe"
          options={{ title: 'SPRINTY Wardrobe', presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="shop"
          options={{ title: 'Shop & Boosts', headerShown: false }}
        />
        <Stack.Screen
          name="achievements"
          options={{ title: 'Achievements', headerShown: false }}
        />
        <Stack.Screen
          name="friends"
          options={{ title: 'Friends', headerShown: false }}
        />
        <Stack.Screen
          name="battle/index"
          options={{ title: '1v1 Battle Arena', headerShown: false }}
        />
        <Stack.Screen
          name="battle/[id]"
          options={{ title: 'Live Battle', headerShown: false }}
        />
        <Stack.Screen
          name="sprint/[type]"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="sprint/results"
          options={{ headerShown: false }}
        />
      </Stack>
      {userId && segments[0] !== 'sprint' ? <ConnectivityPill /> : null}
    </>
  );
}

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const userId = useUserStore((state) => state.userId);
  const [checkingOnboarding, setCheckingOnboarding] = useState(true);
  const lifecycleSyncedForRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribeAccount = useUserStore.subscribe((state, previous) => {
      if (state.userId === previous.userId) return;
      useQuizStore.getState().resetQuiz();
      usePathStore.getState().resetPath();
      useLeaderboardStore.getState().resetLeaderboard();
    });

    async function checkOnboardingStatus() {
      try {
        const tokens = await getTokens();
        if (!tokens.accessToken && !tokens.refreshToken) {
          if ((segments[0] as string) !== 'auth') router.replace('/auth/login' as any);
          return;
        }
        const owner = await getSessionOwner();
        if (owner) {
          useUserStore.persist.setOptions({ name: '@aptitude:user:v2:' + owner });
          await useUserStore.persist.rehydrate();
        }
        await useUserStore.getState().fetchUserProfile();
        const status = await api.getOnboardingStatus();

        // Only redirect if user hasn't completed onboarding AND isn't already on an onboarding screen
        const isOnOnboarding = segments[0] === 'onboarding' || (segments[0] as string) === 'auth';

        if (!status.onboardingCompleted && !isOnOnboarding) {
          if (!status.placementCompleted) {
            router.replace('/onboarding/placement');
          } else if (!status.goalsSet) {
            router.replace('/onboarding/goals');
          } else {
            router.replace('/onboarding/tutorial');
          }
        }
      } catch (err) {
        console.warn('Onboarding status check failed:', err);
      } finally {
        setCheckingOnboarding(false);
      }
    }

    checkOnboardingStatus();

    return unsubscribeAccount;
  }, []);

  useEffect(() => {
    if (!checkingOnboarding && userId) return initSyncQueueListener(userId);
  }, [checkingOnboarding, userId]);

  useEffect(() => {
    if (!checkingOnboarding && !userId && (segments[0] as string) !== 'auth') router.replace('/auth/login' as any);
  }, [checkingOnboarding, userId, segments[0]]);

  useEffect(() => {
    if (checkingOnboarding || !userId) return;
    const storedTimezone = useUserStore.getState().timezone;
    runStartupLifecycle({
      userId,
      storedTimezone,
      detectedTimezone: detectDeviceTimezone(),
      syncedForUserRef: lifecycleSyncedForRef,
      updateProfile: async (patch) => {
        const updated = await api.updateUserProfile(patch);
        if (userId === useUserStore.getState().userId) useUserStore.getState().setUserFromResponse({ timezone: updated.timezone });
      },
      registerNotifications: requestAndRegisterPushToken,
      initCache: initQuestionCache,
    }).catch(() => {});
  }, [checkingOnboarding, userId]);

  if (checkingOnboarding) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <AccessibilityProvider>
      <FeedbackProvider>
        <MascotProvider>
          <AppNavigation />
        </MascotProvider>
      </FeedbackProvider>
    </AccessibilityProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
});
