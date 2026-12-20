import React from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const GLYPHS = {
  checklist: 'M9 6h11M9 12h11M9 18h11M4 6l1.2 1.2L7 5M4 12l1.2 1.2L7 11M4 18l1.2 1.2L7 17',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
} as const;

export interface ProfileCornerScoopCardProps {
  label: string;
  value: string | number;
  surfaceColor: string;
  accentColor: string;
  icon: keyof typeof GLYPHS;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function ProfileCornerScoopCard({
  label,
  value,
  surfaceColor,
  accentColor,
  icon,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onPress,
  testID,
}: ProfileCornerScoopCardProps) {
  return (
    <HomeButton
      reducedMotion={reducedMotion}
      onPress={onPress}
      accessibilityLabel={`${label}: ${value}`}
      testID={testID}
      style={[styles.card, { backgroundColor: surfaceColor, borderColor: accentColor }]}
    >
      <View
        style={styles.scoopWrap}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width={82} height={76} viewBox="0 0 82 76" {...svgHiddenProps}>
          <Path
            d="M 0 0 L 82 0 Q 64 0 58 24 Q 52 52 24 56 Q 0 60 0 76 Z"
            fill={accentColor}
          />
        </Svg>
        <View style={styles.iconPos}>
          <Svg width={22} height={22} viewBox="0 0 24 24" {...svgHiddenProps}>
            <Path
              d={GLYPHS[icon]}
              stroke={HOME_COLORS.white}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </View>
      </View>

      <View style={styles.content}>
        <Text numberOfLines={1} style={[styles.label, typography.body]}>
          {label}
        </Text>
        <Text style={[styles.value, typography.heading]}>{value}</Text>
      </View>
    </HomeButton>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
    minHeight: 118,
    borderRadius: 28,
    borderWidth: 1.5,
    overflow: 'hidden',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  scoopWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 82,
    height: 76,
  },
  iconPos: {
    position: 'absolute',
    top: 16,
    left: 16,
  },
  content: {
    alignItems: 'flex-end',
    gap: 2,
    paddingTop: 28,
  },
  label: {
    color: HOME_COLORS.inkMuted,
    fontSize: 13,
  },
  value: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 30,
    letterSpacing: -0.6,
  },
});
