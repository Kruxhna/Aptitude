const mockGetSprint = jest.fn();
const mockSubmitSprint = jest.fn();
const mockFetchPathTree = jest.fn();
const mockEnqueueOfflineSprint = jest.fn();
const mockSetUserFromResponse = jest.fn();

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
    submitSprint: (...args: any[]) => mockSubmitSprint(...args),
  },
}));
jest.mock('../../../stores/useQuizStore', () => ({ useQuizStore: () => null }));
jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: {
    getState: () => ({
      totalXp: 100,
      currentStreak: 2,
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      setUserFromResponse: mockSetUserFromResponse,
    }),
  },
}));
jest.mock('../../../stores/usePathStore', () => ({
  usePathStore: { getState: () => ({ fetchPathTree: mockFetchPathTree }) },
}));
jest.mock('../../../services/syncQueue', () => ({
  enqueueOfflineSprint: (...args: any[]) => mockEnqueueOfflineSprint(...args),
  isNetworkOnline: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../services/imagePrefetch', () => ({ prefetchQuestionImages: jest.fn().mockResolvedValue(true) }));
jest.mock('../../../components/themed-text', () => ({ ThemedText: 'Text' }));
jest.mock('../../../components/SpringPressable', () => ({ SpringPressable: 'Pressable' }));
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


jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveDraft, loadDraft } from '../../../services/sprintDraft';

test('a pending retry belongs to its author and force-close at Q3 preserves the deadline', async () => {
  const questions = ['q1','q2','q3'].map(id => ({
    id, _id: id, type: 'mcq' as const, skill: 'logical' as const, text: 'Choose', options: ['2','3'],
  }));
  const session = { sprintId: 's1', type: 'quick', mode: 'test' as const, questions, questionCount: 3,
    timerEnabled: true, expiresAt: '2099-01-01T00:00:00Z' };
  const draft = { session, currentIndex: 2, deadline: Date.now() + 14000, elapsedMs: 1400,
    status: 'active' as const, responses: [
      { questionId: 'q1', answer: 0, timeMs: 1000 }, { questionId: 'q2', answer: null, timeMs: 2000 },
    ] };
  await saveDraft('A', draft);
  expect(await loadDraft('A')).toEqual(draft);
  expect(await loadDraft('B')).toBeNull();
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('Storage full'));
  await expect(saveDraft('A', draft)).rejects.toThrow('Storage full');
});

