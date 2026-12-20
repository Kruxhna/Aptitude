import React, { useEffect } from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import type { CurrentLeagueResponse } from '../../api';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const AnimatedCircle =
  typeof Animated?.createAnimatedComponent === 'function'
    ? Animated.createAnimatedComponent(Circle)
    : Circle;

const RING_SIZE = 56;
const STROKE = 5;
const RADIUS = (RING_SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export interface LeaguePromoCardProps {
  leagueInfo: CurrentLeagueResponse | null;
  activeTopic?: string | null;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPressLearnMore: () => void;
  onPressCard?: () => void;
}

export function LeaguePromoCard({
  leagueInfo,
  activeTopic,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion,
  onPressLearnMore,
  onPressCard,
}: LeaguePromoCardProps) {
  const { isReducedMotion, accessibleTiming } = useAccessibleAnimation();
  const skipMotion = reducedMotion ?? isReducedMotion;

  const currentLeague = leagueInfo?.currentLeague || 'Bronze';
  const nextTier = leagueInfo?.nextTier ?? null;
  const percent = Math.max(0, Math.min(100, Math.round(leagueInfo?.progressPercent ?? 0)));
  const rank = leagueInfo?.rank ?? null;

  const animatedProgress = useSharedValue(skipMotion ? percent : 0);

  useEffect(() => {
    animatedProgress.value = skipMotion
      ? percent
      : (accessibleTiming(percent, { duration: 500 }) as number);
    return () => cancelAnimation(animatedProgress);
  }, [percent, skipMotion, accessibleTiming, animatedProgress]);

  const animatedRingProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRCUMFERENCE * (1 - animatedProgress.value / 100),
  }));

  const staticOffset = CIRCUMFERENCE * (1 - percent / 100);
  const headline = nextTier ? `Climb to ${nextTier}` : `${currentLeague} Champion`;
  const tagSecondary = nextTier
    ? `→ ${nextTier}`
    : rank
    ? `Rank #${rank}`
    : 'Max Tier';

  return (
    <View style={styles.card} testID="league-promo-card">
      <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox="0 0 360 176" preserveAspectRatio="none">
          <Path
            d="M-12 135 C 60 65, 140 170, 225 90 C 280 40, 325 110, 380 48"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth={2}
            fill="none"
          />
          <Path
            d="M110 -12 C 145 75, 220 20, 285 112 C 315 154, 345 130, 372 162"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth={2}
            fill="none"
          />
        </Svg>
      </View>

      <View style={styles.topRow}>
        <View style={styles.ringWrap}>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${currentLeague} league progress`}
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            style={styles.ringBox}
          >
            <Svg width={RING_SIZE} height={RING_SIZE} {...svgHiddenProps}>
              <Circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RADIUS}
                stroke="#2B7A6C"
                strokeWidth={STROKE}
                fill={HOME_COLORS.creamSurface}
              />
              <AnimatedCircle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RADIUS}
                stroke={HOME_COLORS.inkPrimary}
                strokeWidth={STROKE}
                strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                strokeDashoffset={staticOffset}
                animatedProps={animatedRingProps}
                strokeLinecap="round"
                fill="none"
                rotation={-90}
                origin={`${RING_SIZE / 2}, ${RING_SIZE / 2}`}
              />
            </Svg>
            <View style={styles.ringCenterIcon} pointerEvents="none">
              <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
                <Path
                  d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"
                  fill={HOME_COLORS.inkPrimary}
                />
              </Svg>
            </View>
          </View>
          <View style={styles.percentPill} testID="promo-progress-badge">
            <Text style={[styles.percentText, typography.label]}>{percent}%</Text>
          </View>
        </View>

        <View style={styles.tagsColumn}>
          <View style={styles.tagLight}>
            <Text style={[styles.tagLightText, typography.label]}>{currentLeague} League</Text>
          </View>
          <View style={styles.tagDark}>
            <Text style={[styles.tagDarkText, typography.label]}>{tagSecondary}</Text>
          </View>
        </View>

        <HomeButton
          reducedMotion={skipMotion}
          onPress={onPressLearnMore}
          accessibilityLabel="Learn more about leagues"
          style={styles.learnMoreBtn}
        >
          <Svg width={16} height={16} viewBox="0 0 24 24" {...svgHiddenProps}>
            <Path
              d="M14 4h6v6m0-6-9 9m-1-8H7c-2 0-3 1-3 3v9c0 2 1 3 3 3h9c2 0 3-1 3-3v-3"
              fill="none"
              stroke={HOME_COLORS.white}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
          <Text style={[styles.learnMoreText, typography.label]}>Learn More</Text>
        </HomeButton>
      </View>

      <HomeButton
        reducedMotion={skipMotion}
        onPress={onPressCard || onPressLearnMore}
        accessibilityLabel={`${headline}${activeTopic ? `. Next topic: ${activeTopic}` : ''}`}
        style={styles.titleButton}
      >
        <Text style={[styles.headline, typography.heading]}>{headline}</Text>
        {activeTopic ? (
          <Text numberOfLines={1} style={[styles.topicCaption, typography.body]}>
            Next sprint: {activeTopic}
          </Text>
        ) : null}
      </HomeButton>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: HOME_COLORS.promoPink,
    borderRadius: 28,
    padding: 18,
    overflow: 'hidden',
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ringWrap: {
    position: 'relative',
    paddingRight: 16,
  },
  ringBox: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenterIcon: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  percentPill: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    backgroundColor: HOME_COLORS.inkPrimary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  percentText: {
    color: HOME_COLORS.white,
    fontSize: 11,
  },
  tagsColumn: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
    paddingLeft: 4,
  },
  tagLight: {
    backgroundColor: HOME_COLORS.promoTagLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    transform: [{ rotate: '-6deg' }],
  },
  tagLightText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 11,
  },
  tagDark: {
    backgroundColor: HOME_COLORS.promoTagDark,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    transform: [{ rotate: '5deg' }],
    marginLeft: 6,
  },
  tagDarkText: {
    color: HOME_COLORS.white,
    fontSize: 11,
  },
  learnMoreBtn: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 16,
  },
  learnMoreText: {
    color: HOME_COLORS.white,
    fontSize: 13,
  },
  titleButton: {
    alignItems: 'flex-start',
    paddingHorizontal: 0,
    paddingVertical: 2,
  },
  headline: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 22,
    letterSpacing: -0.4,
  },
  topicCaption: {
    color: HOME_COLORS.creamSurface,
    fontSize: 13,
    marginTop: 2,
  },
});
