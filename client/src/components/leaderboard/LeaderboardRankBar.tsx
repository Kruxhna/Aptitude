import React, { useEffect, useState } from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, Line, Path, Pattern, Rect } from 'react-native-svg';
import type { LeaderboardEntry } from '../../stores/useLeaderboardStore';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const TROPHY_PATH =
  'M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H5a1 1 0 0 0-1 1v1a3 3 0 0 0 3 3h1m8-5h3a1 1 0 0 1 1 1v1a3 3 0 0 1-3 3h-1m-4 4v4m-4 3h8';
const STAR_PATH =
  'm12 3 2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8L12 3Z';

function rankVisuals(rank: number): {
  barFill: string;
  tileFill: string;
  hasAccentPill: boolean;
} {
  if (rank === 1) {
    return { barFill: HOME_COLORS.rank1Pink, tileFill: HOME_COLORS.rank1Tile, hasAccentPill: true };
  }
  if (rank === 2) {
    return { barFill: HOME_COLORS.rank2Cream, tileFill: HOME_COLORS.rank2Tile, hasAccentPill: false };
  }
  if (rank === 3) {
    return { barFill: HOME_COLORS.rank3Amber, tileFill: HOME_COLORS.rank3Tile, hasAccentPill: true };
  }
  return { barFill: HOME_COLORS.rankOtherBg, tileFill: '#CBE0DA', hasAccentPill: false };
}

export function computeBarRatio(score: number, maxScore: number): number {
  if (maxScore <= 0) return 0.44;
  const raw = Math.max(0, Math.min(1, score / maxScore));
  return Math.max(0.44, Math.min(0.72, 0.44 + raw * 0.28));
}

export interface LeaderboardRankBarProps {
  entry: LeaderboardEntry;
  maxScore: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPress?: (entry: LeaderboardEntry) => void;
}

export function LeaderboardRankBar({
  entry,
  maxScore,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion,
  onPress,
}: LeaderboardRankBarProps) {
  const { width: screenWidth } = useWindowDimensions();
  const [trackWidth, setTrackWidth] = useState(Math.max(240, Math.min(480, screenWidth - 60)));
  const { isReducedMotion, accessibleSpring } = useAccessibleAnimation();
  const skipMotion = reducedMotion ?? isReducedMotion;

  const targetRatio = computeBarRatio(entry.xp, maxScore);
  const animatedRatio = useSharedValue(skipMotion ? targetRatio : 0.44);

  useEffect(() => {
    animatedRatio.value = skipMotion
      ? targetRatio
      : (accessibleSpring(targetRatio, { damping: 18, stiffness: 200 }) as number);
    return () => cancelAnimation(animatedRatio);
  }, [targetRatio, skipMotion, accessibleSpring, animatedRatio]);

  const fillAnimatedStyle = useAnimatedStyle(() => ({
    width: Math.max(128, Math.round(trackWidth * animatedRatio.value)),
  }));

  const visuals = rankVisuals(entry.rank);
  const staticFillWidth = Math.max(128, Math.round(trackWidth * targetRatio));
  const initial = (entry.displayName?.trim().charAt(0) || 'A').toUpperCase();
  const shortScore = entry.xp >= 1000 ? `${(entry.xp / 1000).toFixed(1)}k` : `${entry.xp}`;

  return (
    <HomeButton
      reducedMotion={skipMotion}
      onPress={() => onPress?.(entry)}
      accessibilityLabel={`Rank ${entry.rank}, ${entry.displayName}, ${entry.xp} XP${entry.isYou ? ', you' : ''}`}
      testID={`rank-bar-${entry.rank}`}
      style={styles.rowButton}
    >
      <View
        style={styles.track}
        onLayout={({ nativeEvent }) => {
          if (nativeEvent.layout.width > 0) setTrackWidth(nativeEvent.layout.width);
        }}
      >
        <View
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg width="100%" height="100%">
            <Defs>
              <Pattern id="lb-stripes" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <Rect width="12" height="12" fill={HOME_COLORS.lbStripeBase} />
                <Line x1="0" y1="0" x2="0" y2="12" stroke={HOME_COLORS.lbStripeLine} strokeWidth="5" />
              </Pattern>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#lb-stripes)" />
          </Svg>
        </View>

        <View style={styles.barWrap}>
          <Animated.View
            style={[
              styles.fillBar,
              { width: staticFillWidth, backgroundColor: visuals.barFill },
              fillAnimatedStyle,
            ]}
          >
            <View style={[styles.trophyTile, { backgroundColor: visuals.tileFill }]}>
              <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path
                  d={entry.rank <= 3 ? TROPHY_PATH : STAR_PATH}
                  stroke={HOME_COLORS.inkPrimary}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </Svg>
            </View>
            <View style={styles.nameCluster}>
              <View style={styles.rankLine}>
                <Text style={[styles.rankText, typography.heading]}>#{entry.rank}</Text>
                {entry.isYou && (
                  <View style={styles.youBadge}>
                    <Text style={[styles.youText, typography.label]}>You</Text>
                  </View>
                )}
              </View>
              <Text numberOfLines={1} style={[styles.playerName, typography.body]}>
                {entry.displayName}
              </Text>
            </View>
          </Animated.View>

          {visuals.hasAccentPill && (
            <View style={[styles.accentPill, { backgroundColor: visuals.tileFill }]} />
          )}
        </View>

        <View style={styles.rightCluster}>
          <View style={styles.metricCircle}>
            <Text style={[styles.metricValue, typography.heading]}>{shortScore}</Text>
            <Text style={[styles.metricUnit, typography.label]}>XP</Text>
          </View>
          <View style={[styles.avatarCircle, entry.isYou && styles.avatarCircleYou]}>
            <Text style={[styles.avatarText, typography.heading]}>{initial}</Text>
          </View>
        </View>
      </View>
    </HomeButton>
  );
}

const styles = StyleSheet.create({
  rowButton: {
    width: '100%',
    borderRadius: 24,
    padding: 0,
    alignItems: 'stretch',
  },
  track: {
    width: '100%',
    height: 84,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: HOME_COLORS.lbStripeBase,
    flexDirection: 'row',
    alignItems: 'center',
  },
  barWrap: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 112,
  },
  fillBar: {
    height: '100%',
    borderRadius: 24,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  trophyTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameCluster: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rankLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rankText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 18,
  },
  youBadge: {
    backgroundColor: HOME_COLORS.inkPrimary,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 999,
  },
  youText: {
    color: HOME_COLORS.white,
    fontSize: 10,
  },
  playerName: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 13,
    opacity: 0.85,
  },
  accentPill: {
    width: 6,
    height: 36,
    borderRadius: 999,
    marginLeft: 6,
  },
  rightCluster: {
    position: 'absolute',
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: HOME_COLORS.white,
    borderWidth: 2,
    borderColor: HOME_COLORS.lbCanvasTeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValue: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 13,
    lineHeight: 15,
  },
  metricUnit: {
    color: HOME_COLORS.inkMuted,
    fontSize: 9,
    lineHeight: 10,
  },
  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: HOME_COLORS.avatarYellow,
    borderWidth: 2.5,
    borderColor: HOME_COLORS.creamSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircleYou: {
    borderColor: HOME_COLORS.rank1Pink,
  },
  avatarText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 18,
  },
});
