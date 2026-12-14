import React from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useFeedback } from '../../services/FeedbackProvider';
import { HOME_COLORS } from '../../components/home/homeTheme';

const TAB_ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-5.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z',
  sprint: 'M13 2 4 14h7l-1 8 10-12h-7l1-8Z',
  league: 'M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H5a1 1 0 0 0-1 1v1a3 3 0 0 0 3 3h1m8-5h3a1 1 0 0 1 1 1v1a3 3 0 0 1-3 3h-1m-4 4v4m-4 3h8',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  settings: 'M4 6h16M4 12h16M4 18h16M9 4v4m6 2v4m-4 2v4',
} as const;

type TabIconName = keyof typeof TAB_ICONS;

function TabIcon({ name, focused }: { name: TabIconName; focused: boolean }) {
  return (
    <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
      <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden>
        <Path
          d={TAB_ICONS[name]}
          stroke={focused ? HOME_COLORS.inkPrimary : HOME_COLORS.inkMuted}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill={focused && (name === 'home' || name === 'sprint') ? HOME_COLORS.headerPink : 'none'}
          fillOpacity={focused ? 0.16 : 0}
        />
      </Svg>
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
  const { bottom } = useSafeAreaInsets();
  const barStyle = [styles.tabBar, { height: 64 + bottom, paddingBottom: 8 + bottom }];

  return (
    <Tabs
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
        tabBarStyle: barStyle,
        tabBarActiveTintColor: HOME_COLORS.inkPrimary,
        tabBarInactiveTintColor: HOME_COLORS.inkMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginTop: 1,
        },
        tabBarButton: HapticTabButton,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
          tabBarIcon: ({ focused }) => <TabIcon name="home" focused={focused} />,
          tabBarAccessibilityLabel: 'Home tab',
        }}
      />
      <Tabs.Screen
        name="sprint"
        options={{
          title: 'Sprint',
          headerTitle: 'Daily Sprint',
          tabBarIcon: ({ focused }) => <TabIcon name="sprint" focused={focused} />,
          tabBarAccessibilityLabel: 'Sprint tab',
        }}
      />
      <Tabs.Screen
        name="leaderboard"
        options={{
          title: 'League',
          headerTitle: 'Weekly Standings',
          tabBarIcon: ({ focused }) => <TabIcon name="league" focused={focused} />,
          tabBarAccessibilityLabel: 'League tab',
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Profile',
          headerTitle: 'Performance',
          tabBarIcon: ({ focused }) => <TabIcon name="profile" focused={focused} />,
          tabBarAccessibilityLabel: 'Profile tab',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerTitle: 'Settings',
          tabBarIcon: ({ focused }) => <TabIcon name="settings" focused={focused} />,
          tabBarAccessibilityLabel: 'Settings tab',
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    paddingTop: 6,
    backgroundColor: HOME_COLORS.tabBarSurface,
    borderTopWidth: 1,
    borderTopColor: HOME_COLORS.border,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    elevation: 0,
    shadowOpacity: 0,
  },
  iconWrap: {
    width: 42,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconWrapActive: {
    backgroundColor: HOME_COLORS.headerSearchBg,
  },
});
