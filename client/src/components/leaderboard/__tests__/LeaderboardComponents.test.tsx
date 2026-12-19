import React from 'react';
const { renderToStaticMarkup } = require('react-dom/server');

const mockCancelAnimation = jest.fn();
const mockButtonHandlers: Record<string, () => void> = {};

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
        'aria-valuenow': props['aria-valuenow'],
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
    Modal: ({ visible, children }: any) => (visible ? React.createElement('div', { 'data-mock': 'Modal' }, children) : null),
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

jest.mock('react-native-svg', () => {
  const React = require('react');
  const tag =
    (name: string) =>
    ({
      children,
      accessibilityElementsHidden,
      importantForAccessibility,
      animatedProps,
      patternUnits,
      patternTransform,
      strokeWidth,
      strokeDasharray,
      strokeDashoffset,
      strokeLinecap,
      strokeLinejoin,
      ...rest
    }: any) =>
      React.createElement(
        name,
        {
          ...rest,
          'data-a11y-hidden': accessibilityElementsHidden ? 'true' : undefined,
          'data-important': importantForAccessibility,
          'data-pattern-transform': patternTransform,
        },
        children
      );
  return {
    __esModule: true,
    default: tag('svg'),
    Svg: tag('svg'),
    Defs: tag('defs'),
    Pattern: tag('pattern'),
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

import { computeBarRatio, LeaderboardRankBar } from '../LeaderboardRankBar';
import { LeaderboardPodiumCard } from '../LeaderboardPodiumCard';
import { LeaguePromoCard } from '../LeaguePromoCard';
import { LeagueTierModal } from '../LeagueTierModal';
import type { LeaderboardEntry } from '../../../stores/useLeaderboardStore';

const SAMPLE_ENTRIES: LeaderboardEntry[] = [
  { userId: 'u1', displayName: 'Vineet', rank: 1, xp: 150, streak: 5, league: 'Bronze' },
  { userId: 'u2', displayName: 'Priya', rank: 2, xp: 110, streak: 3, league: 'Bronze' },
  { userId: 'u3', displayName: 'Elizabeth', rank: 3, xp: 75, streak: 2, league: 'Bronze', isYou: true },
  { userId: 'u4', displayName: 'Riya', rank: 4, xp: 40, streak: 1, league: 'Bronze' },
];

describe('Leaderboard components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockButtonHandlers).forEach((k) => delete mockButtonHandlers[k]);
  });

  test('computeBarRatio clamps values cleanly between 0.44 and 0.72', () => {
    expect(computeBarRatio(0, 0)).toBe(0.44);
    expect(computeBarRatio(0, 200)).toBe(0.44);
    expect(computeBarRatio(100, 200)).toBeCloseTo(0.58);
    expect(computeBarRatio(400, 200)).toBe(0.72);
  });

  test('LeaderboardPodiumCard renders diagonal striped tracks, rank palette, and callbacks', () => {
    const onPressRow = jest.fn();
    const html = renderToStaticMarkup(
      React.createElement(LeaderboardPodiumCard, {
        entries: SAMPLE_ENTRIES,
        activeTab: 'weekly',
        isLoading: false,
        optedOut: false,
        onPressRow,
      })
    );

    expect(html).toContain('id="lb-stripes"');
    expect(html).toContain('#F06482'); // rank 1 pink
    expect(html).toContain('#FCF7EB'); // rank 2 cream
    expect(html).toContain('#F5A92D'); // rank 3 amber
    expect(html).toContain('#E3F0EC'); // rank 4+ mint
    expect(html).toContain('#1');
    expect(html).toContain('Elizabeth');
    expect(html).toContain('>You<');

    mockButtonHandlers['Rank 3, Elizabeth, 75 XP, you']?.();
    expect(onPressRow).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u3' }));
  });

  test('LeaderboardPodiumCard handles opted-out and empty friends states cleanly', () => {
    const onOpenSettings = jest.fn();
    const optedHtml = renderToStaticMarkup(
      React.createElement(LeaderboardPodiumCard, {
        entries: [],
        activeTab: 'friends',
        isLoading: false,
        optedOut: true,
        optedOutMessage: 'Opted out in Settings',
        onOpenSettings,
      })
    );
    expect(optedHtml).toContain('Friends leaderboard paused');
    mockButtonHandlers['Open Settings']?.();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    const onSwitchToWeekly = jest.fn();
    const emptyHtml = renderToStaticMarkup(
      React.createElement(LeaderboardPodiumCard, {
        entries: [],
        activeTab: 'friends',
        isLoading: false,
        optedOut: false,
        onSwitchToWeekly,
      })
    );
    expect(emptyHtml).toContain('No friends ranked yet');
    mockButtonHandlers['Switch to Weekly leaderboard']?.();
    expect(onSwitchToWeekly).toHaveBeenCalledTimes(1);
  });

  test('LeaguePromoCard renders progress ring, tilted league badges, active topic, and actions', () => {
    const onPressLearnMore = jest.fn();
    const onPressCard = jest.fn();
    const html = renderToStaticMarkup(
      React.createElement(LeaguePromoCard, {
        leagueInfo: {
          currentLeague: 'Bronze',
          weeklyXP: 18,
          nextTier: 'Silver',
          progressPercent: 12,
          threshold: { min: 0, max: 50 },
          rank: 3,
          recentHistory: [],
        },
        activeTopic: '2D Rotations & Mirrors',
        onPressLearnMore,
        onPressCard,
      })
    );

    expect(html).toContain('#F26684');
    expect(html).toContain('data-testid="promo-progress-badge"');
    expect(html).toContain('12%');
    expect(html).toContain('Bronze League');
    expect(html).toContain('→ Silver');
    expect(html).toContain('Climb to Silver');
    expect(html).toContain('2D Rotations &amp; Mirrors');
    expect(html).toContain('aria-valuenow="12"');

    mockButtonHandlers['Learn more about leagues']?.();
    expect(onPressLearnMore).toHaveBeenCalledTimes(1);

    mockButtonHandlers['Climb to Silver. Next topic: 2D Rotations & Mirrors']?.();
    expect(onPressCard).toHaveBeenCalledTimes(1);
  });

  test('LeagueTierModal switches selected tier and launches sprint', () => {
    const onSelectLeague = jest.fn();
    const onStartSprint = jest.fn();
    const onClose = jest.fn();

    const html = renderToStaticMarkup(
      React.createElement(LeagueTierModal, {
        visible: true,
        selectedLeague: 'Bronze',
        currentLeague: 'Bronze',
        onSelectLeague,
        onStartSprint,
        onClose,
      })
    );

    expect(html).toContain('League Tiers');
    expect(html).toContain('Weekly reset runs Monday 00:00 UTC.');
    expect(html).toContain('0 – 50 XP / week');
    expect(html).toContain('801+ XP / week');

    mockButtonHandlers['Gold league, 151 – 300 XP / week']?.();
    expect(onSelectLeague).toHaveBeenCalledWith('Gold');
    expect(onClose).toHaveBeenCalledTimes(1);

    mockButtonHandlers['Start sprint to earn XP']?.();
    expect(onStartSprint).toHaveBeenCalledTimes(1);
  });

  test('LeaderboardRankBar exposes row button accessibility metadata', () => {
    const html = renderToStaticMarkup(
      React.createElement(LeaderboardRankBar, {
        entry: SAMPLE_ENTRIES[0],
        maxScore: 150,
      })
    );
    expect(html).toContain('data-testid="rank-bar-1"');
    expect(html).toContain('150');
  });
});
