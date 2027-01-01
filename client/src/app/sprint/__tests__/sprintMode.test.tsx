const mockRequestHint = jest.fn();
const mockState: any[] = [];
let mockStateIdx = 0;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: any) => {
      const idx = mockStateIdx++;
      if (!(idx in mockState)) mockState[idx] = typeof initial === 'function' ? initial() : initial;
      const setState = (val: any) => {
        mockState[idx] = typeof val === 'function' ? val(mockState[idx]) : val;
      };
      return [mockState[idx], setState];
    },
    useEffect: () => {},
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Modal: ({ visible, children }: any) => (visible ? { type: 'Modal', props: { children } } : null),
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ type: 'standard', mode: 'test' }),
  useRouter: () => ({ replace: jest.fn(), back: jest.fn(), push: jest.fn() }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useSharedValue: (v: any) => ({ value: v }),
  useAnimatedStyle: () => ({}),
  cancelAnimation: jest.fn(),
  withTiming: (v: any) => v,
  withRepeat: (v: any) => v,
  withSequence: (v: any) => v,
  Easing: { out: () => () => {}, quad: () => {}, inOut: () => () => {}, sin: () => {} },
}));
jest.mock('../../../services/haptics', () => ({
  __esModule: true,
  default: { modalOpen: jest.fn(), buttonPress: jest.fn(), lightTap: jest.fn() },
}));
jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: {
    getState: () => ({
      totalXp: 100,
      currentStreak: 2,
      inventory: [],
      elo: { verbal: 1000, quantitative: 1000, logical: 1000, spatial: 1000 },
      setUserFromResponse: jest.fn(),
    }),
  },
}));
jest.mock('../../../stores/usePathStore', () => ({
  usePathStore: { getState: () => ({ fetchPathTree: jest.fn() }) },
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
jest.mock('../../../services/imagePrefetch', () => ({ prefetchQuestionImages: jest.fn().mockResolvedValue(true) }));
jest.mock('../../../components/home/HomeButton', () => ({ HomeButton: 'HomeButton' }));
jest.mock('../../../components/QuestionCard', () => ({ QuestionCard: 'QuestionCard' }));
jest.mock('../../../components/TimerBar', () => ({ TimerBar: 'TimerBar' }));
jest.mock('../../../components/QuizFeedback', () => ({ QuizFeedback: 'QuizFeedback' }));
jest.mock('../../../components/StreakFlame', () => ({ StreakFlame: 'StreakFlame' }));
jest.mock('../../../components/ConfettiOverlay', () => ({ ConfettiOverlay: 'ConfettiOverlay' }));
jest.mock('../../../components/SprintyMascot', () => ({ SprintyMascot: 'SprintyMascot' }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../services/FeedbackProvider', () => ({ useFeedback: () => ({ feedback: {} }) }));
jest.mock('../../../mascot/MascotContext', () => ({ useMascot: () => ({}) }));
jest.mock('../../../api', () => {
  const actual = jest.requireActual('../../../api');
  return {
    ...actual,
    api: {
      requestHint: (...args: any[]) => mockRequestHint(...args),
      getSprint: jest.fn(),
      submitSprint: jest.fn(),
    },
  };
});

import { NodePreviewTooltip } from '../../../components/NodePreviewTooltip';
import { useQuizStore } from '../../../stores/useQuizStore';
import { ApiError } from '../../../api';
import { requestSprintHint } from '../[type]';

function collect(node: any, out: { testIds: Record<string, any> }) {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return;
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

describe('Learn vs Ranked Sprint Scaffolding', () => {
  beforeEach(() => {
    mockState.length = 0;
    mockStateIdx = 0;
    jest.clearAllMocks();
    useQuizStore.getState().resetQuiz();
  });

  test('NodePreviewTooltip selects Learn vs Ranked mode and passes it to onStartSprint', () => {
    const onStartSprint = jest.fn();
    const onDismiss = jest.fn();
    const node: any = {
      id: 'node-1',
      skill: 'VERBAL',
      topic: 'Vocabulary',
      questionCount: 5,
      estimatedMinutes: 4,
      state: 'CURRENT',
      isBranch: false,
      position: { x: 0.5, y: 1 },
    };

    const out1: { testIds: Record<string, any> } = { testIds: {} };
    collect(NodePreviewTooltip({ node, anchorLayout: null, visible: true, onDismiss, onStartSprint }), out1);
    expect(out1.testIds['tooltip-mode-test']).toBeDefined();
    expect(out1.testIds['tooltip-mode-learn']).toBeDefined();

    // Switch to Learn mode and launch
    out1.testIds['tooltip-mode-learn'].props.onPress();
    mockStateIdx = 0;
    const out2: { testIds: Record<string, any> } = { testIds: {} };
    collect(NodePreviewTooltip({ node, anchorLayout: null, visible: true, onDismiss, onStartSprint }), out2);
    out2.testIds['tooltip-start-sprint'].props.onPress();

    expect(onStartSprint).toHaveBeenCalledWith(node, 'learn');
  });

  test('requestSprintHint calls server endpoint with idempotency key and returns safe hint/eliminations', async () => {
    mockRequestHint.mockResolvedValue({
      sprintId: 'sprint_1',
      questionId: 'q1',
      mode: 'test',
      level: 3,
      hint: 'Eliminate synonyms.',
      charged: true,
      hintsRemaining: 4,
      eliminatedOptionIndexes: [0, 2],
      eliminatedOptions: ['Transient', 'Fleeting'],
    });

    const result = await requestSprintHint({
      sprintId: 'sprint_1',
      questionId: 'q1',
      question: { id: 'q1', _id: 'q1', type: 'mcq', skill: 'verbal', text: 'Antonym?', options: ['Transient', 'Permanent', 'Fleeting', 'Brief'] },
      level: 3,
      isOffline: false,
    });

    expect(mockRequestHint).toHaveBeenCalledWith(
      { sprintId: 'sprint_1', questionId: 'q1', level: 3 },
      expect.stringMatching(/^hint_sprint_1_q1_3_/)
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.eliminated).toEqual([0, 2]);
      expect(result.hint).toBe('Eliminate synonyms.');
      expect(result.hintsRemaining).toBe(4);
    }
  });

  test('requestSprintHint returns NO_HINT_PACKS error state when zero Ranked packs remain', async () => {
    mockRequestHint.mockRejectedValue(new ApiError('No hint packs remaining.', 400, 'NO_HINT_PACKS'));

    const result = await requestSprintHint({
      sprintId: 'sprint_1',
      questionId: 'q1',
      question: { id: 'q1', _id: 'q1', type: 'mcq', skill: 'verbal', text: 'Q?', options: ['A', 'B', 'C'] },
      level: 1,
      isOffline: false,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('NO_HINT_PACKS');
      expect(result.message).toContain('No hint packs');
    }
  });

  test('unverified stays neutral: Ranked and pending Learn never assume correctness, XP, streak, or confetti', () => {
    useQuizStore.getState().initSession(
      {
        sprintId: 's_ranked',
        type: 'quick',
        mode: 'test',
        questionCount: 1,
        questions: [{ id: 'q1', _id: 'q1', type: 'mcq', skill: 'quantitative', text: 'Pick 110', options: ['2', '105', '110', '115'] }],
      },
      'quick',
      'test'
    );
    const submitRes = useQuizStore.getState().submitOptionAnswer(2, 2500);
    expect(submitRes.isCorrect).toBe(false);
    expect(useQuizStore.getState().isLastAnswerCorrect).toBeNull();
    expect(useQuizStore.getState().sessionStreak).toBe(0);
    expect(useQuizStore.getState().showConfetti).toBe(false);
  });

  test('deadlines stay absolute and foreground time excludes feedback and background time', () => {
    const { computeDeadlineRemainingMs } = require('../[type]');
    expect(typeof computeDeadlineRemainingMs).toBe('function');
    // 30s deadline started at t=1000, backgrounded from t=1000 to t=21000 -> 10s left
    expect(computeDeadlineRemainingMs(31000, 21000)).toBe(10000);
  });
});
