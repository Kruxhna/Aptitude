import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { HOME_COLORS } from '../home/homeTheme';

export type SettingsIconName =
  | 'chevron-left'
  | 'theme-system'
  | 'theme-light'
  | 'theme-dark'
  | 'contrast'
  | 'dyslexia'
  | 'motion'
  | 'haptics'
  | 'sound'
  | 'info'
  | 'a11y';

interface SettingsIconProps {
  name: SettingsIconName;
  size?: number;
  color?: string;
}

export function SettingsIcon({
  name,
  size = 20,
  color = HOME_COLORS.settingsInk,
}: SettingsIconProps) {
  switch (name) {
    case 'chevron-left':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Path
            d="M15 6l-6 6 6 6"
            stroke={color}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'theme-system':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Rect x={4} y={4} width={16} height={16} rx={3} stroke={color} strokeWidth={2} />
          <Path d="M4 20L20 4v13a3 3 0 0 1-3 3H4Z" fill={color} />
        </Svg>
      );

    case 'theme-light':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Circle cx={12} cy={12} r={4.2} stroke={color} strokeWidth={1.9} />
          <Path
            d="M12 2.5v2.3M12 19.2v2.3M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
            stroke={color}
            strokeWidth={1.9}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'theme-dark':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Path
            d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"
            stroke={color}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'contrast':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Path
            d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12Z"
            stroke={color}
            strokeWidth={1.85}
            strokeLinejoin="round"
          />
          <Circle cx={12} cy={12} r={3} stroke={color} strokeWidth={1.85} />
          <Path d="M12 9a3 3 0 0 1 0 6V9Z" fill={color} />
        </Svg>
      );

    case 'dyslexia':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Path
            d="M3.5 6.2c2.8-.8 5.8-.4 8.5 1.3 2.7-1.7 5.7-2.1 8.5-1.3v12.1c-2.8-.8-5.8-.4-8.5 1.2-2.7-1.6-5.7-2-8.5-1.2V6.2Z"
            stroke={color}
            strokeWidth={1.85}
            strokeLinejoin="round"
          />
          <Path d="M12 7.5v12" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
        </Svg>
      );

    case 'motion':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Circle cx={12} cy={12} r={3.5} stroke={color} strokeWidth={1.85} />
          <Path
            d="M7.5 6.5a7.8 7.8 0 0 0 0 11M16.5 6.5a7.8 7.8 0 0 1 0 11"
            stroke={color}
            strokeWidth={1.85}
            strokeLinecap="round"
          />
          <Path
            d="M4.5 9.2a11 11 0 0 0 0 5.6M19.5 9.2a11 11 0 0 1 0 5.6"
            stroke={color}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'haptics':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Rect x={8} y={4} width={8} height={16} rx={2} stroke={color} strokeWidth={1.85} />
          <Path
            d="M5 8.5v7M2.5 10.5v3M19 8.5v7M21.5 10.5v3"
            stroke={color}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'sound':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Path
            d="M4.5 9.5h3.8l4.7-3.8v12.6L8.3 14.5H4.5a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"
            stroke={color}
            strokeWidth={1.85}
            strokeLinejoin="round"
          />
          <Path
            d="M16.3 8.8a4.5 4.5 0 0 1 0 6.4M18.9 6.5a7.8 7.8 0 0 1 0 11"
            stroke={color}
            strokeWidth={1.85}
            strokeLinecap="round"
          />
        </Svg>
      );

    case 'info':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.85} />
          <Path d="M12 11v5M12 7.8v.4" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );

    case 'a11y':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden>
          <Circle cx={12} cy={12} r={10} fill={HOME_COLORS.settingsA11yBlue} />
          <Circle cx={12} cy={7.2} r={1.4} fill="#FFFFFF" />
          <Path
            d="M7.8 10.3h8.4M12 10.3v3.8M12 14.1l-2.3 4.1M12 14.1l2.3 4.1"
            stroke="#FFFFFF"
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
  }
}
