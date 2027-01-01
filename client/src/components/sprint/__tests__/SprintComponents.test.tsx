import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockCancelAnimation = jest.fn();
const mockButtonHandlers: Record<string, () => void> = {};
const mockPush = jest.fn();

jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { hostUri: '127.0.0.1:8081' } },
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

jest.mock('expo-router', () => ({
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
      accessibilityElementsHidden,
      importantForAccessibility,
      testID,
      pointerEvents,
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
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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
      animatedProps,
      stopColor,
      stopOpacity,
      strokeWidth,
      strokeDasharray,
      strokeLinecap,
      strokeLinejoin,
      clipPath,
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
          'data-stop-color': stopColor,
          'data-clip-path': clipPath,
        },
        children
      );
  return {
    __esModule: true,
    default: tag('svg'),
    Svg: tag('svg'),
    Defs: tag('defs'),
    LinearGradient: tag('linearGradient'),
    Stop: tag('stop'),
    ClipPath: tag('clipPath'),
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
      haptics: { lightTap: jest.fn(), mediumTap: jest.fn() },
      audio: { sprintStart: jest.fn() },
      announce: jest.fn(),
    },
  }),
}));

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../../components/home/LessonSearch', () => ({
  LessonSearch: () => null,
}));

jest.mock('../../../components/NodePreviewTooltip', () => ({
  NodePreviewTooltip: () => null,
}));

import { SprintPlanStatsRow } from '../SprintPlanStatsRow';
import {
  buildSplineSvgGeometry,
  buildSprintTrendSeries,
  SprintProgressSplineChart,
} from '../SprintProgressSplineChart';
import { SprintConfigControls, SprintLauncherSheet } from '../SprintLauncherSheet';
import {
  deriveSprintPlanState,
  getSprintGreetingFirstName,
} from '../../../app/(tabs)/sprint';
import SprintLauncherScreen from '../../../app/(tabs)/sprint';

describe('Sprint Learning Plan components and state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockButtonHandlers).forEach((k) => delete mockButtonHandlers[k]);
  });

  test('deriveSprintPlanState computes KPI counts, normalized average progress, and offline fallback', () => {
    const derived = deriveSprintPlanState({
      nodes: [
        {
          id: 'n1',
          skill: 'QUANTITATIVE',
          topic: 'Ratios',
          questionCount: 5,
          estimatedMinutes: 4,
          state: 'COMPLETED',
          isBranch: false,
          position: { x: 0.5, y: 0 },
        },
        {
          id: 'n2',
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
        completedCount: 2,
        progressPercent: 13,
        currentNodeId: 'n2',
        currentTopic: '2D Rotations & Mirrors',
      },
      progress: {
        skills: {
          verbal: { elo: 1280, score: 80 },
          quantitative: { elo: 1256, score: 76 },
          logical: { elo: 1220, score: 70 },
          spatial: { elo: 1316, score: 86 },
        },
      },
    });

    expect(derived.total).toBe(15);
    expect(derived.completed).toBe(2);
    expect(derived.upcoming).toBe(13);
    expect(derived.avgProgress).toBe(78);
    expect(derived.activeNodeId).toBe('n2');
    expect(derived.activeTopic).toBe('2D Rotations & Mirrors');

    // Empty/offline fallback uses 78% baseline rather than 0 blank hero
    const offlineDerived = deriveSprintPlanState({ nodes: [], stats: null, progress: null });
    expect(offlineDerived.total).toBe(0);
    expect(offlineDerived.avgProgress).toBe(0);

    expect(getSprintGreetingFirstName('Elizabeth Jones')).toBe('Elizabeth');
    expect(getSprintGreetingFirstName('GATE Aspirant')).toBe('Aspirant');
  });

  test('buildSprintTrendSeries aggregates skill history map and supports fallback series', () => {
    const realSeries = buildSprintTrendSeries(
      {
        history: {
          verbal: [
            { date: '2026-12-01', accuracy: 0.5, rating: 1100 },
            { date: '2026-12-02', accuracy: 0.7, rating: 1160 },
            { date: '2026-12-03', accuracy: 0.8, rating: 1220 },
          ],
          quantitative: [
            { date: '2026-12-01', accuracy: 0.6, rating: 1100 },
            { date: '2026-12-02', accuracy: 0.65, rating: 1160 },
            { date: '2026-12-03', accuracy: 0.85, rating: 1280 },
          ],
        } as any,
      },
      75
    );

    expect(realSeries.isFallback).toBe(false);
    expect(realSeries.sessionCount).toBe(3);
    expect(realSeries.points).toHaveLength(3);
    expect(realSeries.points[0].value).toBe(50);
    expect(realSeries.points[2].value).toBe(75);
    expect(realSeries.points[2].delta).toBe(15);

    const emptySeries = buildSprintTrendSeries({ history: [] }, 78);
    expect(emptySeries.isFallback).toBe(false);
    expect(emptySeries.points).toEqual([]);
    expect(emptySeries.sessionCount).toBe(0);
  });

  test('buildSplineSvgGeometry outputs cubic bezier paths for real points and handles 1 day', () => {
    const series = buildSprintTrendSeries(
      {
        history: {
          quantitative: [
            { date: '2026-12-01', accuracy: 0.5, rating: 1000, attempted: 5, correct: 2, avgSpeed: 3000 },
            { date: '2026-12-02', accuracy: 0.7, rating: 1120, attempted: 5, correct: 3, avgSpeed: 3000 },
            { date: '2026-12-03', accuracy: 0.8, rating: 1200, attempted: 5, correct: 4, avgSpeed: 3000 },
          ],
        },
      },
      0
    );
    const geom = buildSplineSvgGeometry(series.points, 350, 188);
    expect(geom.coords).toHaveLength(3);
    expect(geom.linePath).toContain('M ');
    expect(geom.linePath).toContain(' C ');
    expect(geom.areaPath.endsWith(' Z')).toBe(true);

    const single = buildSprintTrendSeries(
      {
        history: {
          quantitative: [
            { date: '2026-12-01', accuracy: 0.5, rating: 1000, attempted: 5, correct: 2, avgSpeed: 3000 },
          ],
        },
      },
      0
    );
    expect(single.points).toHaveLength(1);
    expect(buildSplineSvgGeometry(single.points, 350, 188).coords).toHaveLength(1);
  });

  test('SprintPlanStatsRow renders Total, Completed, Upcoming KPI cards and triggers callback', () => {
    const onPressCard = jest.fn();
    const html = renderToStaticMarkup(
      React.createElement(SprintPlanStatsRow, {
        total: 15,
        completed: 2,
        upcoming: 13,
        onPressCard,
      })
    );

    expect(html).toContain('#ECE9D2');
    expect(html).toContain('#DCD7C6');
    expect(html).toContain('#93D8CB');
    expect(html).toContain('#F68DA2');
    expect(html).toContain('#EAE6D5');
    expect(html).toContain('Total');
    expect(html).toContain('Completed');
    expect(html).toContain('Upcoming');
    expect(html).toContain('15');
    expect(html).toContain('13');

    mockButtonHandlers['Upcoming lessons: 13']?.();
    expect(onPressCard).toHaveBeenCalledWith('upcoming');
  });

  test('SprintProgressSplineChart shows empty first-session state with no invented series when history is empty', () => {
    const onSelectPoint = jest.fn();
    const series = buildSprintTrendSeries(null, 0);

    expect(series.points).toEqual([]);
    expect(series.sessionCount).toBe(0);

    const html = renderToStaticMarkup(
      React.createElement(SprintProgressSplineChart, {
        series,
        width: 350,
        onSelectPoint,
      })
    );

    expect(html).toContain('0 sprints');
    expect(html).not.toContain('August');
    expect(html).not.toContain('78%');
  });

  test('SprintConfigControls and SprintLauncherSheet forward mode, duration type, and nodeId cleanly', () => {
    const onChangeMode = jest.fn();
    const onChangeDuration = jest.fn();
    const onLaunch = jest.fn();
    const onOpenSkillPath = jest.fn();
    const onClose = jest.fn();

    const html = renderToStaticMarkup(
      React.createElement(SprintConfigControls, {
        mode: 'learn',
        durationType: 'deep',
        activeTopic: '2D Rotations & Mirrors',
        activeNodeId: 'node-2-branch-spatial',
        onChangeMode,
        onChangeDuration,
        onLaunch,
        onOpenSkillPath,
      })
    );

    expect(html).toContain('Ranked Test');
    expect(html).toContain('Learn Mode');
    expect(html).toContain('Start Guided Practice');
    expect(html).toContain('2D Rotations &amp; Mirrors');

    mockButtonHandlers['Ranked Test mode, ELO and timer enabled']?.();
    expect(onChangeMode).toHaveBeenCalledWith('test');

    mockButtonHandlers['Quick sprint, 5m · 5Q']?.();
    expect(onChangeDuration).toHaveBeenCalledWith('quick');

    mockButtonHandlers['Pick any topic from skill path']?.();
    expect(onOpenSkillPath).toHaveBeenCalledTimes(1);

    mockButtonHandlers['Launch deep learn sprint']?.();
    expect(onLaunch).toHaveBeenCalledWith('deep', 'learn', 'node-2-branch-spatial');

    const sheetHtml = renderToStaticMarkup(
      React.createElement(SprintLauncherSheet, {
        visible: true,
        onClose,
        mode: 'test',
        durationType: 'standard',
        activeNodeId: 'node-2-branch-spatial',
        onChangeMode,
        onChangeDuration,
        onLaunch,
      })
    );
    expect(sheetHtml).toContain('Configure Sprint');
    mockButtonHandlers['Launch standard test sprint']?.();
    expect(onClose).toHaveBeenCalled();
    expect(onLaunch).toHaveBeenCalledWith('standard', 'test', 'node-2-branch-spatial');
  });

  test('SprintLauncherScreen renders Learning plan shell cleanly', () => {
    const html = renderToStaticMarkup(React.createElement(SprintLauncherScreen));
    expect(html).toContain('Learning plan');
    expect(html).toContain('Course completion');
    expect(html).toContain('Configure sprint');
    expect(html).toContain('Start sprint');
  });
});
