import React from 'react';
import renderer, { act } from 'react-test-renderer';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockSubmitSprint = jest.fn();
const mockGetSprint = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockFetchPathTree = jest.fn().mockResolvedValue(undefined);
const mockSetEmotion = jest.fn();

const mockSession = {
  sprintId: 'sprint_finish_1',
  type: 'quick',
  mode: 'test' as const,
  questionCount: 5,
  questions: [
    { id: 'q1', _id: 'q1', type: 'mcq' as const, skill: 'quantitative' as const, text: 'Q1', options: ['a', 'b', 'c', 'd'] },
    { id: 'q2', _id: 'q2', type: 'mcq' as const, skill: 'quantitative' as const, text: 'Q2', options: ['a', 'b', 'c', 'd'] },
    { id: 'q3', _id: 'q3', type: 'mcq' as const, skill: 'quantitative' as const, text: 'Q3', options: ['a', 'b', 'c', 'd'] },
    { id: 'q4', _id: 'q4', type: 'mcq' as const, skill: 'quantitative' as const, text: 'Q4', options: ['a', 'b', 'c', 'd'] },
    { id: 'q5', _id: 'q5', type: 'mcq' as const, skill: 'quantitative' as const, text: 'Q5', options: ['a', 'b', 'c', 'd'] },
  ],
};

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));
jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: any) => s },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ type: 'quick', mode: 'test' }),
  useRouter: () => ({ replace: mockReplace, back: mockBack, push: jest.fn() }),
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
jest.mock('../../../api', () => {
  const actual = jest.requireActual('../../../api');
  return {
    ...actual,
    api: {
      getSprint: (...args: any[]) => mockGetSprint(...args),
      submitSprint: (...args: any[]) => mockSubmitSprint(...args),
      requestHint: jest.fn(),
    },
  };
});
jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: {
    getState: () => ({
      totalXp: 100,
      currentStreak: 1,
      inventory: [],
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      setUserFromResponse: jest.fn(),
    }),
  },
}));
jest.mock('../../../stores/usePathStore', () => ({
  usePathStore: { getState: () => ({ fetchPathTree: mockFetchPathTree }) },
}));
jest.mock('../../../services/sprintDraft', () => ({
  saveDraft: jest.fn().mockResolvedValue(undefined),
  loadDraft: jest.fn().mockResolvedValue(null),
  clearDraft: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../services/syncQueue', () => ({
  enqueueOfflineSprint: jest.fn(),
  isNetworkOnline: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../services/imagePrefetch', () => ({
  prefetchQuestionImages: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../components/QuestionCard', () => ({ QuestionCard: 'QuestionCard' }));
jest.mock('../../../components/TimerBar', () => ({ TimerBar: 'TimerBar' }));
jest.mock('../../../components/QuizFeedback', () => ({ QuizFeedback: 'QuizFeedback' }));
jest.mock('../../../components/StreakFlame', () => ({ StreakFlame: 'StreakFlame' }));
jest.mock('../../../components/ConfettiOverlay', () => ({ ConfettiOverlay: 'ConfettiOverlay' }));
jest.mock('../../../components/SprintyMascot', () => ({ SprintyMascot: 'SprintyMascot' }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    feedback: {
      haptics: { lightTap: jest.fn(), mediumTap: jest.fn(), successHeavy: jest.fn(), failureDoubleTap: jest.fn() },
      audio: { buttonTap: jest.fn(), wrong: jest.fn(), levelUp: jest.fn() },
    },
  }),
}));
jest.mock('../../../mascot/MascotContext', () => ({
  useMascot: () => ({ setEmotion: mockSetEmotion }),
}));

import ActiveSprintScreen from '../[type]';
import { useQuizStore } from '../../../stores/useQuizStore';

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

async function mountSprintWithFourAnswers() {
  mockGetSprint.mockResolvedValue(mockSession);
  mockSubmitSprint.mockResolvedValue({
    message: 'OK',
    mode: 'test',
    accuracy: 0.8,
    totalCorrect: 4,
    totalQuestions: 5,
    xpEarned: 60,
    xpMultiplier: 1,
    xpTotal: 160,
    streak: { current: 2, freezesAvailable: 1 },
    eloBefore: {},
    eloAfter: { quantitative: 1016 },
    results: [],
  });

  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ActiveSprintScreen />);
    await flushPromises();
  });

  for (let i = 0; i < 4; i += 1) {
    act(() => {
      const card = tree.root.findByType('QuestionCard' as any);
      card.props.onAnswer(0);
    });
    act(() => {
      const feedback = tree.root.findByType('QuizFeedback' as any);
      feedback.props.onContinue();
    });
  }

  return tree;
}

describe('sprint finish snapshot integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useQuizStore.getState().resetQuiz();
  });

  test('last skip wins once when skip and timeout fire in the same frame', async () => {
    const tree = await mountSprintWithFourAnswers();

    const skipBtn = tree.root.findByProps({ accessibilityLabel: 'Skip question' });
    const timerBar = tree.root.findByType('TimerBar' as any);

    await act(async () => {
      skipBtn.props.onPress();
      timerBar.props.onTimeOut();
      await flushPromises();
    });

    expect(mockSubmitSprint).toHaveBeenCalledTimes(1);
    const sent = mockSubmitSprint.mock.calls[0][0];
    expect(sent.responses).toHaveLength(5);
    expect(sent.responses[4].questionId).toBe('q5');
    expect(sent.responses[4].answer).toBe('SKIPPED');
    act(() => tree.unmount());
  });

  test('last timeout wins once when timeout fires before skip in the same frame', async () => {
    const tree = await mountSprintWithFourAnswers();

    const skipBtn = tree.root.findByProps({ accessibilityLabel: 'Skip question' });
    const timerBar = tree.root.findByType('TimerBar' as any);

    await act(async () => {
      timerBar.props.onTimeOut();
      skipBtn.props.onPress();
      await flushPromises();
    });

    await act(async () => {
      const feedback = tree.root.findByType('QuizFeedback' as any);
      feedback.props.onContinue();
      await flushPromises();
    });

    expect(mockSubmitSprint).toHaveBeenCalledTimes(1);
    const sent = mockSubmitSprint.mock.calls[0][0];
    expect(sent.responses).toHaveLength(5);
    expect(sent.responses[4].questionId).toBe('q5');
    expect(sent.responses[4].answer).toBeNull();
    act(() => tree.unmount());
  });
});
