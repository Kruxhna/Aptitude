import type { TextStyle } from 'react-native';

export const HOME_COLORS = {
  // Mockup surface, ink, and accent palette
  headerPink: '#F06482',
  headerSearchBg: '#F7A2B4',
  avatarYellow: '#F5B133',
  creamSurface: '#FCF7EB',
  iconBadgeBg: '#EAE2CE',
  amberBand: '#F2AE34',
  amberDot: '#B57816',
  leagueCircleBg: '#F9CE79',
  tealDome: '#3B8D80',
  tealPillDark: '#21574E',
  tealControlBg: '#8CBDB3',
  tealRingLight: '#D4ECE7',
  inkPrimary: '#1A1411',
  inkMuted: '#5A4F43',
  activityTeal: '#186A62',
  lessonsBerry: '#8B2D4B',
  dialTrack: '#A6D5CC',
  tabBarSurface: '#FBF6E8',

  // Shared semantic aliases used across home & path components
  coral: '#F06482',
  coralSoft: '#F7A2B4',
  coralDark: '#8B2D4B',
  cream: '#FCF7EB',
  creamMuted: '#EAE2CE',
  amber: '#F2AE34',
  amberSoft: '#F9CE79',
  teal: '#3B8D80',
  tealSoft: '#D4ECE7',
  deepTeal: '#21574E',
  ink: '#1A1411',
  white: '#FFFFFF',
  border: '#DED5B7',
  surround: '#F3ECDB',
} as const;

export type CardStatus = 'loading' | 'error' | 'empty' | 'ready';
export type CardActionMode = 'sprint' | 'review-path' | 'view-path' | 'none';

export type HomeTypography = Record<'body' | 'label' | 'heading', TextStyle>;

export const HOME_SYSTEM_TYPE: HomeTypography = {
  body: { fontWeight: '500' },
  label: { fontWeight: '700' },
  heading: { fontWeight: '800' },
};
