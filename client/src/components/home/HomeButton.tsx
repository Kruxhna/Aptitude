import { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';
import { HOME_COLORS } from './homeTheme';

const AnimatedPressable =
  typeof Animated?.createAnimatedComponent === 'function'
    ? Animated.createAnimatedComponent(Pressable)
    : Pressable;

const webTransition = Platform.select({
  web: { transitionProperty: 'opacity', transitionDuration: '140ms', cursor: 'pointer' as const },
});

type HomeButtonProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  reducedMotion?: boolean;
};

export function HomeButton({
  style,
  reducedMotion,
  onPressIn,
  onPressOut,
  ...props
}: HomeButtonProps) {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const { isReducedMotion, accessibleSpring } = useAccessibleAnimation();
  const skipMotion = reducedMotion ?? isReducedMotion;
  const pressScale = useSharedValue(1);

  useEffect(() => {
    if (skipMotion) {
      pressScale.value = 1;
    }
    return () => cancelAnimation(pressScale);
  }, [skipMotion, pressScale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const handlePressIn = (event: GestureResponderEvent) => {
    setPressed(true);
    if (!skipMotion) {
      pressScale.value = accessibleSpring(0.96, { damping: 18, stiffness: 280 }) as number;
    }
    onPressIn?.(event);
  };

  const handlePressOut = (event: GestureResponderEvent) => {
    setPressed(false);
    pressScale.value = skipMotion
      ? 1
      : (accessibleSpring(1, { damping: 18, stiffness: 280 }) as number);
    onPressOut?.(event);
  };

  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.target,
        !skipMotion && webTransition,
        style,
        animatedStyle,
        focused && styles.focused,
        pressed && styles.pressed,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  target: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  focused: {
    outlineColor: HOME_COLORS.ink,
    outlineOffset: 3,
    outlineWidth: 2,
    outlineStyle: 'solid',
  },
  pressed: { opacity: 0.82 },
});
