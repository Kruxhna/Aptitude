import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';

const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 28;
const THUMB_SIZE = 22;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - 6; // 3px inset on both ends

export interface SettingsSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  activeColor: string;
  inactiveColor: string;
  disabled?: boolean;
  accessibilityLabel: string;
  testID?: string;
}

export function SettingsSwitch({
  value,
  onValueChange,
  activeColor,
  inactiveColor,
  disabled = false,
  accessibilityLabel,
  testID,
}: SettingsSwitchProps) {
  const { isReducedMotion, accessibleSpring } = useAccessibleAnimation();
  const translateX = useSharedValue(value ? THUMB_TRAVEL : 0);

  useEffect(() => {
    const next = value ? THUMB_TRAVEL : 0;
    translateX.value = isReducedMotion
      ? next
      : (accessibleSpring(next, { damping: 18, stiffness: 260 }) as number);
    return () => cancelAnimation(translateX);
  }, [value, isReducedMotion, accessibleSpring, translateX]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  return (
    <Pressable
      onPress={() => {
        if (!disabled) onValueChange(!value);
      }}
      disabled={disabled}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
      accessible={true}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      testID={testID}
      style={[
        styles.track,
        {
          backgroundColor: value ? activeColor : inactiveColor,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Animated.View style={[styles.thumb, thumbStyle]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    padding: 3,
    justifyContent: 'center',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    backgroundColor: '#FFFFFF',
    shadowColor: '#1A1411',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.16,
    shadowRadius: 2,
    elevation: 2,
  },
});
