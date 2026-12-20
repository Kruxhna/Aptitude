import { Platform } from 'react-native';

export const svgHiddenProps: Record<string, any> =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true };
