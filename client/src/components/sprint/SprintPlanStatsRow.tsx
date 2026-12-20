import React from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export interface SprintPlanStatsRowProps {
  total: number;
  completed: number;
  upcoming: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPressCard?: (card: 'total' | 'completed' | 'upcoming') => void;
}

const KPI_GLYPHS = {
  total: 'm2 9 10-5 10 5-10 5L2 9Zm4 2v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5m4-2v6',
  completed: 'M12 6v14m0-14C9 4 6 4 3 5v13c3-1 6-1 9 2 3-3 6-3 9-2V5c-3-1-6-1-9 1Zm-6 3h3m-3 4h3',
  upcoming: 'M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 0v16m4-11h4m-4 4h4',
} as const;

export function SprintPlanStatsRow({
  total,
  completed,
  upcoming,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onPressCard,
}: SprintPlanStatsRowProps) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 365 || fontScale >= 1.25;

  const cards = [
    {
      key: 'total' as const,
      label: 'Total',
      value: total,
      badgeFill: HOME_COLORS.sprintBadgeMint,
      filled: true,
      glyph: KPI_GLYPHS.total,
    },
    {
      key: 'completed' as const,
      label: 'Completed',
      value: completed,
      badgeFill: HOME_COLORS.sprintBadgePink,
      filled: true,
      glyph: KPI_GLYPHS.completed,
    },
    {
      key: 'upcoming' as const,
      label: 'Upcoming',
      value: upcoming,
      badgeFill: HOME_COLORS.sprintBadgeSand,
      filled: false,
      glyph: KPI_GLYPHS.upcoming,
    },
  ];

  return (
    <View style={styles.row} testID="sprint-stats-row">
      {cards.map((item) => (
        <HomeButton
          key={item.key}
          reducedMotion={reducedMotion}
          onPress={() => onPressCard?.(item.key)}
          accessibilityLabel={`${item.label} lessons: ${item.value}`}
          testID={`kpi-card-${item.key}`}
          style={[
            styles.card,
            item.filled ? styles.cardFilled : styles.cardOutlined,
          ]}
        >
          <View
            style={[styles.floatingBadge, { backgroundColor: item.badgeFill }]}
            pointerEvents="none"
            accessibilityElementsHidden
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
              <Path
                d={item.glyph}
                fill="none"
                stroke={HOME_COLORS.inkPrimary}
                strokeWidth={1.85}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </View>

          <Text style={[styles.value, compact && styles.valueCompact, typography.heading]}>
            {item.value}
          </Text>
          <Text numberOfLines={1} style={[styles.label, typography.body]}>
            {item.label}
          </Text>
        </HomeButton>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingTop: 22,
  },
  card: {
    flex: 1,
    minWidth: 0,
    borderRadius: 28,
    paddingTop: 30,
    paddingBottom: 16,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    gap: 2,
  },
  cardFilled: {
    backgroundColor: HOME_COLORS.sprintCardFill,
  },
  cardOutlined: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: HOME_COLORS.sprintCardOutline,
  },
  floatingBadge: {
    position: 'absolute',
    top: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: HOME_COLORS.sprintCanvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 28,
    letterSpacing: -0.6,
  },
  valueCompact: {
    fontSize: 24,
  },
  label: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 12,
  },
});
