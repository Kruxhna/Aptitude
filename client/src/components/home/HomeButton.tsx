import { useState } from 'react';
import { Platform, Pressable, StyleSheet, type PressableProps } from 'react-native';
import { HOME_COLORS } from './homeTheme';

const webTransition = Platform.select({
  web: { transitionProperty: 'opacity, transform', transitionDuration: '140ms', cursor: 'pointer' as const },
});

type HomeButtonProps = PressableProps & { reducedMotion?: boolean };

export function HomeButton({
  style,
  reducedMotion,
  ...props
}: HomeButtonProps) {
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={(state) => [
        styles.target,
        !reducedMotion && webTransition,
        typeof style === 'function' ? style(state) : style,
        focused && styles.focused,
        state.pressed && styles.pressed,
        state.pressed && !reducedMotion && styles.pressedMotion,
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
  pressedMotion: { transform: [{ scale: 0.97 }] },
});
