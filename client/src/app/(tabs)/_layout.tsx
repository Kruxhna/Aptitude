import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Tabs, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { useFeedback } from '../../services/FeedbackProvider';
import { HOME_COLORS } from '../../components/home/homeTheme';

function TabIcon({ emoji, focused, home }: { emoji: string; focused: boolean; home: boolean }) {
  return (
    <View style={[styles.iconWrap, focused && (home ? styles.homeIconActive : styles.iconWrapActive)]}>
      <Text style={[styles.iconEmoji, focused && styles.iconEmojiActive]}>
        {emoji}
      </Text>
    </View>
  );
}

/** Wrapper that fires a light haptic tap on every tab press. */
function HapticTabButton(props: any) {
  const { feedback } = useFeedback();
  return (
    <Pressable
      {...props}
      onPress={(e) => {
        feedback.haptics.lightTap();
        props.onPress?.(e);
      }}
    />
  );
}

export default function TabLayout() {
  const home = usePathname() === '/';
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: '#FFFFFF',
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 2,
          borderBottomColor: colors.cardBorder,
        },
        headerTitleStyle: {
          color: colors.text,
          fontWeight: '700',
          fontSize: 18,
        },
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopWidth: 2,
          borderTopColor: colors.cardBorder,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarActiveTintColor: colors.duoBlue,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginTop: -2,
        },
        tabBarButton: HapticTabButton,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
          tabBarStyle: [styles.homeTabBar, { height: 64 + bottom, paddingBottom: 8 + bottom }],
          tabBarActiveTintColor: HOME_COLORS.ink,
          tabBarInactiveTintColor: HOME_COLORS.inkMuted,
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="🏠" focused={focused} home={home} />
          ),
          tabBarAccessibilityLabel: 'Home tab',
        }}
      />
      <Tabs.Screen
        name="sprint"
        options={{
          title: 'Sprint',
          headerTitle: 'Daily Sprint',
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="⚡" focused={focused} home={home} />
          ),
          tabBarAccessibilityLabel: 'Sprint tab',
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'League',
          headerTitle: 'Weekly Standings',
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="🏆" focused={focused} home={home} />
          ),
          tabBarAccessibilityLabel: 'League tab',
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Profile',
          headerTitle: 'Performance',
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="📊" focused={focused} home={home} />
          ),
          tabBarAccessibilityLabel: 'Profile tab',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerTitle: 'Settings',
          tabBarIcon: ({ focused }) => (
            <TabIcon emoji="⚙️" focused={focused} home={home} />
          ),
          tabBarAccessibilityLabel: 'Settings tab',
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  homeTabBar: {
    paddingTop: 5,
    backgroundColor: HOME_COLORS.cream,
    borderTopWidth: 1,
    borderTopColor: HOME_COLORS.border,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    elevation: 0,
    shadowOpacity: 0,
  },
  homeIconActive: { backgroundColor: HOME_COLORS.coralSoft },
  iconWrap: {
    width: 36,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconWrapActive: {
    backgroundColor: `${colors.duoBlue}18`,
  },
  iconEmoji: {
    fontSize: 20,
    opacity: 0.5,
  },
  iconEmojiActive: {
    opacity: 1,
  },
});
