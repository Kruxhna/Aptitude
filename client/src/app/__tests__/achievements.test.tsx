const mockBack = jest.fn();

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useMemo: (fn: any) => fn(),
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  Modal: ({ visible, children }: any) => (visible ? { type: 'Modal', props: { children } } : null),
  Pressable: 'Pressable',
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => true }),
}));

jest.mock('../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: true }),
}));

jest.mock('../../services/FeedbackProvider', () => ({
  useFeedback: () => ({ feedback: { haptics: { lightTap: jest.fn() } } }),
}));

jest.mock('../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../components/home/HomeButton', () => ({
  HomeButton: 'HomeButton',
}));

jest.mock('../../stores/useUserStore', () => ({
  useUserStore: (selector: any) =>
    selector({
      achievements: [{ id: 'NIGHT_OWL', title: 'Night Owl', gemReward: 20, unlockedAt: '2026-12-10T00:00:00Z' }],
      currentStreak: 5,
      battleStats: { wins: 3, losses: 1, draws: 0, totalBattles: 4 },
    }),
}));

import AchievementsScreen from '../achievements';
import { buildAchievementViews } from '../../components/achievements/achievementsData';
import { AchievementUnlockModal } from '../../components/achievements/AchievementUnlockModal';

function collect(node: any, out: { texts: string[]; testIds: Record<string, any> }) {
  if (node == null || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') {
    out.texts.push(String(node));
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, out));
    return;
  }
  if (typeof node === 'object') {
    if (node.props?.testID) out.testIds[node.props.testID] = node;
    if (typeof node.type === 'function') {
      collect(node.type(node.props), out);
      return;
    }
    collect(node.props?.children, out);
  }
}

describe('AchievementsScreen', () => {
  test('renders all 6 canonical badges with earned/locked state and progress bars', () => {
    const views = buildAchievementViews({
      unlocked: [{ id: 'NIGHT_OWL' }],
      currentStreak: 5,
      battleWins: 3,
    });
    expect(views.map((v) => v.id)).toEqual([
      'NIGHT_OWL',
      'SPEED_DEMON',
      'STREAK_7',
      'STREAK_30',
      'FLAWLESS_QUANT',
      'GLADIATOR_10',
    ]);
    expect(views.find((v) => v.id === 'NIGHT_OWL')?.earned).toBe(true);
    expect(views.find((v) => v.id === 'STREAK_7')?.progressPercent).toBe(Math.round((5 / 7) * 100));
    expect(views.find((v) => v.id === 'GLADIATOR_10')?.progressPercent).toBe(30);

    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(AchievementsScreen(), out);
    const joined = out.texts.join(' ');
    expect(joined).toContain('Night Owl');
    expect(joined).toContain('7-Day Champion');
    expect(joined).toContain('5 / 7');
    expect(joined).toContain('3 / 10');
    expect(joined).toContain('Earned');
    expect(joined).toContain('Locked');
  });

  test('AchievementUnlockModal displays unlocked badge reward and dismisses cleanly', () => {
    const onClose = jest.fn();
    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(
      AchievementUnlockModal({
        visible: true,
        badges: [{ id: 'STREAK_7', title: '7-Day Champion', description: 'Keep a 7-day streak', icon: '🔥', gemReward: 50 }],
        onClose,
      }),
      out
    );
    const joined = out.texts.join(' ');
    expect(joined).toContain('7-Day Champion');
    expect(joined.replace(/\s+/g, '')).toContain('+50');
    out.testIds['achievement-unlock-close'].props.onPress();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
