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

  // Leaderboard surfaces & rank palette
  lbCanvasTeal: '#317D6F',
  lbBlobTeal: '#3C8B7C',
  lbGlassTeal: '#479486',
  lbStripeBase: '#368274',
  lbStripeLine: '#2E7265',
  rank1Pink: '#F06482',
  rank1Tile: '#F6849C',
  rank2Cream: '#FCF7EB',
  rank2Tile: '#EFE8D1',
  rank3Amber: '#F5A92D',
  rank3Tile: '#F9BE56',
  rankOtherBg: '#E3F0EC',
  sheetCream: '#FCF7EB',
  promoPink: '#F26684',
  promoTagLight: '#F792A7',
  promoTagDark: '#B24F6A',

  // Sprint Learning Plan palette
  sprintCanvas: '#FCF8EB',
  sprintCardFill: '#ECE9D2',
  sprintCardOutline: '#DCD7C6',
  sprintBadgeMint: '#93D8CB',
  sprintBadgePink: '#F68DA2',
  sprintBadgeSand: '#EAE6D5',
  sprintCoralCurve: '#E95D78',
  sprintCoralRule: '#EC6C84',
  sprintCoralWash: '#F6BDC7',
  sprintDeltaPink: 'rgba(218, 175, 174, 0.42)',
  sprintDeltaSand: 'rgba(216, 211, 194, 0.50)',
  sprintInkMuted: '#6E675C',
  sprintRuleInactive: '#E5E0CE',
  sprintHeroBtn: '#EFEAD5',

  // Profile & Floating Obsidian Nav palette
  profileCanvas: '#F9F9FB',
  profileAvatarBg: '#DFD8FA',
  profileBellBorder: '#E3E5EC',
  profileNotifDot: '#EC6A6A',
  olympiadBg: '#787CE9',
  olympiadLip: '#666AD9',
  olympiadHighlight: '#FFD15C',
  peachSurface: '#FDF5EE',
  peachAccent: '#FBA668',
  peachAccentLight: '#FFB680',
  lavenderSurface: '#F1F2FD',
  lavenderAccent: '#7E83EC',
  lavenderRibbon: '#9CA3FA',
  lavenderRibbonLight: '#B0B6FC',
  neutralCard: '#F3F4F7',
  neutralRibbon: '#D3D5DA',
  neutralRibbonLight: '#E1E3E8',
  navPillBg: '#1C1F29',
  navActiveCircle: '#0B0D12',
  navIconActive: '#8F95F8',
  navIconInactive: '#6D7282',

  // Settings light-parchment palette
  settingsCanvas: '#F6F1E6',
  settingsHeaderBg: '#FCF9F2',
  settingsCard: '#FFFFFF',
  settingsCardBorder: '#EAE3D5',
  settingsInset: '#F4EFE4',
  settingsBackBtn: '#EFEAE0',
  settingsAvatarBg: '#C5C2F5',
  settingsMintActive: '#8CDAC9',
  settingsMintBadgeBg: '#D9F4EC',
  settingsMintBorder: '#4CBBA6',
  settingsMintText: '#0F766E',
  settingsCoral: '#F5844C',
  settingsToggleOff: '#DAD5C9',
  settingsSliderStart: '#9D9DF2',
  settingsInk: '#1A1411',
  settingsMuted: '#6E675C',
  settingsA11yBlue: '#2563EB',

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

export interface SettingsTheme {
  canvas: string;
  headerBg: string;
  card: string;
  cardBorder: string;
  cardBorderWidth: number;
  inset: string;
  backBtn: string;
  avatarBg: string;
  mintActive: string;
  mintBadgeBg: string;
  mintBorder: string;
  mintText: string;
  coral: string;
  coralText: string;
  toggleOff: string;
  sliderStart: string;
  sliderTrackOff: string;
  ink: string;
  muted: string;
  swatchTextOnColor: string;
}

export function resolveSettingsTheme(params: {
  isDark: boolean;
  isHighContrast: boolean;
  colors: {
    background: string;
    backgroundSoft: string;
    card: string;
    cardBorder: string;
    contrastBorder: string;
    backgroundElement: string;
    text: string;
    textMuted: string;
    primary: string;
  };
}): SettingsTheme {
  const { isDark, isHighContrast, colors } = params;

  if (!isDark && !isHighContrast) {
    return {
      canvas: HOME_COLORS.settingsCanvas,
      headerBg: HOME_COLORS.settingsHeaderBg,
      card: HOME_COLORS.settingsCard,
      cardBorder: HOME_COLORS.settingsCardBorder,
      cardBorderWidth: 1,
      inset: HOME_COLORS.settingsInset,
      backBtn: HOME_COLORS.settingsBackBtn,
      avatarBg: HOME_COLORS.settingsAvatarBg,
      mintActive: HOME_COLORS.settingsMintActive,
      mintBadgeBg: HOME_COLORS.settingsMintBadgeBg,
      mintBorder: HOME_COLORS.settingsMintBorder,
      mintText: HOME_COLORS.settingsMintText,
      coral: HOME_COLORS.settingsCoral,
      coralText: HOME_COLORS.settingsInk,
      toggleOff: HOME_COLORS.settingsToggleOff,
      sliderStart: HOME_COLORS.settingsSliderStart,
      sliderTrackOff: '#E4DFD3',
      ink: HOME_COLORS.settingsInk,
      muted: HOME_COLORS.settingsMuted,
      swatchTextOnColor: HOME_COLORS.white,
    };
  }

  // Adapt surfaces & typography live for Dark Mode and/or WCAG AAA High Contrast.
  return {
    canvas: isHighContrast ? colors.background : colors.backgroundSoft,
    headerBg: isHighContrast ? colors.background : colors.card,
    card: colors.card,
    cardBorder: isHighContrast ? colors.contrastBorder : colors.cardBorder,
    cardBorderWidth: isHighContrast ? 2 : 1,
    inset: colors.backgroundElement,
    backBtn: isDark ? '#2B3548' : colors.backgroundElement,
    avatarBg: HOME_COLORS.settingsAvatarBg,
    mintActive: isHighContrast ? colors.primary : isDark ? '#2DD4BF' : HOME_COLORS.settingsMintActive,
    mintBadgeBg: isDark ? '#113A36' : HOME_COLORS.settingsMintBadgeBg,
    mintBorder: isHighContrast ? colors.contrastBorder : HOME_COLORS.settingsMintBorder,
    mintText: isDark ? '#5EEAD4' : '#004D40',
    coral: isHighContrast && !isDark ? '#D9531E' : HOME_COLORS.settingsCoral,
    coralText: isHighContrast && !isDark ? HOME_COLORS.white : HOME_COLORS.settingsInk,
    toggleOff: isDark ? '#475569' : '#94A3B8',
    sliderStart: HOME_COLORS.settingsSliderStart,
    sliderTrackOff: isDark ? '#334155' : '#CBD5E1',
    ink: colors.text,
    muted: colors.textMuted,
    swatchTextOnColor: isDark && isHighContrast ? '#000000' : HOME_COLORS.white,
  };
}
