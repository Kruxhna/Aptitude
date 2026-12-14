import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockLightTap = jest.fn();
const mockCancelAnimation = jest.fn();
let mockDimensions = { width: 390, height: 844, scale: 2, fontScale: 1 };
const mockButtonHandlers: Record<string, () => void> = {};
let mockDialTap: (() => void) | undefined;
let mockDialGesture: {
  onPanResponderGrant: () => void;
  onPanResponderMove: (event: unknown, gesture: { dx: number }) => void;
  onPanResponderRelease: (event: unknown, gesture: { dx: number }) => void;
};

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
      onAccessibilityTap,
      accessibilityRole,
      accessibilityLabel,
      accessibilityValue,
      accessibilityElementsHidden,
      importantForAccessibility,
      testID,
      pointerEvents,
    } = props;
    if (tag === 'button' && accessibilityLabel && typeof onPress === 'function') {
      mockButtonHandlers[accessibilityLabel] = onPress;
    }
    if (testID === 'lesson-dial') mockDialTap = onAccessibilityTap;
    return React.createElement(
      tag,
      {
        'data-style': JSON.stringify(flatten(style)),
        'data-role': accessibilityRole,
        'data-label': accessibilityLabel,
        'data-value': accessibilityValue ? JSON.stringify(accessibilityValue) : undefined,
        'aria-valuenow': props['aria-valuenow'],
        'aria-valuetext': props['aria-valuetext'],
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
    Pressable: (props: any) =>
      serializeProps('button', {
        ...props,
        style: typeof props.style === 'function' ? props.style({ pressed: false }) : props.style,
      }),
    TouchableOpacity: (props: any) => serializeProps('button', props),
    StyleSheet: { create: (s: any) => s, absoluteFill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } },
    PanResponder: {
      create: (handlers: typeof mockDialGesture) => {
        mockDialGesture = handlers;
        return { panHandlers: {} };
      },
    },
    useWindowDimensions: () => mockDimensions,
    Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
  };
});

jest.mock('react-native-svg', () => {
  const React = require('react');
  const Svg = ({ children, viewBox, width, height, accessibilityElementsHidden, importantForAccessibility }: any) =>
    React.createElement(
      'svg',
      {
        viewBox,
        width,
        height,
        'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
        'data-important': importantForAccessibility,
      },
      children
    );
  const Path = ({ d, testID, stroke, strokeDasharray, strokeWidth, fill }: any) =>
    React.createElement('path', {
      d,
      'data-testid': testID,
      stroke,
      strokeDasharray,
      strokeWidth,
      fill,
    });
  const Circle = ({ cx, cy, r, testID, fill, stroke }: any) =>
    React.createElement('circle', { cx, cy, r, 'data-testid': testID, fill, stroke });
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Path,
    Circle,
  };
});

jest.mock('expo-image', () => {
  const React = require('react');
  return {
    Image: ({ source, testID, contentFit, accessibilityElementsHidden }: any) =>
      React.createElement('img', {
        'data-testid': testID ?? 'expo-image',
        'data-source': String(source),
        'data-contentfit': contentFit,
        'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
      }),
  };
});

jest.mock('../home/assets', () => ({ STUDY_PHOTO: 1 }));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    createAnimatedComponent: (Comp: any) => Comp,
    View: 'div',
  },
  useSharedValue: (v: any) => ({ value: v }),
  useAnimatedStyle: () => ({}),
  useAnimatedProps: (fn: () => any) => fn(),
  withTiming: (v: any) => v,
  withSpring: (v: any) => v,
  cancelAnimation: (...args: any[]) => mockCancelAnimation(...args),
}));

jest.mock('../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: false }),
}));

jest.mock('../../services/haptics', () => ({
  __esModule: true,
  default: { impactLight: (...args: any[]) => mockLightTap(...args) },
}));

import {
  LearningProgressCard,
  deriveLearningProgress,
  formatGreeting,
} from '../LearningProgressCard';
import type { PathNode } from '../../api';

function makeNode(overrides: Partial<PathNode> & { id: string }): PathNode {
  return {
    skill: 'QUANTITATIVE',
    topic: `Topic ${overrides.id}`,
    questionCount: 5,
    estimatedMinutes: 4,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.5, y: 0 },
    ...overrides,
  };
}

function makeFifteenNodes(completedCount: number, withCurrent = true): PathNode[] {
  return Array.from({ length: 15 }, (_, idx) => {
    const id = `node-${idx + 1}`;
    if (idx < completedCount) {
      return makeNode({
        id,
        skill: idx === 0 ? 'QUANTITATIVE' : 'VERBAL',
        state: idx === 0 ? 'PERFECT' : idx % 5 === 4 ? 'REVIEW' : 'COMPLETED',
        isBranch: idx === 2,
      });
    }
    if (idx === completedCount && withCurrent) {
      return makeNode({
        id,
        skill: 'SPATIAL',
        topic: '2D Rotations & Mirrors',
        state: 'CURRENT',
        isBranch: true,
      });
    }
    return makeNode({ id, state: 'LOCKED' });
  });
}

describe('LearningProgressCard', () => {
  const baseCallbacks = {
    onStartSprint: jest.fn(),
    onPressPath: jest.fn(),
    onPreviewLesson: jest.fn(),
    onPressStats: jest.fn(),
    onRetry: jest.fn(),
    onPressSearch: jest.fn(),
    onPressAvatar: jest.fn(),
    onPressChooseSprint: jest.fn(),
    onPressLeague: jest.fn(),
    onToggleSound: jest.fn(),
    soundEnabled: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockDialTap = undefined;
    mockDimensions = { width: 390, height: 844, scale: 2, fontScale: 1 };
    Object.keys(mockButtonHandlers).forEach((k) => delete mockButtonHandlers[k]);
  });

  describe('formatGreeting', () => {
    test('uses personal first name when provided', () => {
      expect(formatGreeting('Elizabeth')).toEqual({ greeting: 'Hi, Elizabeth', initial: 'E' });
      expect(formatGreeting('Elizabeth Jones')).toEqual({ greeting: 'Hi, Elizabeth', initial: 'E' });
    });

    test('falls back to "Hi there" for missing or default placeholder names', () => {
      expect(formatGreeting(undefined)).toEqual({ greeting: 'Hi there', initial: 'G' });
      expect(formatGreeting('')).toEqual({ greeting: 'Hi there', initial: 'G' });
      expect(formatGreeting('   ')).toEqual({ greeting: 'Hi there', initial: 'G' });
      expect(formatGreeting('GATE Aspirant')).toEqual({ greeting: 'Hi there', initial: 'G' });
    });
  });

  describe('deriveLearningProgress', () => {
    test('calculates 2 of 15 -> 13% and picks active CURRENT node', () => {
      const nodes = makeFifteenNodes(2, true);
      const summary = deriveLearningProgress({
        nodes,
        stats: {
          totalNodes: 15,
          completedCount: 2,
          progressPercent: 13,
          currentNodeId: 'node-3',
          currentTopic: '2D Rotations & Mirrors',
        },
        lastFetchedAt: 1000,
        isLoading: false,
        error: null,
      });

      expect(summary.status).toBe('ready');
      expect(summary.completedCount).toBe(2);
      expect(summary.totalNodes).toBe(15);
      expect(summary.percent).toBe(13);
      expect(summary.fraction).toBeCloseTo(2 / 15);
      expect(summary.skillLabel).toBe('Spatial aptitude');
      expect(summary.currentTopic).toBe('2D Rotations & Mirrors');
      expect(summary.currentNodeId).toBe('node-3');
      expect(summary.actionMode).toBe('sprint');
    });

    test('counts COMPLETED, PERFECT, and REVIEW including branches when stats absent', () => {
      const nodes: PathNode[] = [
        makeNode({ id: 'n1', state: 'PERFECT', isBranch: false }),
        makeNode({ id: 'n2', state: 'COMPLETED', isBranch: true }),
        makeNode({ id: 'n3', state: 'REVIEW', isBranch: true }),
        makeNode({ id: 'n4', state: 'CURRENT', skill: 'LOGICAL', topic: 'Syllogisms' }),
        makeNode({ id: 'n5', state: 'LOCKED' }),
      ];

      const summary = deriveLearningProgress({
        nodes,
        stats: null,
        lastFetchedAt: 1000,
        isLoading: false,
        error: null,
      });

      expect(summary.completedCount).toBe(3);
      expect(summary.totalNodes).toBe(5);
      expect(summary.percent).toBe(60);
      expect(summary.skillLabel).toBe('Logical aptitude');
      expect(summary.currentTopic).toBe('Syllogisms');
      expect(summary.actionMode).toBe('sprint');
    });

    test('ignores stats.currentNodeId when all 15 lessons are complete and returns review-path mode', () => {
      const nodes = makeFifteenNodes(15, false);
      const summary = deriveLearningProgress({
        nodes,
        stats: {
          totalNodes: 15,
          completedCount: 15,
          progressPercent: 100,
          currentNodeId: 'node-1',
          currentTopic: 'Algebra & Ratios',
        },
        lastFetchedAt: 1000,
        isLoading: false,
        error: null,
      });

      expect(summary.percent).toBe(100);
      expect(summary.fraction).toBe(1);
      expect(summary.currentNodeId).toBeNull();
      expect(summary.actionMode).toBe('review-path');
    });

    test('returns view-path mode when partially complete with no CURRENT node', () => {
      const nodes = makeFifteenNodes(4, false);
      const summary = deriveLearningProgress({
        nodes,
        stats: null,
        lastFetchedAt: 1000,
        isLoading: false,
        error: null,
      });

      expect(summary.completedCount).toBe(4);
      expect(summary.percent).toBe(27);
      expect(summary.actionMode).toBe('view-path');
    });

    test('distinguishes loading, error, and confirmed empty path', () => {
      expect(
        deriveLearningProgress({ nodes: [], stats: null, lastFetchedAt: null, isLoading: true, error: null }).status
      ).toBe('loading');

      expect(
        deriveLearningProgress({ nodes: [], stats: null, lastFetchedAt: null, isLoading: false, error: 'Offline' }).status
      ).toBe('error');

      expect(
        deriveLearningProgress({ nodes: [], stats: { totalNodes: 0, completedCount: 0, progressPercent: 0, currentNodeId: '', currentTopic: '' }, lastFetchedAt: 1000, isLoading: false, error: null }).status
      ).toBe('empty');
    });
  });

  describe('Rendering & Accessibility', () => {
    test('renders normal 2-of-15 card with accessible gauge, artwork, and all controls', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(2, true),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          date: new Date('2026-12-11T09:00:00Z'),
          ...baseCallbacks,
        })
      );

      expect(html).toContain('Hi, Elizabeth');
      expect(html).toContain('Spatial aptitude');
      expect(html).toContain('Learning progress');
      expect(html).toContain('2D Rotations &amp; Mirrors');
      expect(html).toContain('2 of 15');
      expect(html).toContain('13% complete');
      expect(html).toContain('Choose sprint');
      expect(html).toContain('View stats');
      expect(html).toContain('Current activity');
      expect(html).toContain('Lessons completed');
      expect(html).toContain('Start sprint');
      expect(html).toContain('data-label="Search lessons"');
      expect(html).toContain('data-label="Open mascot wardrobe"');
      expect(html).toContain('data-label="Open lesson list"');
      expect(html).toContain('data-label="Sound effects on. Tap to turn off"');
      expect(html).toContain('data-role="progressbar"');
      expect(html).toContain('2 of 15 lessons completed, 13 percent');
      expect(html).toContain('aria-valuenow="13"');
      expect(html).toContain('aria-valuetext="2D Rotations &amp; Mirrors"');
      expect(html).toContain('data-testid="gauge-progress-arc"');
      expect(html).toContain('data-testid="gauge-tip-dot"');
      expect(html).toContain('data-testid="study-photo"');
      expect(html).toContain('data-contentfit="cover"');
      expect(html).toContain('fill="#F2AE34"');
      expect(html).toContain('fill="#3B8D80"');
      expect(html).toContain('stroke="#B57816"');
      expect(html).toContain('stroke="#A6D5CC"');
      expect(html).toContain('data-label="Browse lessons"');
    });

    test('0 of 15 keeps a lesson dial handle with no completed arc', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(0, true),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      expect(html).toContain('0 of 15');
      expect(html).toContain('0% complete');
      expect(html).not.toContain('data-testid="gauge-progress-arc"');
      expect(html).toContain('data-testid="gauge-tip-dot"');
    });

    test('15 of 15 renders 100% complete and Review path once without duplicate sprint action', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(15, false),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      expect(html).toContain('100% complete');
      expect(html).toContain('Review path');
      expect(html).not.toContain('Start sprint:');
      expect((html.match(/data-label="Review path"/g) || []).length).toBe(1);
    });

    test('partial path with no CURRENT node renders View path with no sprint action', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(4, false),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      expect(html).toContain('View path');
      expect(html).not.toContain('Start sprint:');
      expect((html.match(/data-label="View path"/g) || []).length).toBe(1);
    });

    test('confirmed empty path renders No lessons available and omits gauge', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: [],
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      expect(html).toContain('No lessons available');
      expect(html).not.toContain('data-role="progressbar"');
      expect(html).not.toContain('% complete');
    });

    test('loading without saved path shows placeholder, failed fetch offers Retry', () => {
      const loadingHtml = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'GATE Aspirant',
          nodes: [],
          stats: null,
          lastFetchedAt: null,
          isLoading: true,
          error: null,
          ...baseCallbacks,
        })
      );
      expect(loadingHtml).toContain('Hi there');
      expect(loadingHtml).toContain('Loading');

      const errorHtml = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'GATE Aspirant',
          nodes: [],
          stats: null,
          lastFetchedAt: null,
          isLoading: false,
          error: 'Network failed',
          ...baseCallbacks,
        })
      );
      expect(errorHtml).toContain('Retry');
      mockButtonHandlers['Retry']?.();
      expect(baseCallbacks.onRetry).toHaveBeenCalledTimes(1);
    });

    test('triggers sprint, path, stats, search, avatar, sprint-choice and sound callbacks', () => {
      renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(2, true),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      mockButtonHandlers['Start sprint: 2D Rotations & Mirrors']?.();
      expect(baseCallbacks.onStartSprint).toHaveBeenCalledWith('node-3');

      mockButtonHandlers['Start current activity: 2D Rotations & Mirrors']?.();
      expect(baseCallbacks.onStartSprint).toHaveBeenCalledTimes(2);
      expect(baseCallbacks.onStartSprint).toHaveBeenLastCalledWith('node-3');

      mockButtonHandlers['Open lesson list']?.();
      expect(baseCallbacks.onPressPath).toHaveBeenCalledWith('node-3');

      mockButtonHandlers['View stats']?.();
      expect(baseCallbacks.onPressStats).toHaveBeenCalledTimes(1);

      mockButtonHandlers['Search lessons']?.();
      expect(baseCallbacks.onPressSearch).toHaveBeenCalledTimes(1);

      mockButtonHandlers['Open mascot wardrobe']?.();
      expect(baseCallbacks.onPressAvatar).toHaveBeenCalledTimes(1);

      mockButtonHandlers['Choose sprint']?.();
      expect(baseCallbacks.onPressChooseSprint).toHaveBeenCalledTimes(1);

      mockButtonHandlers['Open Sprint']?.();
      expect(baseCallbacks.onPressChooseSprint).toHaveBeenCalledTimes(2);
      mockButtonHandlers['Open League']?.();
      expect(baseCallbacks.onPressLeague).toHaveBeenCalledTimes(1);

      mockButtonHandlers['Sound effects on. Tap to turn off']?.();
      expect(baseCallbacks.onToggleSound).toHaveBeenCalledTimes(1);
    });

    test('dragging the completion dial browses the path without launching a sprint', () => {
      const props = {
        displayName: 'Elizabeth',
        nodes: makeFifteenNodes(2, true),
        stats: null,
        lastFetchedAt: 1234,
        isLoading: false,
        error: null,
        ...baseCallbacks,
      };
      const html = renderToStaticMarkup(React.createElement(LearningProgressCard, props));

      mockDialGesture.onPanResponderGrant();
      mockDialGesture.onPanResponderMove(null, { dx: 400 });
      mockDialGesture.onPanResponderRelease(null, { dx: 400 });

      expect(baseCallbacks.onPressPath).toHaveBeenCalledWith('node-15');
      expect(baseCallbacks.onStartSprint).not.toHaveBeenCalled();
      expect(html).toContain('13% complete');
    });

    test('VoiceOver double-tap opens the selected lesson preview', () => {
      renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          nodes: makeFifteenNodes(2),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      mockDialTap?.();
      expect(baseCallbacks.onPreviewLesson).toHaveBeenCalledWith(expect.objectContaining({ id: 'node-3' }));
    });

    test('stacks summary metrics and wraps the greeting on 360dp screen with fontScale >= 1.3', () => {
      mockDimensions = { width: 360, height: 740, scale: 2, fontScale: 1.5 };
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(2, true),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
        })
      );

      expect(html).toContain('&quot;flexDirection&quot;:&quot;column&quot;');
      expect(html).not.toContain('data-testid="actions-row"');
    });

    test('announces sound-off state when the preference is off and clamps over-100% stats', () => {
      const html = renderToStaticMarkup(
        React.createElement(LearningProgressCard, {
          displayName: 'Elizabeth',
          nodes: makeFifteenNodes(2, true),
          stats: null,
          lastFetchedAt: 1234,
          isLoading: false,
          error: null,
          ...baseCallbacks,
          soundEnabled: false,
        })
      );
      expect(html).toContain('Sound effects off. Tap to turn on');

      const summary = deriveLearningProgress({
        nodes: makeFifteenNodes(15, false),
        stats: {
          totalNodes: 15,
          completedCount: 20,
          progressPercent: 133,
          currentNodeId: 'node-1',
          currentTopic: 'Algebra & Ratios',
        },
        lastFetchedAt: 1234,
        isLoading: false,
        error: 'Timeout during background refresh',
      });

      expect(summary.status).toBe('ready');
      expect(summary.fraction).toBe(1);
      expect(summary.percent).toBe(100);
    });
  });
});
