import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import type { HomeTypography, SettingsTheme } from '../home/homeTheme';
import { SettingsIcon } from './SettingsIcon';

export interface GradientVolumeSliderProps {
  value: number;
  disabled?: boolean;
  onValueChange: (val: number) => void;
  onSlidingComplete: (val: number) => void;
  themeColors: SettingsTheme;
  typography: HomeTypography;
}

export function GradientVolumeSlider({
  value,
  disabled = false,
  onValueChange,
  onSlidingComplete,
  themeColors,
  typography,
}: GradientVolumeSliderProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: themeColors.card,
          borderColor: themeColors.cardBorder,
          borderWidth: themeColors.cardBorderWidth,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <SettingsIcon name="sound" size={22} color={themeColors.ink} />
        <Text style={[styles.title, typography.label, { color: themeColors.ink }]}>
          Sound Volume: {clamped}%
        </Text>
      </View>

      <View style={[styles.trackWrap, disabled && styles.disabledWrap]}>
        <View
          style={[styles.trackBg, { backgroundColor: themeColors.sliderTrackOff }]}
          pointerEvents="none"
        >
          <View style={[styles.trackFillClip, { width: `${clamped}%` }]}>
            <LinearGradient
              colors={[themeColors.sliderStart, themeColors.coral]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </View>
        </View>

        <Slider
          style={styles.slider}
          minimumValue={0}
          maximumValue={100}
          step={1}
          value={clamped}
          onValueChange={onValueChange}
          onSlidingComplete={onSlidingComplete}
          minimumTrackTintColor="transparent"
          maximumTrackTintColor="transparent"
          thumbTintColor={themeColors.coral}
          disabled={disabled}
          accessible={true}
          accessibilityLabel={`Sound volume slider, ${clamped} percent`}
          accessibilityHint="Slide left to decrease, right to increase volume"
          testID="volume-slider"
        />
      </View>

      <View style={styles.captionRow}>
        <Text style={[styles.caption, typography.body, { color: themeColors.muted }]}>
          Mute
        </Text>
        <Text style={[styles.caption, typography.body, { color: themeColors.muted }]}>
          Max
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  title: {
    fontSize: 15,
  },
  trackWrap: {
    height: 36,
    justifyContent: 'center',
    position: 'relative',
  },
  disabledWrap: {
    opacity: 0.45,
  },
  trackBg: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  trackFillClip: {
    height: '100%',
    borderRadius: 3,
    overflow: 'hidden',
  },
  slider: {
    width: '100%',
    height: 36,
  },
  captionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  caption: {
    fontSize: 12,
  },
});
