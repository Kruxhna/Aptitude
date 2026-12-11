/**
 * HomeProgressArtwork.tsx
 * Decorative amber/teal bands, briefcase & star motifs, study photo, the wide
 * completion gauge and the three frosted Home controls.
 *
 * All decorative pieces pass touches through; only the controls are pressable.
 */

import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { Image } from 'expo-image';
import { buildGaugeGeometry, HOME_COLORS, CardStatus } from './homeTheme';
import { STUDY_PHOTO } from './assets';

const sansFont = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'sans-serif',
});

export interface HomeProgressArtworkProps {
  /** Measured width of the Home column (capped at 440 dp on wide screens). */
  width: number;
  fraction: number;
  percent: number;
  status: CardStatus;
  soundEnabled: boolean;
  playLabel: string;
  playAccessibilityLabel: string;
  fontFamily?: string;
  onPressSound: () => void;
  onPressPlay: () => void;
  onPressLessons: () => void;
}

interface ControlButtonProps {
  label: string;
  size: number;
  onPress: () => void;
  strong?: boolean;
  children: React.ReactNode;
}

function ControlButton({ label, size, onPress, strong, children }: ControlButtonProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.control,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: strong ? HOME_COLORS.frostedStrong : HOME_COLORS.frosted,
        },
        focused && styles.controlFocused,
        pressed && styles.controlPressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

export function HomeProgressArtwork({
  width,
  fraction,
  percent,
  status,
  soundEnabled,
  playLabel,
  playAccessibilityLabel,
  fontFamily,
  onPressSound,
  onPressPlay,
  onPressLessons,
}: HomeProgressArtworkProps) {
  const height = Math.round(width * 1.04);
  const gauge = useMemo(() => buildGaugeGeometry(fraction), [fraction]);
  const showGauge = status === 'ready';

  const photoSize = Math.round(width * 0.36);
  const scale = Math.max(0.8, Math.min(1.12, width / 358));
  const sideControl = Math.round(64 * scale);
  const playControl = Math.round(96 * scale);

  return (
    <View style={[styles.root, { height }]}>
      {/* Amber crest + teal crest + motifs + gauge (decorative, touch-through) */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 360 390"
          preserveAspectRatio="none"
          accessibilityElementsHidden={true}
          importantForAccessibility="no-hide-descendants"
        >
          {/* Broad amber band with a shallow crest */}
          <Path d="M 0 58 Q 180 -18 360 58 L 360 390 L 0 390 Z" fill={HOME_COLORS.amber} />

          {/* Overlapping teal section */}
          <Path d="M 0 182 Q 180 62 360 182 L 360 390 L 0 390 Z" fill={HOME_COLORS.teal} />

          {/* Briefcase motif on the amber crest */}
          <Circle cx="180" cy="66" r="34" fill={HOME_COLORS.cream} />
          <Path
            d="M 166 62 L 166 57 A 6 6 0 0 1 178 57 L 178 62"
            stroke={HOME_COLORS.ink}
            strokeWidth={3}
            fill="none"
          />
          <Path
            d="M 158 62 L 202 62 A 5 5 0 0 1 207 67 L 207 86 A 5 5 0 0 1 202 91 L 158 91 A 5 5 0 0 1 153 86 L 153 67 A 5 5 0 0 1 158 62 Z"
            fill={HOME_COLORS.ink}
          />
          <Circle cx="180" cy="75" r="3.5" fill={HOME_COLORS.amber} />

          {/* Star motif on the amber band */}
          <Circle cx="292" cy="108" r="35" fill={HOME_COLORS.amberSoft} />
          <Path
            d="M 292 89 L 297 101 L 310 102 L 300 110 L 303 123 L 292 116 L 281 123 L 284 110 L 274 102 L 287 101 Z"
            fill={HOME_COLORS.amber}
            stroke={HOME_COLORS.ink}
            strokeWidth={2}
          />
          <Path d="M 268 82 L 274 86 M 312 132 L 318 136 M 314 84 L 318 79" stroke={HOME_COLORS.ink} strokeWidth={2.5} />

          {/* Wide completion gauge across the teal section */}
          {showGauge && (
            <>
              <Path
                testID="gauge-track-arc"
                d={gauge.trackPath}
                stroke={HOME_COLORS.trackDotted}
                strokeWidth={7}
                strokeDasharray="4 10"
                strokeLinecap="round"
                fill="none"
              />
              {gauge.progressPath && (
                <Path
                  testID="gauge-progress-arc"
                  d={gauge.progressPath}
                  stroke={HOME_COLORS.cream}
                  strokeWidth={7}
                  strokeLinecap="round"
                  fill="none"
                />
              )}
              {fraction > 0 && (
                <>
                  <Circle
                    testID="gauge-tip-dot"
                    cx={gauge.tipX}
                    cy={gauge.tipY}
                    r={11}
                    fill={HOME_COLORS.ink}
                  />
                  <Circle cx={gauge.tipX} cy={gauge.tipY} r={4.5} fill={HOME_COLORS.cream} />
                </>
              )}
            </>
          )}
        </Svg>
      </View>

      {/* Cream-rimmed study photo anchored left across the amber/teal boundary */}
      <View
        style={[
          styles.photoWrap,
          {
            left: Math.round(width * 0.04),
            top: Math.round(height * 0.2),
            width: photoSize,
            height: photoSize,
            borderRadius: photoSize / 2,
          },
        ]}
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
      >
        <Image
          testID="study-photo"
          source={STUDY_PHOTO}
          style={styles.photo}
          contentFit="cover"
          accessible={false}
        />
      </View>

      {/* Readable percentage + frosted controls on the teal surface */}
      <View style={styles.bottomStack}>
        {showGauge && (
          <View style={styles.percentPill}>
            <Text
              style={[
                styles.percentText,
                fontFamily ? { fontFamily } : undefined,
              ]}
            >
              {percent}% complete
            </Text>
          </View>
        )}

        <View style={styles.controlsRow}>
          <ControlButton
            label={
              soundEnabled
                ? 'Sound effects on. Tap to turn off'
                : 'Sound effects off. Tap to turn on'
            }
            size={sideControl}
            onPress={onPressSound}
          >
            <Svg width={26} height={26} viewBox="0 0 24 24" accessibilityElementsHidden={true}>
              <Path d="M 3 9 L 7 9 L 12 5 L 12 19 L 7 15 L 3 15 Z" fill={HOME_COLORS.cream} />
              {soundEnabled ? (
                <Path
                  d="M 15.5 9 A 4.5 4.5 0 0 1 15.5 15 M 18 6.5 A 8 8 0 0 1 18 17.5"
                  stroke={HOME_COLORS.cream}
                  strokeWidth={2}
                  fill="none"
                />
              ) : (
                <Path d="M 15 9 L 21 15 M 21 9 L 15 15" stroke={HOME_COLORS.cream} strokeWidth={2} />
              )}
            </Svg>
          </ControlButton>

          <ControlButton
            label={playAccessibilityLabel}
            size={playControl}
            strong
            onPress={onPressPlay}
          >
            <View style={[styles.playInner, { width: playControl - 18, height: playControl - 18, borderRadius: (playControl - 18) / 2 }]}>
              <Svg width={30} height={30} viewBox="0 0 24 24" accessibilityElementsHidden={true}>
                <Path d="M 8 5.5 L 8 18.5 L 19 12 Z" fill={HOME_COLORS.ink} />
              </Svg>
            </View>
          </ControlButton>

          <ControlButton label="Open lesson list" size={sideControl} onPress={onPressLessons}>
            <Svg width={26} height={26} viewBox="0 0 24 24" accessibilityElementsHidden={true}>
              <Path d="M 4 6 L 20 6 M 4 12 L 20 12 M 4 18 L 20 18" stroke={HOME_COLORS.cream} strokeWidth={2.4} />
              <Circle cx="7" cy="6" r="1.8" fill={HOME_COLORS.cream} />
              <Circle cx="7" cy="12" r="1.8" fill={HOME_COLORS.cream} />
              <Circle cx="7" cy="18" r="1.8" fill={HOME_COLORS.cream} />
            </Svg>
          </ControlButton>
        </View>

        <Text style={[styles.playLabel, fontFamily ? { fontFamily } : undefined]}>{playLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    backgroundColor: HOME_COLORS.cream,
    overflow: 'hidden',
  },
  photoWrap: {
    position: 'absolute',
    borderWidth: 4,
    borderColor: HOME_COLORS.cream,
    overflow: 'hidden',
    shadowColor: HOME_COLORS.ink,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 7,
    elevation: 4,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  bottomStack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 18,
    alignItems: 'center',
    gap: 10,
  },
  percentPill: {
    backgroundColor: HOME_COLORS.deepTeal,
    paddingHorizontal: 18,
    paddingVertical: 6,
    borderRadius: 999,
  },
  percentText: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '800',
    color: HOME_COLORS.cream,
  },
  controlsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: 16,
  },
  control: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(253, 252, 232, 0.28)',
  },
  controlFocused: {
    borderColor: HOME_COLORS.cream,
    borderWidth: 3,
  },
  controlPressed: {
    opacity: 0.82,
  },
  playInner: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: HOME_COLORS.frosted,
  },
  playLabel: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '800',
    color: HOME_COLORS.cream,
    letterSpacing: 0.3,
  },
});

export default HomeProgressArtwork;
