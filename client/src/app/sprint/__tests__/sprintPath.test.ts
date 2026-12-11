const mockGetSprint = jest.fn();

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  StyleSheet: { create: (s: any) => s },
  TouchableOpacity: 'TouchableOpacity',
  Platform: { OS: 'ios' },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ type: 'standard', nodeId: 'node-2-branch-spatial' }),
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useSharedValue: (v: any) => ({ value: v }),
  useAnimatedStyle: () => ({}),
  withTiming: (v: any) => v,
  withRepeat: (v: any) => v,
  withSequence: (v: any) => v,
  Easing: { out: () => () => {}, quad: () => {}, inOut: () => () => {}, sin: () => {} },
}));
jest.mock('../../../api', () => ({
  api: {
    getSprint: (...args: any[]) => mockGetSprint(...args),
    submitSprint: jest.fn(),
  },
}));
jest.mock('../../../stores/useQuizStore', () => ({ useQuizStore: () => null }));
jest.mock('../../../stores/useUserStore', () => ({ useUserStore: { getState: () => ({}) } }));
jest.mock('../../../stores/usePathStore', () => ({ usePathStore: { getState: () => ({ fetchPathTree: jest.fn() }) } }));
jest.mock('../../../services/syncQueue', () => ({
  enqueueOfflineSprint: jest.fn(),
  isNetworkOnline: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../components/QuestionCard', () => ({ QuestionCard: 'QuestionCard' }));
jest.mock('../../../components/TimerBar', () => ({ TimerBar: 'TimerBar' }));
jest.mock('../../../components/QuizFeedback', () => ({ QuizFeedback: 'QuizFeedback' }));
jest.mock('../../../components/StreakFlame', () => ({ StreakFlame: 'StreakFlame' }));
jest.mock('../../../components/ConfettiOverlay', () => ({ ConfettiOverlay: 'ConfettiOverlay' }));
jest.mock('../../../components/SprintyMascot', () => ({ SprintyMascot: 'SprintyMascot' }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../services/FeedbackProvider', () => ({ useFeedback: () => ({ feedback: {} }) }));
jest.mock('../../../mascot/MascotContext', () => ({ useMascot: () => ({}) }));

import { normalizeNodeIdParam, fetchSprintSession } from '../[type]';

describe('sprint/[type] nodeId forwarding', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSprint.mockResolvedValue({ sprintId: 'sprint_1', type: 'standard', mode: 'test', questionCount: 5, questions: [] });
  });

  test('normalizeNodeIdParam handles string, array, empty, and undefined', () => {
    expect(normalizeNodeIdParam('node-3')).toBe('node-3');
    expect(normalizeNodeIdParam(['node-4', 'node-5'])).toBe('node-4');
    expect(normalizeNodeIdParam('')).toBeUndefined();
    expect(normalizeNodeIdParam(undefined)).toBeUndefined();
  });

  test('calls two-argument api.getSprint for ordinary sprints', async () => {
    await fetchSprintSession('quick', undefined, undefined);
    expect(mockGetSprint).toHaveBeenCalledWith('quick', 'test');
    expect(mockGetSprint.mock.calls[0]).toHaveLength(2);
  });

  test('passes nodeId as third argument for path sprints', async () => {
    await fetchSprintSession('standard', 'test', 'node-2-branch-spatial');
    expect(mockGetSprint).toHaveBeenCalledWith('standard', 'test', 'node-2-branch-spatial');
  });
});
