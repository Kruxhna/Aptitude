import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockCancelAnimation = jest.fn();
const mockPush = jest.fn();
const mockSelectionChange = jest.fn();
const mockMediumTap = jest.fn();
const mockSprintStart = jest.fn();
const mockButtonHandlers: Record<string, () => void> = {};

jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { hostUri: '127.0.0.1:8081' } },
}));

jest.mock('expo-router', () => ({
  Tabs: () => null,
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('react-native', () => {
  const React = require('react');
  const flatten = (style: any): Record<string, any> => {
    if (!style) return {};
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
    return typeof style === 'object' ? style : {};
  };
  const serializeProps = (tag: string, props: any) => {
    const {
      children,
      style,
      onPress,
      accessibilityRole,
      accessibilityLabel,
      accessibilityState,
      accessibilityElementsHidden,
      importantForAccessibility,
      testID,
      pointerEvents,
      hitSlop,
    } = props;
    if (tag === 'button' && accessibilityLabel && typeof onPress === 'function') {
      mockButtonHandlers[accessibilityLabel] = onPress;
    }
    return React.createElement(
      tag,
      {
        'data-style': JSON.stringify(flatten(style)),
        'data-role': accessibilityRole,
        'data-label': accessibilityLabel,
        'aria-selected': accessibilityState?.selected,
        'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
        'data-important': importantForAccessibility,
        'data-testid': testID,
        'data-pointer': pointerEvents,
        onClick: onPress,
      },
      children
    );
  };
  return {
    View: (props: any) => serializeProps('div', props),
    Text: (props: any) => serializeProps('span', props),
    ScrollView: (props: any) => serializeProps('div', props),
    RefreshControl: () => null,
    Modal: ({ visible, children }: any) =>
      visible ? React.createElement('div', { 'data-mock': 'Modal' }, children) : null,
    Pressable: (props: any) =>
      serializeProps('button', {
        ...props,
        style: typeof props.style === 'function' ? props.style({ pressed: false }) : props.style,
      }),
    StyleSheet: {
      create: (s: any) => s,
      absoluteFill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
    },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
    Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: ({ children }: any) => React.createElement('div', {}, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const tag =
    (name: string) =>
    ({
      children,
      accessibilityElementsHidden,
      importantForAccessibility,
      strokeWidth,
      strokeDasharray,
      strokeLinecap,
      strokeLinejoin,
      fillRule,
      testID,
      ...rest
    }: any) =>
      React.createElement(
        name,
        {
          ...rest,
          'data-testid': testID,
          'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
          'data-important': importantForAccessibility,
        },
        children
      );
  return {
    __esModule: true,
    default: tag('svg'),
    Svg: tag('svg'),
    G: tag('g'),
    Rect: tag('rect'),
    Line: tag('line'),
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
    useAnimatedProps: (fn: () => any) => fn(),
    withTiming: (v: any) => v,
    withSpring: (v: any) => v,
    cancelAnimation: (...args: any[]) => mockCancelAnimation(...args),
  };
});

jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: false }),
}));

jest.mock('../../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    feedback: {
      haptics: {
        lightTap: jest.fn(),
        mediumTap: (...args: any[]) => mockMediumTap(...args),
        selectionChange: (...args: any[]) => mockSelectionChange(...args),
      },
      audio: { sprintStart: (...args: any[]) => mockSprintStart(...args) },
      announce: jest.fn(),
    },
  }),
}));

jest.mock('../../../components/SprintyMascot', () => {
  const React = require('react');
  return {
    SprintyMascot: (props: any) =>
      React.createElement('div', { 'data-mock': 'SprintyMascot', 'data-size': props.size }),
  };
});

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: (selector: any) =>
    selector({
      displayName: 'Elizabeth Jones',
      elo: { verbal: 1120, quantitative: 1200, logical: 1080, spatial: 1150 },
      totalXp: 1450,
      gems: 120,
      currentStreak: 4,
      freezesAvailable: 1,
      achievements: [],
      activeCostume: 'GOLDEN_CROWN',
      currentLeague: 'Silver',
      lastActiveAt: null,
      fetchUserProfile: jest.fn().mockResolvedValue(undefined),
    }),
}));

jest.mock('../../../stores/usePathStore', () => ({
  usePathStore: (selector: any) =>
    selector({
      nodes: [
        {
          id: 'node-2',
          skill: 'SPATIAL',
          topic: '2D Rotations & Mirrors',
          questionCount: 5,
          estimatedMinutes: 4,
          state: 'CURRENT',
          isBranch: true,
          position: { x: 0.2, y: 1 },
        },
      ],
      stats: {
        totalNodes: 15,
        completedCount: 5,
        progressPercent: 33,
        currentNodeId: 'node-2',
        currentTopic: '2D Rotations & Mirrors',
      },
      fetchPathTree: jest.fn().mockResolvedValue(undefined),
    }),
}));

import { ProfileHeroBanner } from '../ProfileHeroBanner';
import { ProfileCornerScoopCard } from '../ProfileCornerScoopCard';
import {
  buildPerformanceColumns,
  ProgressPerformanceCard,
} from '../ProgressPerformanceCard';
import { FloatingTabBar } from '../../app-tabs';
import DashboardScreen, { deriveProfileDashboardMetrics } from '../../../app/(tabs)/dashboard';
import { HOME_COLORS } from '../../home/homeTheme';

describe('Profile screen components and FloatingTabBar', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockButtonHandlers).forEach((k) => delete mockButtonHandlers[k]);
  });

  test('ProfileHeroBanner renders periwinkle hero, white halo arc, golden trophy SVG, and CTA', () => {
    const onPressAction = jest.fn();
    const html = renderToStaticMarkup(
      React.createElement(ProfileHeroBanner, {
        leagueName: 'Silver',
        onPressAction,
      })
    );

    expect(html).toContain('#787CE9');
    expect(html).toContain('#666AD9');
    expect(html).toContain('#FFD15C');
    expect(html).toContain('Mixed practice');
    expect(html).toContain('Silver sprints');

    mockButtonHandlers['Start GATE Aptitude sprint challenge']?.();
    expect(onPressAction).toHaveBeenCalledTimes(1);
  });

  test('ProfileCornerScoopCard renders peach and lavender organic scoops and metrics', () => {
    const onPressLessons = jest.fn();
    const html = renderToStaticMarkup(
      React.createElement(
        'div',
        null,
        React.createElement(ProfileCornerScoopCard, {
          label: 'Lessons',
          value: 12,
          surfaceColor: HOME_COLORS.peachSurface,
          accentColor: HOME_COLORS.peachAccent,
          icon: 'checklist',
          onPress: onPressLessons,
        }),
        React.createElement(ProfileCornerScoopCard, {
          label: 'Hours',
          value: 43,
          surfaceColor: HOME_COLORS.lavenderSurface,
          accentColor: HOME_COLORS.lavenderAccent,
          icon: 'clock',
        })
      )
    );

    expect(html).toContain('#FDF5EE');
    expect(html).toContain('#FBA668');
    expect(html).toContain('#F1F2FD');
    expect(html).toContain('#7E83EC');
    expect(html).toContain('Lessons');
    expect(html).toContain('Hours');
    expect(html).toContain('43');

    mockButtonHandlers['Lessons: 12']?.();
    expect(onPressLessons).toHaveBeenCalledTimes(1);
  });

  test('ProgressPerformanceCard renders stepped ribbons, dashed lines, anchor dots, and toggles modes', () => {
    const onToggleMode = jest.fn();
    const onSelectColumn = jest.fn();

    const html = renderToStaticMarkup(
      React.createElement(ProgressPerformanceCard, {
        history: {daily:[
          {date:'2026-06-01',sessionCount:2,activeMs:1000,xp:1},
          {date:'2026-07-01',sessionCount:3,activeMs:1200,xp:1},
        ]},
        progress: {
          skills: {
            verbal: { elo: 1120, score: 53 },
            quantitative: { elo: 1200, score: 67 },
            logical: { elo: 1080, score: 47 },
            spatial: { elo: 1150, score: 58 },
          },
        },
        onToggleMode,
        onSelectColumn,
      })
    );

    expect(html).toContain('Progress performance');
    expect(html).toContain('June');
    expect(html).toContain('2 sprints');
    expect(html).toContain('3 sprints');
    expect(html).toContain('#9CA3FA');

    mockButtonHandlers['Switch performance view, currently monthly lessons']?.();
    expect(onToggleMode).toHaveBeenCalledWith('skills');

    mockButtonHandlers['July: 3 sprints']?.();
    expect(onSelectColumn).toHaveBeenCalledWith(expect.objectContaining({ label: 'July', value: 3 }));

    const skillCols = buildPerformanceColumns(
      null,
      {
        skills: {
          verbal: { elo: 1120, score: 53 },
          quantitative: { elo: 1200, score: 67 },
          logical: { elo: 1080, score: 47 },
          spatial: { elo: 1150, score: 58 },
        },
      },
      'skills'
    );
    expect(skillCols).toHaveLength(4);
    expect(skillCols[1]).toMatchObject({ label: 'Quant', sublabel: '67% score', value: 67 });
  });

  test('FloatingTabBar renders 5 dark-pill slots with active periwinkle highlight and navigates on tap', () => {
    const emit = jest.fn(() => ({ defaultPrevented: false }));
    const navigate = jest.fn();

    const routes = [
      { key: 'r-index', name: 'index' },
      { key: 'r-sprint', name: 'sprint' },
      { key: 'r-leaderboard', name: 'leaderboard' },
      { key: 'r-dashboard', name: 'dashboard' },
      { key: 'r-settings', name: 'settings' },
    ];
    const descriptors = Object.fromEntries(routes.map((r) => [r.key, { options: {} }]));

    const html = renderToStaticMarkup(
      React.createElement(FloatingTabBar, {
        state: { index: 3, routes } as any,
        descriptors: descriptors as any,
        navigation: { emit, navigate } as any,
        insets: { top: 0, bottom: 16, left: 0, right: 0 },
      })
    );

    expect(html).toContain('data-testid="floating-nav-pill"');
    expect(html).toContain('data-testid="floating-nav-indicator"');
    expect(html).toContain('#1C1F29');
    expect(html).toContain('#0B0D12');
    expect(html).toContain('#8F95F8');
    expect(html).toContain('#6D7282');
    expect(html).toContain('data-testid="floating-tab-dashboard"');

    mockButtonHandlers['League tab']?.();
    expect(mockSelectionChange).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('leaderboard', undefined);
  });

  test('DashboardScreen and deriveProfileDashboardMetrics wire Sprinty avatar, hero sprint, and wardrobe', () => {
    const metrics = deriveProfileDashboardMetrics({
      displayName: 'Elizabeth Jones',
      elo: { verbal: 1120, quantitative: 1200, logical: 1080, spatial: 1150 },
      totalXp: 1450,
      currentStreak: 4,
      freezesAvailable: 1,
      achievementsCount: 0,
      pathStats: {
        totalNodes: 15,
        completedCount: 5,
        progressPercent: 33,
        currentNodeId: 'node-2',
        currentTopic: '2D Rotations & Mirrors',
      },
      progress: null,
      history: null,
    });
    expect(metrics.firstName).toBe('Elizabeth');
    expect(metrics.lessonsCount).toBe(5);
    expect(metrics.studyMinutes).toBe(0);
    expect(buildPerformanceColumns(null,null,'months')).toEqual([]);

    const html = renderToStaticMarkup(React.createElement(DashboardScreen));
    expect(html).toContain('Hello, Elizabeth');
    expect(html).toContain('data-mock="SprintyMascot"');
    expect(html).toContain('Skill ELO Breakdown');
    expect(html).toContain('Wardrobe');

    mockButtonHandlers['Open SPRINTY wardrobe']?.();
    expect(mockPush).toHaveBeenCalledWith('/wardrobe');

    mockButtonHandlers['Start GATE Aptitude sprint challenge']?.();
    expect(mockMediumTap).toHaveBeenCalledTimes(1);
    expect(mockSprintStart).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/sprint/[type]',
      params: { type: 'standard', mode: 'test' },
    });
  });
});
