import type { PressableProps, StyleProp, ViewStyle } from 'react-native';
import { SpringPressable } from '../SpringPressable';

type HomeButtonProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  reducedMotion?: boolean;
};

/** Home surface button retaining its established accessibility and press behavior. */
export function HomeButton(props: HomeButtonProps) {
  return <SpringPressable {...props} />;
}
