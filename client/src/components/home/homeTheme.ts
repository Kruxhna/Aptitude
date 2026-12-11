import type { TextStyle } from 'react-native';

export const HOME_COLORS = {
  coral: '#F2647F',
  coralSoft: '#F9B7C3',
  coralDark: '#993347',
  cream: '#FDFBE8',
  creamMuted: '#F0EACF',
  amber: '#FCB034',
  amberSoft: '#FFCE74',
  teal: '#3F9183',
  tealSoft: '#BDE2D9',
  deepTeal: '#225A50',
  ink: '#1C1308',
  inkMuted: '#5D5143',
  white: '#FFFFFF',
  border: '#DED5B7',
  surround: '#F3ECDB',
};

export type CardStatus = 'loading' | 'error' | 'empty' | 'ready';
export type CardActionMode = 'sprint' | 'review-path' | 'view-path' | 'none';

export type HomeTypography = Record<'body' | 'label' | 'heading', TextStyle>;

export const HOME_SYSTEM_TYPE: HomeTypography = {
  body: { fontWeight: '500' },
  label: { fontWeight: '700' },
  heading: { fontWeight: '800' },
};
