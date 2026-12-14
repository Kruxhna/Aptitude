import React from 'react';
import { Tabs } from 'expo-router';
import { FloatingTabBar } from '../../components/app-tabs';
import { HOME_COLORS } from '../../components/home/homeTheme';

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerStyle: {
          backgroundColor: HOME_COLORS.creamSurface,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 1,
          borderBottomColor: HOME_COLORS.border,
        },
        headerTitleStyle: {
          color: HOME_COLORS.inkPrimary,
          fontWeight: '700',
          fontSize: 18,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
          tabBarAccessibilityLabel: 'Home tab',
        }}
      />
      <Tabs.Screen
        name="sprint"
        options={{
          title: 'Sprint',
          headerShown: false,
          tabBarAccessibilityLabel: 'Sprint tab',
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'League',
          headerShown: false,
          tabBarAccessibilityLabel: 'League tab',
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Profile',
          headerShown: false,
          tabBarAccessibilityLabel: 'Profile tab',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerTitle: 'Settings',
          tabBarAccessibilityLabel: 'Settings tab',
        }}
      />
    </Tabs>
  );
}
