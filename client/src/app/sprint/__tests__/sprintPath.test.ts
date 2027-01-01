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
jest.mock('../../../services/sprintDraft', () => ({
  saveDraft: jest.fn().mockResolvedValue(undefined),
  loadDraft: jest.fn().mockResolvedValue(null),
  clearDraft: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../services/syncQueue', () => ({
  enqueueOfflineSprint: (...args: any[]) => mockEnqueueOfflineSprint(...args),
  isNetworkOnline: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../../services/imagePrefetch', () => ({ prefetchQuestionImages: jest.fn().mockResolvedValue(true) }));
jest.mock('../../../components/QuestionCard', () => ({ QuestionCard: 'QuestionCard' }));
jest.mock('../../../components/TimerBar', () => ({ TimerBar: 'TimerBar' }));
jest.mock('../../../components/QuizFeedback', () => ({ QuizFeedback: 'QuizFeedback' }));
jest.mock('../../../components/StreakFlame', () => ({ StreakFlame: 'StreakFlame' }));
jest.mock('../../../components/ConfettiOverlay', () => ({ ConfettiOverlay: 'ConfettiOverlay' }));
jest.mock('../../../components/SprintyMascot', () => ({ SprintyMascot: 'SprintyMascot' }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../services/FeedbackProvider', () => ({ useFeedback: () => ({ feedback: {} }) }));
jest.mock('../../../mascot/MascotContext', () => ({ useMascot: () => ({}) }));

import { normalizeNodeIdParam, fetchSprintSession, completeSprintSubmission } from '../[type]';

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

describe('completeSprintSubmission', () => {
  const sampleSession: any = {
    sprintId: 'sprint_user_555',
    type: 'standard',
    mode: 'test',
    questionCount: 1,
    questions: [
      {
        id: 'q1',
        _id: 'q1',
        type: 'mcq',
        skill: 'spatial',
        text: 'Rotate?',
        correctAnswer: 'A',
        explanation: 'Rotates 90deg',
      },
    ],
  };

  const sampleResponses = [{ questionId: 'q1', answer: 0, timeMs: 3000 }];

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchPathTree.mockResolvedValue(undefined);
  });

  test('online path sprint calls fetchPathTree(true) after submitSprint succeeds', async () => {
    const serverResp = {
      message: 'OK',
      mode: 'test',
      accuracy: 1,
      totalCorrect: 1,
      totalQuestions: 1,
      xpEarned: 15,
      xpMultiplier: 1,
      xpTotal: 265,
      streak: { current: 4, freezesAvailable: 1 },
      eloBefore: {},
      eloAfter: { spatial: 1016 },
      results: [],
    };
    mockSubmitSprint.mockResolvedValueOnce(serverResp);

    const out = await completeSprintSubmission({
      session: sampleSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: true,
    });

    expect(mockSubmitSprint).toHaveBeenCalledWith(
      { sprintId: 'sprint_user_555', responses: sampleResponses },
      'sprint_user_555'
    );
    expect(mockFetchPathTree).toHaveBeenCalledWith(true);
    expect(out.result).toEqual(serverResp);
    expect(out.queuedOffline).toBe(false);
  });

  test('failed path refresh is handled independently of a successful submission', async () => {
    const serverResp = {
      message: 'OK',
      mode: 'test',
      accuracy: 1,
      totalCorrect: 1,
      totalQuestions: 1,
      xpEarned: 15,
      xpMultiplier: 1,
      xpTotal: 265,
      streak: { current: 4, freezesAvailable: 1 },
      eloBefore: {},
      eloAfter: {},
      results: [],
    };
    mockSubmitSprint.mockResolvedValueOnce(serverResp);
    mockFetchPathTree.mockRejectedValueOnce(new Error('Refresh timeout'));

    const out = await completeSprintSubmission({
      session: sampleSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: true,
    });

    expect(out.result).toEqual(serverResp);
    expect(out.queuedOffline).toBe(false);
    expect(mockEnqueueOfflineSprint).not.toHaveBeenCalled();
  });

  test('offline server-issued session queues existing sprintId and nodeId without refreshing path yet', async () => {
    const out = await completeSprintSubmission({
      session: sampleSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: false,
    });

    expect(mockEnqueueOfflineSprint).toHaveBeenCalledWith(
      expect.objectContaining({
        sprintId: 'sprint_user_555',
        nodeId: 'node-2-branch-spatial',
        type: 'standard',
      })
    );
    expect(mockSubmitSprint).not.toHaveBeenCalled();
    expect(mockFetchPathTree).not.toHaveBeenCalled();
    expect(out.queuedOffline).toBe(true);
  });

  test('local fallback quiz cannot supply a server-confirmed completion or enqueue replay', async () => {
    const localSession = {
      ...sampleSession,
      sprintId: 'offline_sprint_999',
      isOfflineFallback: true,
    };

    const out = await completeSprintSubmission({
      session: localSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: true,
    });

    expect(mockSubmitSprint).not.toHaveBeenCalled();
    expect(mockEnqueueOfflineSprint).not.toHaveBeenCalled();
    expect(mockFetchPathTree).not.toHaveBeenCalled();
    expect(out.queuedOffline).toBe(false);
    expect(out.result).toBeNull();
    expect(out.status).toBe('rejected');
  });

  test('offline or rejected server sprint returns pending/rejected status without fabricating fake scores', async () => {
    mockSubmitSprint.mockRejectedValueOnce({
      response: { status: 400, data: { code: 'INCOMPLETE_SPRINT_SUBMISSION', error: 'Incomplete' } },
    });

    const rejected = await completeSprintSubmission({
      session: sampleSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: true,
    });
    expect(rejected.result).toBeNull();
    expect(rejected.status).toBe('rejected');
    expect(mockEnqueueOfflineSprint).not.toHaveBeenCalled();

    // First send uses sprintId as Idempotency-Key
    mockSubmitSprint.mockResolvedValueOnce({
      sprintId: 'sprint_user_555',
      accuracy: 1,
      xpTotal: 100,
      streak: { current: 2, freezesAvailable: 1 },
      eloAfter: {},
      results: [],
    });
    await completeSprintSubmission({
      session: sampleSession,
      responses: sampleResponses,
      sprintType: 'standard',
      activeNodeId: 'node-2-branch-spatial',
      online: true,
    });
    expect(mockSubmitSprint).toHaveBeenLastCalledWith(
      { sprintId: 'sprint_user_555', responses: sampleResponses },
      'sprint_user_555'
    );
  });
});

