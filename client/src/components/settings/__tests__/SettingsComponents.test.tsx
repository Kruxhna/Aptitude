import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockNavigate = jest.fn();
const mockCanGoBack = jest.fn(() => false);
const mockCancelAnimation = jest.fn();

const mockSetThemeMode = jest.fn();
const mockSetIsHighContrast = jest.fn();
const mockSetIsDyslexicFont = jest.fn();
const mockSetReducedMotion = jest.fn();
const mockSetColorBlindMode = jest.fn();
const mockUpdatePreferences = jest.fn().mockResolvedValue(undefined);
const mockSetSoundEnabled = jest.fn().mockResolvedValue(undefined);
const mockApiUpdatePreferences = jest.fn().mockResolvedValue({ preferences: {} });

const mockSelectionChange = jest.fn();
const mockMediumTap = jest.fn();
const mockLightTap = jest.fn();
const mockButtonTap = jest.fn();

let mockA11yState: any = {};
let mockFeedbackPrefs: any = {};
let mockMascotState: any = {};

const mockPressableHandlers: Record<string, () => void> = {};
const mockSliderHandlers: {
  onValueChange?: (val: number) => void;
  onSlidingComplete?: (val: number) => void;
} = {};

jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.0.0' } },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    navigate: mockNavigate,
    canGoBack: mockCanGoBack,
  }),
}));

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  return {
    LinearGradient: ({ colors, children }: any) =>
      React.createElement('div', { 'data-mock': 'LinearGradient', 'data-colors': JSON.stringify(colors) }, children),
  };
});

jest.mock('@react-native-community/slider', () => {
  const React = require('react');
  return function MockSlider(props: any) {
    mockSliderHandlers.onValueChange = props.onValueChange;
    mockSliderHandlers.onSlidingComplete = props.onSlidingComplete;
    return React.createElement('input', {
      type: 'range',
      value: props.value,
      disabled: props.disabled,
      'data-testid': props.testID,
      'aria-label': props.accessibilityLabel,
      readOnly: true,
    });
  };
});

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const serialize = (tag: string, props: any) => {
    const {
      children,
      style,
      contentContainerStyle,
      onPress,
      accessibilityRole,
      accessibilityLabel,
      accessibilityState,
      accessibilityElementsHidden,
      testID,
      disabled,
    } = props;

    if (tag === 'button' && typeof onPress === 'function') {
      if (testID) mockPressableHandlers[testID] = onPress;
      if (accessibilityLabel) mockPressableHandlers[accessibilityLabel] = onPress;
    }

    return React.createElement(
      tag,
      {
        'data-style': JSON.stringify(flatten(style)),
        'data-content-style': contentContainerStyle ? JSON.stringify(flatten(contentContainerStyle)) : undefined,
        'data-role': accessibilityRole,
        'data-label': accessibilityLabel,
        'aria-checked': accessibilityState?.checked,
        'aria-selected': accessibilityState?.selected,
        'aria-disabled': accessibilityState?.disabled ?? disabled,
        'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
        'data-testid': testID,
      },
      children
    );
  };

  return {
    View: (props: any) => serialize('div', props),
    Text: (props: any) => serialize('span', props),
    ScrollView: (props: any) => serialize('div', props),
    Pressable: (props: any) =>
      serialize('button', {
        ...props,
        style: typeof props.style === 'function' ? props.style({ pressed: false }) : props.style,
      }),
    StyleSheet: {
      create: (s: any) => s,
      absoluteFill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
    },
    Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: ({ children, style }: any) => {
      const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
      return React.createElement('div', { 'data-testid': 'safe-area', 'data-style': JSON.stringify(flat || {}) }, children);
    },
    useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }),
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const tag =
    (name: string) =>
    ({ children, accessibilityElementsHidden, strokeWidth, strokeLinecap, strokeLinejoin, ...rest }: any) =>
      React.createElement(
        name,
        {
          ...rest,
          'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
        },
        children
      );
  return {
    __esModule: true,
    default: tag('svg'),
    Svg: tag('svg'),
    Rect: tag('rect'),
    Circle: tag('circle'),
    Path: tag('path'),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: {
      createAnimatedComponent: (Comp: any) => Comp,
      View: (props: any) => React.createElement(View, props),
    },
    useSharedValue: (v: any) => ({ value: v }),
    useAnimatedStyle: () => ({}),
    withSpring: (v: any) => v,
    withTiming: (v: any) => v,
    cancelAnimation: (...args: any[]) => mockCancelAnimation(...args),
  };
});

jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => mockA11yState,
}));

jest.mock('../../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    preferences: mockFeedbackPrefs,
    updatePreferences: (...args: any[]) => mockUpdatePreferences(...args),
    setSoundEnabled: (...args: any[]) => mockSetSoundEnabled(...args),
    feedback: {
      haptics: {
        lightTap: (...args: any[]) => mockLightTap(...args),
        mediumTap: (...args: any[]) => mockMediumTap(...args),
        selectionChange: (...args: any[]) => mockSelectionChange(...args),
      },
      audio: { buttonTap: (...args: any[]) => mockButtonTap(...args) },
      announce: jest.fn(),
    },
  }),
}));

jest.mock('../../../mascot/MascotContext', () => ({
  useMascot: () => mockMascotState,
}));

jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: (selector: any) =>
    selector({
      displayName: 'Krushna',
      socialOptOut: { friendLeaderboard: false, battles: false, clubVisibility: false },
    }),
}));

jest.mock('../../../stores/useLeaderboardStore', () => ({
  useLeaderboardStore: {
    getState: () => ({ fetchLeaderboard: jest.fn().mockResolvedValue(undefined) }),
  },
}));

jest.mock('../../../components/SprintyMascot', () => {
  const React = require('react');
  return {
    SprintyMascot: (props: any) =>
      React.createElement('div', { 'data-mock': 'SprintyMascot', 'data-size': props.size }),
  };
});

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: (fontFamily?: string) => ({
    body: fontFamily ? { fontFamily } : {},
    label: fontFamily ? { fontFamily } : {},
    heading: fontFamily ? { fontFamily } : {},
  }),
}));

jest.mock('../../../api', () => ({
  api: {
    updatePreferences: (...args: any[]) => mockApiUpdatePreferences(...args),
  },
}));

import { getPalette } from '../../../constants/theme';
import { HOME_COLORS, resolveSettingsTheme } from '../../home/homeTheme';
import SettingsScreen from '../../../app/(tabs)/settings';

describe('Settings screen & components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockPressableHandlers).forEach((k) => delete mockPressableHandlers[k]);
    mockSliderHandlers.onValueChange = undefined;
    mockSliderHandlers.onSlidingComplete = undefined;

    mockA11yState = {
      themeMode: 'system',
      isHighContrast: false,
      isDyslexicFont: false,
      reducedMotion: 'system',
      colorBlindMode: 'none',
      isDark: false,
      isReducedMotionActive: false,
      colors: getPalette(false, false, 'none'),
      fontFamily: undefined,
      setThemeMode: mockSetThemeMode,
      setIsHighContrast: mockSetIsHighContrast,
      setIsDyslexicFont: mockSetIsDyslexicFont,
      setReducedMotion: mockSetReducedMotion,
      setColorBlindMode: mockSetColorBlindMode,
    };

    mockFeedbackPrefs = {
      hapticsEnabled: true,
      soundEnabled: true,
      soundVolume: 70,
    };

    mockMascotState = {
      activeCostume: 'DEFAULT',
    };
  });

  test('renders parchment design sections, WCAG pill, header controls, and floating-nav clearance', () => {
    const html = renderToStaticMarkup(<SettingsScreen />);

    expect(html).toContain('Settings');
    expect(html).toContain('ACCESSIBILITY &amp; DISPLAY');
    expect(html).toContain('Theme Mode');
    expect(html).toContain('SPRINTY Wardrobe &amp; Cosmetics');
    expect(html).toContain('Active Skin: DEFAULT');
    expect(html).toContain('Sound Volume: 70%');
    expect(html).toContain('1.0.0');
    expect(html).toContain('Verified ✓');
    expect(html).toContain(HOME_COLORS.settingsCanvas);
    expect(html).toContain('&quot;paddingBottom&quot;:116');
  });

  test('switches Theme Mode and adapts Settings palette dynamically for Dark & High Contrast modes', () => {
    renderToStaticMarkup(<SettingsScreen />);
    mockPressableHandlers['theme-option-dark']();

    expect(mockSelectionChange).toHaveBeenCalledTimes(1);
    expect(mockSetThemeMode).toHaveBeenCalledWith('dark');

    const darkColors = getPalette(true, false, 'none');
    const darkTheme = resolveSettingsTheme({ isDark: true, isHighContrast: false, colors: darkColors });
    expect(darkTheme.canvas).toBe(darkColors.backgroundSoft);
    expect(darkTheme.card).toBe(darkColors.card);

    const hcDarkColors = getPalette(true, true, 'none');
    const hcTheme = resolveSettingsTheme({ isDark: true, isHighContrast: true, colors: hcDarkColors });
    expect(hcTheme.canvas).toBe('#000000');
    expect(hcTheme.cardBorder).toBe('#FFD700');
    expect(hcTheme.cardBorderWidth).toBe(2);
  });

  test('toggles High Contrast, Dyslexia Font, and Reduced Motion switches with accessibility state', () => {
    const html = renderToStaticMarkup(<SettingsScreen />);

    expect(html).toContain('data-testid="switch-high-contrast"');
    expect(html).toContain('data-testid="switch-dyslexia"');
    expect(html).toContain('data-testid="switch-reduced-motion"');

    mockPressableHandlers['switch-high-contrast']();
    mockPressableHandlers['switch-dyslexia']();
    mockPressableHandlers['switch-reduced-motion']();

    expect(mockMediumTap).toHaveBeenCalledTimes(3);
    expect(mockSetIsHighContrast).toHaveBeenCalledWith(true);
    expect(mockSetIsDyslexicFont).toHaveBeenCalledWith(true);
    expect(mockSetReducedMotion).toHaveBeenCalledWith(true);
  });

  test('updates color-blind preset and binds Active Validation Palette pills dynamically', () => {
    mockA11yState.colorBlindMode = 'protanopia';
    mockA11yState.colors = getPalette(false, false, 'protanopia');

    const html = renderToStaticMarkup(<SettingsScreen />);

    expect(html).toContain('Active Validation Palette:');
    expect(html).toContain('✓ Correct');
    expect(html).toContain('✕ Wrong');
    expect(html).toContain('⚡ Streak');
    expect(html).toContain('#0099FF');
    expect(html).toContain('#D95F02');

    mockPressableHandlers['colorblind-chip-deuteranopia']();
    expect(mockSelectionChange).toHaveBeenCalled();
    expect(mockSetColorBlindMode).toHaveBeenCalledWith('deuteranopia');
  });

  test('navigates to wardrobe on Customize CTA and to dashboard/home from header controls', () => {
    mockMascotState.activeCostume = 'GOLDEN_CROWN';
    const html = renderToStaticMarkup(<SettingsScreen />);

    expect(html).toContain('Active Skin: GOLDEN CROWN');

    mockPressableHandlers['wardrobe-customize-btn']();
    expect(mockPush).toHaveBeenCalledWith('/wardrobe');

    mockPressableHandlers['settings-avatar-btn']();
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/dashboard');

    mockPressableHandlers['settings-back-btn']();
    expect(mockNavigate).toHaveBeenCalledWith('/(tabs)');
  });

  test('persists Haptics, Sound Effects, and Sound Volume changes and disables slider when muted', async () => {
    renderToStaticMarkup(<SettingsScreen />);

    await mockPressableHandlers['switch-haptics']();
    expect(mockUpdatePreferences).toHaveBeenCalledWith({ hapticsEnabled: false });
    expect(mockApiUpdatePreferences).toHaveBeenCalledWith({ hapticsEnabled: false });

    mockPressableHandlers['switch-sound']();
    expect(mockSetSoundEnabled).toHaveBeenCalledWith(false);

    await mockSliderHandlers.onSlidingComplete?.(85);
    expect(mockUpdatePreferences).toHaveBeenCalledWith({ soundVolume: 85 });
    expect(mockButtonTap).toHaveBeenCalled();
    expect(mockApiUpdatePreferences).toHaveBeenCalledWith({ soundVolume: 85 });

    mockFeedbackPrefs.soundEnabled = false;
    const mutedHtml = renderToStaticMarkup(<SettingsScreen />);
    expect(mutedHtml).toContain('data-testid="volume-slider"');
    expect(mutedHtml).toContain('disabled=""');
  });
});
