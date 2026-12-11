import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockPush = jest.fn();
const mockScrollTo = jest.fn();
const mockFetchPathTree = jest.fn().mockResolvedValue(undefined);
const mockFetchUserProfile = jest.fn().mockResolvedValue(undefined);
const mockCapturedProps: Record<string, any> = {};
const mockLayoutHandlers: Record<string, (e: any) => void> = {};

let mockPathState = {
  nodes: [] as any[],
  stats: null as any,
  lastFetchedAt: null as number | null,
  isLoading: true,
  error: null as string | null,
  fetchPathTree: mockFetchPathTree,
};

let mockUserState = {
  displayName: 'Elizabeth',
  currentStreak: 5,
  totalXp: 2450,
  currentLeague: 'Silver',
  elo: { verbal: 1050, quantitative: 1100, logical: 1080, spatial: 1040 },
  isPendingSync: false,
  fetchUserProfile: mockFetchUserProfile,
};

jest.mock('react-native', () => {
  const React = require('react');
  return {
    View: ({ children, testID, onLayout }: any) => {
      if (testID && typeof onLayout === 'function') {
        mockLayoutHandlers[testID] = onLayout;
      }
      return React.createElement('div', { 'data-rn': 'View', 'data-testid': testID }, children);
    },
    Text: ({ children }: any) => React.createElement('span', { 'data-rn': 'Text' }, children),
    ScrollView: ({ children, snapToInterval, onLayout }: any) => {
      if (typeof onLayout === 'function') {
        mockLayoutHandlers.scroll = onLayout;
      }
      return React.createElement(
        'div',
        {
          'data-testid': 'home-scroll',
          'data-snap-interval': snapToInterval !== undefined ? String(snapToInterval) : undefined,
        },
        children
      );
    },
    TouchableOpacity: ({ children }: any) => React.createElement('button', {}, children),
    RefreshControl: () => null,
    StyleSheet: { create: (s: any) => s },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  return {
    SafeAreaView: ({ children }: any) => React.createElement('div', { 'data-testid': 'safe-area' }, children),
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('../../../stores/usePathStore', () => ({
  usePathStore: (selector: any) => selector(mockPathState),
}));

jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: (selector: any) => selector(mockUserState),
}));

jest.mock('../../../components/LearningProgressCard', () => {
  const React = require('react');
  return {
    LearningProgressCard: (props: any) => {
      mockCapturedProps.card = props;
      return React.createElement('div', { 'data-mock': 'LearningProgressCard' });
    },
  };
});

jest.mock('../../../components/SprintyMascot', () => {
  const React = require('react');
  return {
    SprintyMascot: (props: any) => React.createElement('div', { 'data-mock': 'SprintyMascot', 'data-speech': props.speechText }),
  };
});

jest.mock('../../../components/PathCanvas', () => {
  const React = require('react');
  return {
    ROW_HEIGHT: 135,
    TOP_PADDING: 50,
    PathCanvas: (props: any) => {
      mockCapturedProps.canvas = props;
      return React.createElement('div', { 'data-mock': 'PathCanvas' });
    },
  };
});

jest.mock('../../../components/NodePreviewTooltip', () => ({
  NodePreviewTooltip: () => null,
}));

jest.mock('../../../services/haptics', () => ({
  __esModule: true,
  default: { impactLight: jest.fn() },
}));

const mockRefOverrides: Array<{ current: any }> = [];
const originalUseRef = React.useRef;
jest.spyOn(React, 'useRef').mockImplementation(((init: any) => {
  if (mockRefOverrides.length > 0) {
    return mockRefOverrides.shift()!;
  }
  return originalUseRef(init);
}) as any);

const { default: HomeScreen, computePathScrollTarget } = require('../index');

describe('HomeScreen & LearningProgressCard integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRefOverrides.length = 0;
    mockPathState = {
      nodes: [],
      stats: null,
      lastFetchedAt: null,
      isLoading: true,
      error: null,
      fetchPathTree: mockFetchPathTree,
    };
  });

  test('computePathScrollTarget jumps to CURRENT node using TOP_PADDING and ROW_HEIGHT', () => {
    const nodes: any[] = [
      { id: 'node-1', state: 'COMPLETED', position: { x: 0.5, y: 0 } },
      { id: 'node-2', state: 'CURRENT', position: { x: 0.2, y: 2 } },
    ];
    const target = computePathScrollTarget({
      nodes,
      canvasTopY: 500,
      mapHeadingY: 450,
      viewportHeight: 600,
      rowHeight: 135,
      topPadding: 50,
    });
    // nodeCanvasY = 2 * 135 + 50 = 320; nodeYInScroll = 820; centered = 820 - 300 + 36 = 556
    expect(target).toBe(556);
  });

  test('computePathScrollTarget jumps to map heading when there is no CURRENT node', () => {
    const nodes: any[] = [{ id: 'node-1', state: 'COMPLETED', position: { x: 0.5, y: 0 } }];
    const target = computePathScrollTarget({
      nodes,
      canvasTopY: 500,
      mapHeadingY: 450,
      viewportHeight: 600,
      rowHeight: 135,
      topPadding: 50,
    });
    expect(target).toBe(438);
  });

  test('passes raw store nodes before demo substitution, drops snapToInterval, and wires navigation', () => {
    const html = renderToStaticMarkup(React.createElement(HomeScreen));

    // Card renders; old Next up mascot row and white sprint card are gone
    expect(html).toContain('data-mock="LearningProgressCard"');
    expect(html).not.toContain('CONTINUE SPRINT');
    expect(html).not.toContain('data-mock="SprintyMascot"');

    // ScrollView allows free scrolling without snapToInterval locking over the card
    expect(html).not.toContain('data-snap-interval=');

    // Card gets live/saved store state BEFORE Home demo substitution
    expect(mockCapturedProps.card.displayName).toBe('Elizabeth');
    expect(mockCapturedProps.card.nodes).toEqual([]);
    expect(mockCapturedProps.card.lastFetchedAt).toBeNull();
    expect(mockCapturedProps.card.isLoading).toBe(true);

    // Stats action routes to /(tabs)/dashboard
    mockCapturedProps.card.onPressStats();
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/dashboard');

    // Start sprint passes type='standard' and active nodeId
    mockCapturedProps.card.onStartSprint('node-2-branch-spatial');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/sprint/[type]',
      params: { type: 'standard', nodeId: 'node-2-branch-spatial' },
    });

    // Retry invokes fetchPathTree(true)
    mockCapturedProps.card.onRetry();
    expect(mockFetchPathTree).toHaveBeenCalledWith(true);

    // PathCanvas gets DEFAULT_PATH_NODES before any fetch has succeeded
    expect(mockCapturedProps.canvas.nodes.length).toBeGreaterThan(0);
  });

  test('onPressPath scrolls using measured onLayout coordinates and hides PathCanvas when confirmed empty', () => {
    mockRefOverrides.push(
      { current: { scrollTo: mockScrollTo } },
      { current: 0 },
      { current: 0 },
      { current: 600 }
    );

    mockPathState = {
      nodes: [
        { id: 'n1', state: 'COMPLETED', position: { x: 0.5, y: 0 } },
        { id: 'n2', state: 'CURRENT', position: { x: 0.2, y: 2 } },
      ],
      stats: null,
      lastFetchedAt: 1234,
      isLoading: false,
      error: null,
      fetchPathTree: mockFetchPathTree,
    };

    renderToStaticMarkup(React.createElement(HomeScreen));
    mockLayoutHandlers.scroll?.({ nativeEvent: { layout: { height: 600 } } });
    mockLayoutHandlers['path-header']?.({ nativeEvent: { layout: { y: 450 } } });
    mockLayoutHandlers['path-canvas-wrapper']?.({ nativeEvent: { layout: { y: 500 } } });

    mockCapturedProps.card.onPressPath();
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 556, animated: true });
    mockRefOverrides.length = 0;

    // Confirmed empty snapshot hides PathCanvas
    mockCapturedProps.canvas = undefined;
    mockPathState = {
      nodes: [],
      stats: null,
      lastFetchedAt: 1234,
      isLoading: false,
      error: null,
      fetchPathTree: mockFetchPathTree,
    };
    const emptyHtml = renderToStaticMarkup(React.createElement(HomeScreen));
    expect(emptyHtml).not.toContain('data-mock="PathCanvas"');
  });
});
