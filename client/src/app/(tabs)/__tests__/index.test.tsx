import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockPush = jest.fn();
const mockScrollTo = jest.fn();
const mockFetchPathTree = jest.fn().mockResolvedValue(undefined);
const mockFetchUserProfile = jest.fn().mockResolvedValue(undefined);
const mockSetSoundEnabled = jest.fn().mockResolvedValue(undefined);
const mockAnnounce = jest.fn();
const mockMediumTap = jest.fn();
const mockSprintStart = jest.fn();
const mockCapturedProps: Record<string, any> = {};
const mockLayoutHandlers: Record<string, (e: any) => void> = {};

let mockSoundEnabled = true;
let mockReducedMotion = false;
let mockScreenWidth = 390;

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

jest.mock('../../../components/SprintResumeCard',()=>({SprintResumeCard:()=>null}));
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
    Platform: { OS: 'web', select: (options: any) => options.web ?? options.default },
    StyleSheet: { create: (s: any) => s },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
    useWindowDimensions: () => ({ width: mockScreenWidth, height: 844, scale: 2, fontScale: 1 }),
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

jest.mock('../../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    preferences: { soundEnabled: mockSoundEnabled },
    setSoundEnabled: (...args: any[]) => mockSetSoundEnabled(...args),
    feedback: {
      announce: (...args: any[]) => mockAnnounce(...args),
      haptics: { mediumTap: (...args: any[]) => mockMediumTap(...args) },
      audio: { sprintStart: (...args: any[]) => mockSprintStart(...args) },
    },
  }),
}));

jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ isReducedMotionActive: mockReducedMotion }),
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

jest.mock('../../../components/home/LessonSearch', () => {
  const React = require('react');
  return {
    LessonSearch: (props: any) => {
      mockCapturedProps.search = props;
      return React.createElement('div', { 'data-mock': 'LessonSearch' });
    },
  };
});

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({}),
}));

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

jest.mock('../../../components/NodePreviewTooltip', () => {
  return {
    NodePreviewTooltip: (props: any) => {
      mockCapturedProps.tooltip = props;
      return null;
    },
  };
});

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
    mockSoundEnabled = true;
    mockReducedMotion = false;
    mockScreenWidth = 390;
    Object.keys(mockCapturedProps).forEach((k) => delete mockCapturedProps[k]);
    Object.keys(mockLayoutHandlers).forEach((k) => delete mockLayoutHandlers[k]);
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

  test('computePathScrollTarget honors an explicit target node from search', () => {
    const nodes: any[] = [
      { id: 'node-1', state: 'COMPLETED', position: { x: 0.5, y: 0 } },
      { id: 'node-2', state: 'CURRENT', position: { x: 0.2, y: 2 } },
      { id: 'node-3', state: 'LOCKED', position: { x: 0.5, y: 4 } },
    ];
    const target = computePathScrollTarget({
      nodes,
      canvasTopY: 500,
      mapHeadingY: 450,
      viewportHeight: 600,
      rowHeight: 135,
      topPadding: 50,
      targetNodeId: 'node-3',
    });
    // nodeCanvasY = 4 * 135 + 50 = 590; nodeYInScroll = 1090; centered = 1090 - 300 + 36 = 826
    expect(target).toBe(826);
  });

  test('places the panel first, moves stats below it, and wires every panel control', () => {
    const html = renderToStaticMarkup(React.createElement(HomeScreen));

    expect(html).toContain('data-mock="LearningProgressCard"');
    expect(html.indexOf('data-mock="LearningProgressCard"')).toBeLessThan(
      html.indexOf('data-testid="stats-row"')
    );
    expect(html).toContain('data-mock="LessonSearch"');
    expect(html).not.toContain('data-snap-interval=');

    // Card gets live/saved store state BEFORE Home's demo substitution.
    expect(mockCapturedProps.card.displayName).toBe('Elizabeth');
    expect(mockCapturedProps.card.nodes).toEqual([]);
    expect(mockCapturedProps.card.lastFetchedAt).toBeNull();
    expect(mockCapturedProps.card.isLoading).toBe(true);
    expect(mockCapturedProps.card.soundEnabled).toBe(true);

    mockCapturedProps.card.onPressStats();
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/dashboard');

    mockCapturedProps.card.onStartSprint('node-2-branch-spatial');
    expect(mockMediumTap).toHaveBeenCalledTimes(1);
    expect(mockSprintStart).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/sprint/[type]',
      params: { type: 'standard', mode: 'test', nodeId: 'node-2-branch-spatial' },
    });

    mockCapturedProps.card.onPressChooseSprint();
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/sprint');

    mockCapturedProps.card.onPressLeague();
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/leaderboard');

    mockCapturedProps.card.onPressAvatar();
    expect(mockPush).toHaveBeenCalledWith('/wardrobe');

    mockCapturedProps.card.onPressSearch();
    expect(mockCapturedProps.search.visible).toBe(false); // state update is not re-rendered by static markup

    mockCapturedProps.card.onRetry();
    expect(mockFetchPathTree).toHaveBeenCalledWith(true);
  });

  test('gives the learning path its own desktop column and scrolls from its measured origin', () => {
    mockScreenWidth = 1280;
    mockRefOverrides.push(
      { current: { scrollTo: mockScrollTo } },
      { current: 0 },
      { current: 0 },
      { current: 600 }
    );
    mockPathState.nodes = [
      { id: 'n1', state: 'CURRENT', position: { x: 0.5, y: 2 } },
    ];

    renderToStaticMarkup(React.createElement(HomeScreen));
    expect(mockCapturedProps.canvas.width).toBeGreaterThan(mockCapturedProps.card.width);
    mockLayoutHandlers['home-layout']({ nativeEvent: { layout: { y: 16 } } });
    mockLayoutHandlers['learning-path-panel']({ nativeEvent: { layout: { y: 24 } } });
    mockLayoutHandlers['path-canvas-wrapper']({ nativeEvent: { layout: { y: 120 } } });
    mockCapturedProps.card.onPressPath('n1');

    expect(mockScrollTo).toHaveBeenCalledWith({ y: 216, animated: true });
  });

  test('search selects a node, scrolls the map and keeps a locked lesson preview', () => {
    mockRefOverrides.push(
      { current: { scrollTo: mockScrollTo } },
      { current: 0 },
      { current: 0 },
      { current: 600 }
    );
    mockPathState = {
      nodes: [
        { id: 'n1', state: 'COMPLETED', position: { x: 0.5, y: 0 } },
        { id: 'n2', state: 'LOCKED', position: { x: 0.2, y: 2 } },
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

    const lockedNode = mockPathState.nodes[1];
    expect(mockCapturedProps.search.nodes).toEqual(mockPathState.nodes);
    mockCapturedProps.search.onSelect(lockedNode);

    // Scrolls to the selected node (y=2 -> 320 + 500 - 300 + 36 = 556)
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 556, animated: true });
    // Selecting a locked lesson never navigates into a sprint.
    expect(mockPush).not.toHaveBeenCalled();
    // Home renders the tooltip with the selected node on the follow-up render.
    expect(mockCapturedProps.tooltip).toBeDefined();
  });

  test('speaker toggle agrees with Settings and announces the new state', () => {
    renderToStaticMarkup(React.createElement(HomeScreen));
    mockCapturedProps.card.onToggleSound();
    expect(mockSetSoundEnabled).toHaveBeenCalledWith(false);
    expect(mockAnnounce).toHaveBeenCalledWith('Sound effects off');

    mockSoundEnabled = false;
    renderToStaticMarkup(React.createElement(HomeScreen));
    expect(mockCapturedProps.card.soundEnabled).toBe(false);
    mockCapturedProps.card.onToggleSound();
    expect(mockSetSoundEnabled).toHaveBeenCalledWith(true);
    expect(mockAnnounce).toHaveBeenCalledWith('Sound effects on');
  });

  test('does not auto-scroll on mount and respects reduced motion when scrolling to a lesson', () => {
    mockRefOverrides.push(
      { current: { scrollTo: mockScrollTo } },
      { current: 0 },
      { current: 0 },
      { current: 600 }
    );
    mockReducedMotion = true;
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
    expect(mockScrollTo).not.toHaveBeenCalled();

    mockLayoutHandlers.scroll?.({ nativeEvent: { layout: { height: 600 } } });
    mockLayoutHandlers['path-header']?.({ nativeEvent: { layout: { y: 450 } } });
    mockLayoutHandlers['path-canvas-wrapper']?.({ nativeEvent: { layout: { y: 500 } } });
    mockCapturedProps.card.onPressPath();
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 556, animated: false });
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

    // Confirmed empty snapshot hides PathCanvas.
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
