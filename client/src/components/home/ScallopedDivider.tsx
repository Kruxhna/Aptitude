import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { HOME_COLORS } from './homeTheme';

interface ScallopedDividerProps {
  topColor?: string;
  bottomColor?: string;
  notchColor?: string;
  height?: number;
}

/**
 * Shared scalloped wave divider with centered handle pill used between
 * hero surfaces and warm cream sheets across Home and Leaderboard.
 */
export function ScallopedDivider({
  topColor = HOME_COLORS.coral,
  bottomColor = HOME_COLORS.creamSurface,
  notchColor = HOME_COLORS.white,
  height = 38,
}: ScallopedDividerProps) {
  return (
    <View
      style={[styles.container, { height, backgroundColor: topColor }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" viewBox="0 0 360 44" preserveAspectRatio="none">
        <Path
          d="M0 44C0 20 20 0 48 0H144C160 0 163 15 180 15C197 15 200 0 216 0H312C340 0 360 20 360 44Z"
          fill={bottomColor}
        />
      </Svg>
      <View style={[styles.notchDash, { backgroundColor: notchColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
  },
  notchDash: {
    position: 'absolute',
    top: 2,
    width: 26,
    height: 5,
    borderRadius: 999,
  },
});
