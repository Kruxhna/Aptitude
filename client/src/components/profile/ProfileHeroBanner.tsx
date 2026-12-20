import React from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const RING_SIZE = 64;
const RING_STROKE = 3;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface ProfileHeroBannerProps {
  leagueName?: string;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onPressAction: () => void;
}

export function ProfileHeroBanner({
  leagueName,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onPressAction,
}: ProfileHeroBannerProps) {
  const subtitleKeyword = leagueName ? `${leagueName} sprints` : 'adaptive Sprints';

  return (
    <View style={styles.card} testID="profile-hero-banner">
      <View style={styles.leftCol}>
        <Text style={[styles.title, typography.heading]}>
          {'GATE Aptitude\nOlympiad'}
        </Text>
        <Text style={[styles.subtitle, typography.body]}>
          Sharpen speed with{' '}
          <Text style={[styles.highlight, typography.label]}>{subtitleKeyword}</Text>
        </Text>

        <View style={styles.ctaWrap}>
          <View
            style={styles.arcRing}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Svg width={RING_SIZE} height={RING_SIZE}>
              <Circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                stroke={HOME_COLORS.white}
                strokeWidth={RING_STROKE}
                strokeDasharray={`${RING_CIRCUMFERENCE * 0.72} ${RING_CIRCUMFERENCE}`}
                strokeLinecap="round"
                fill="none"
                rotation={-45}
                origin={`${RING_SIZE / 2}, ${RING_SIZE / 2}`}
              />
            </Svg>
          </View>

          <HomeButton
            reducedMotion={reducedMotion}
            onPress={onPressAction}
            accessibilityLabel="Start GATE Aptitude sprint challenge"
            testID="hero-olympiad-cta"
            style={styles.arrowCircle}
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
              <Path
                d="M5 12h14m-6-6 6 6-6 6"
                stroke={HOME_COLORS.white}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </Svg>
          </HomeButton>
        </View>
      </View>

      <View
        style={styles.artWrap}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width={126} height={138} viewBox="0 0 126 138" {...svgHiddenProps}>
          {/* Decorative doodles */}
          <Path d="M12 24l6 6m0-6-6 6" stroke="rgba(255,255,255,0.45)" strokeWidth={2} strokeLinecap="round" />
          <Circle cx={108} cy={24} r={5} stroke="rgba(255,255,255,0.4)" strokeWidth={2} fill="none" />
          <Path d="M104 112l6 6m0-6-6 6" stroke="rgba(255,255,255,0.4)" strokeWidth={2} strokeLinecap="round" />
          <Path
            d="M22 104l2.5 5 5.5.8-4 3.8 1 5.4-5-2.6-5 2.6 1-5.4-4-3.8 5.5-.8Z"
            fill={HOME_COLORS.olympiadHighlight}
          />
          <Path
            d="M96 34l2 4 4.4.6-3.2 3 .8 4.4-4-2.1-4 2.1.8-4.4-3.2-3 4.4-.6Z"
            fill={HOME_COLORS.white}
            opacity={0.85}
          />

          {/* Tilted Cartoon Golden Trophy */}
          <G transform="translate(64, 72) rotate(-14) translate(-64, -72)">
            {/* Handles */}
            <Path
              d="M36 42C22 42 22 66 36 68M92 42C106 42 106 66 92 68"
              stroke="#FFD15C"
              strokeWidth={6}
              strokeLinecap="round"
              fill="none"
            />
            {/* Outer Gold Cup */}
            <Path
              d="M36 32H92V60C92 78 78 90 64 90C50 90 36 78 36 60Z"
              fill="#FFD15C"
            />
            {/* Inner Purple Bowl Rim */}
            <Path
              d="M42 36H86V48C86 58 76 64 64 64C52 64 42 58 42 48Z"
              fill="#5D5AC2"
            />
            {/* Pink Star Emblem */}
            <Path
              d="M64 48l3.5 7 7.5 1.1-5.4 5.3 1.3 7.4-6.9-3.6-6.9 3.6 1.3-7.4-5.4-5.3 7.5-1.1Z"
              fill={HOME_COLORS.promoPink}
            />
            {/* Stem & Base */}
            <Rect x={57} y={88} width={14} height={18} rx={4} fill="#F5A623" />
            <Rect x={42} y={104} width={44} height={14} rx={7} fill="#FBA668" />
          </G>
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: HOME_COLORS.olympiadBg,
    borderRadius: 28,
    borderBottomWidth: 5,
    borderBottomColor: HOME_COLORS.olympiadLip,
    paddingHorizontal: 22,
    paddingVertical: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
    gap: 8,
  },
  leftCol: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  title: {
    color: HOME_COLORS.white,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    lineHeight: 18,
  },
  highlight: {
    color: HOME_COLORS.olympiadHighlight,
  },
  ctaWrap: {
    marginTop: 6,
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arcRing: {
    position: 'absolute',
  },
  arrowCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#1F212B',
  },
  artWrap: {
    width: 120,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
