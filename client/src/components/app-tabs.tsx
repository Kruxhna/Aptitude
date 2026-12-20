import React, { useEffect, useState } from 'react';
import { svgHiddenProps } from './svgHiddenProps';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useFeedback } from '../services/FeedbackProvider';
import { useAccessibleAnimation } from '../hooks/useAccessibleAnimation';
import { HOME_COLORS } from './home/homeTheme';

export type FloatingTabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0];

export const FLOATING_TAB_ORDER = ['index', 'sprint', 'leaderboard', 'dashboard', 'settings'] as const;

const TAB_LABELS: Record<string, string> = {
  index: 'Home tab',
  sprint: 'Sprint tab',
  leaderboard: 'League tab',
  dashboard: 'Profile tab',
  settings: 'Settings tab',
};

const TAB_ICONS: Record<string, string> = {
  index: 'M12 3.2 4 9.6V20a1 1 0 0 0 1 1h4.5v-5.5h5V21H19a1 1 0 0 0 1-1V9.6L12 3.2Z',
  sprint:
    'M5 12a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7Zm5.5-7a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V5Zm5.5 4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V9Z',
  leaderboard:
    'M8 4h8v5a4 4 0 0 1-8 0V4Zm-3 2h2v3H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm12 0h2a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-2V6Zm-6 8h2v4h3v2H8v-2h3v-4Z',
  dashboard:
    'M12 6.2C9.4 4.7 6.3 4.3 3.5 5v12.8c2.8-.6 5.9-.2 8.5 1.3 2.6-1.5 5.7-1.9 8.5-1.3V5c-2.8-.7-5.9-.3-8.5 1.2Z',
  settings:
    'M10.3 2.5h3.4l.5 2.1c.6.2 1.2.4 1.7.7l1.8-1.1 2.4 2.4-1.1 1.8c.3.5.5 1.1.7 1.7l2.1.5v3.4l-2.1.5c-.2.6-.4 1.2-.7 1.7l1.1 1.8-2.4 2.4-1.8-1.1c-.5.3-1.1.5-1.7.7l-.5 2.1h-3.4l-.5-2.1c-.6-.2-1.2-.4-1.7-.7l-1.8 1.1-2.4-2.4 1.1-1.8c-.3-.5-.5-1.1-.7-1.7l-2.1-.5v-3.4l2.1-.5c.2-.6.4-1.2.7-1.7L3.7 6.6l2.4-2.4 1.8 1.1c.5-.3 1.1-.5 1.7-.7l.7-2.1ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
};

const PILL_HEIGHT = 70;
const INDICATOR_SIZE = 54;
const PILL_PADDING_X = 10;

export function FloatingTabBar({ state, descriptors, navigation }: FloatingTabBarProps) {
  const { bottom } = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { feedback } = useFeedback();
  const { isReducedMotion, accessibleSpring } = useAccessibleAnimation();

  const [pillWidth, setPillWidth] = useState(
    Math.min(460, Math.max(280, screenWidth - 32))
  );

  const visibleRoutes = state.routes.filter((r) => TAB_ICONS[r.name]);
  const slotCount = Math.max(1, visibleRoutes.length);
  const slotWidth = Math.max(44, (pillWidth - PILL_PADDING_X * 2) / slotCount);
  const activeRouteName = state.routes[state.index]?.name;
  const activeVisibleIdx = Math.max(
    0,
    visibleRoutes.findIndex((r) => r.name === activeRouteName)
  );
  const targetX = PILL_PADDING_X + activeVisibleIdx * slotWidth + (slotWidth - INDICATOR_SIZE) / 2;

  const indicatorX = useSharedValue(targetX);

  useEffect(() => {
    indicatorX.value = isReducedMotion
      ? targetX
      : (accessibleSpring(targetX, { damping: 18, stiffness: 220 }) as number);
    return () => cancelAnimation(indicatorX);
  }, [targetX, isReducedMotion, accessibleSpring, indicatorX]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));

  const bottomOffset = Math.max(bottom, 10) + 6;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlayWrap, { bottom: bottomOffset }]}
    >
      <View
        testID="floating-nav-pill"
        accessibilityRole="tablist"
        onLayout={({ nativeEvent }) => {
          if (nativeEvent.layout.width > 0) setPillWidth(nativeEvent.layout.width);
        }}
        style={styles.pillBar}
      >
        <Animated.View
          testID="floating-nav-indicator"
          pointerEvents="none"
          style={[styles.activeIndicator, { left: 0 }, indicatorStyle]}
        />

        {visibleRoutes.map((route) => {
          const isFocused = activeRouteName === route.name;
          const options = descriptors[route.key]?.options || {};
          const label =
            options.tabBarAccessibilityLabel ||
            TAB_LABELS[route.name] ||
            options.title ||
            route.name;

          const onPress = () => {
            try {
              feedback?.haptics?.selectionChange?.();
            } catch {
              // ignore feedback errors
            }
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const iconPath = TAB_ICONS[route.name];
          const tint = isFocused ? HOME_COLORS.navIconActive : HOME_COLORS.navIconInactive;

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={label}
              testID={`floating-tab-${route.name}`}
              style={({ pressed }) => [styles.tabSlot, pressed && styles.tabPressed]}
            >
              <Svg width={22} height={22} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path
                  d={iconPath}
                  fill={tint}
                  fillRule={route.name === 'settings' ? 'evenodd' : 'nonzero'}
                />
              </Svg>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function AppTabs() {
  return null;
}

const styles = StyleSheet.create({
  overlayWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  pillBar: {
    width: '100%',
    maxWidth: 460,
    height: PILL_HEIGHT,
    borderRadius: PILL_HEIGHT / 2,
    backgroundColor: HOME_COLORS.navPillBg,
    paddingHorizontal: PILL_PADDING_X,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0B0D12',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    elevation: 12,
    ...Platform.select({
      web: {
        boxShadow: '0px 12px 24px rgba(11, 13, 18, 0.24)',
      },
    }),
  },
  activeIndicator: {
    position: 'absolute',
    top: (PILL_HEIGHT - INDICATOR_SIZE) / 2,
    width: INDICATOR_SIZE,
    height: INDICATOR_SIZE,
    borderRadius: INDICATOR_SIZE / 2,
    backgroundColor: HOME_COLORS.navActiveCircle,
  },
  tabSlot: {
    flex: 1,
    height: PILL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  tabPressed: {
    opacity: 0.8,
  },
});
