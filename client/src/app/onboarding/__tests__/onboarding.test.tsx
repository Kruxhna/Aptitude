const mockReplace = jest.fn();
const mockStartPlacement = jest.fn();
const mockGetPlacementQuestions = jest.fn();
const mockSubmitPlacement = jest.fn();
const mockSaveGoal = jest.fn();
const mockCompleteOnboarding = jest.fn();
const mockSetUserFromResponse = jest.fn();
const mockAsyncGetItem = jest.fn();
const mockAsyncSetItem = jest.fn();
const mockState: any[] = [];
let mockStateIdx = 0;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useState: (initial: any) => {
      const idx = mockStateIdx++;
      if (!(idx in mockState)) mockState[idx] = initial;
      const setState = (val: any) => {
        mockState[idx] = typeof val === 'function' ? val(mockState[idx]) : val;
      };
      return [mockState[idx], setState];
    },
    useEffect: (fn: any) => { fn(); },
    useCallback: (fn: any) => fn,
    useRef: (initial: any) => ({ current: initial }),
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  Modal: 'Modal',
  TextInput: 'TextInput',
  ActivityIndicator: 'ActivityIndicator',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  Platform: { OS: 'web' },
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('../../../services/imagePrefetch', () => ({ prefetchQuestionImages: jest.fn().mockResolvedValue(true) }));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: { out: () => () => 0, inOut: () => () => 0, cubic: () => 0, sin: () => 0 },
  useSharedValue: (v: any) => ({ value: v }),
  useAnimatedStyle: (fn: any) => fn(),
  withTiming: (v: any) => v,
  withSequence: (...args: any[]) => args[args.length - 1],
  withRepeat: (v: any) => v,
  cancelAnimation: jest.fn(),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Svg: 'Svg',
  Path: 'Path',
  Circle: 'Circle',
  Rect: 'Rect',
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (...args: any[]) => mockAsyncGetItem(...args),
    setItem: (...args: any[]) => mockAsyncSetItem(...args),
  },
}));

jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({
    colors: {},
    isDark: false,
    isReducedMotionActive: true,
    fontFamily: undefined,
  }),
}));

jest.mock('../../../services/FeedbackProvider', () => ({
  useFeedback: () => ({
    feedback: {
      haptics: { lightTap: jest.fn(), successNotification: jest.fn() },
      audio: { buttonTap: jest.fn(), levelUp: jest.fn() },
    },
  }),
}));

jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../../components/SpriteAnimator', () => ({
  SpriteAnimator: 'SpriteAnimator',
}));

jest.mock('../../../components/SprintyMascot', () => ({
  SprintyMascot: 'SprintyMascot',
}));

jest.mock('../../../components/onboarding/OnboardingShell', () => ({
  OnboardingShell: 'OnboardingShell',
  OnboardingButton: 'OnboardingButton',
}));

jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: { getState: () => ({ setUserFromResponse: mockSetUserFromResponse }) },
}));

jest.mock('../../../api', () => ({
  resolveAssetUrl: (p: any) => (p ? `http://localhost:3000${p}` : undefined),
  api: {
    startPlacement: (...args: any[]) => mockStartPlacement(...args),
    getPlacementQuestions: (...args: any[]) => mockGetPlacementQuestions(...args),
    submitPlacement: (...args: any[]) => mockSubmitPlacement(...args),
    saveGoal: (...args: any[]) => mockSaveGoal(...args),
    completeOnboarding: (...args: any[]) => mockCompleteOnboarding(...args),
  },
}));

import { DiagnosticResultsView } from '../../../components/onboarding/DiagnosticResultsView';
import GoalsScreen from '../goals';
import TutorialScreen from '../tutorial';
import PlacementScreen from '../placement';

function collect(
  node: any,
  out: {
    texts: string[];
    testIds: Record<string, any>;
    rawNodes: any[];
  }
) {
  if (node == null || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') {
    out.texts.push(String(node));
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, out));
    return;
  }
  out.rawNodes.push(node);
  if (node.props?.testID) {
    out.testIds[node.props.testID] = node;
  }
  if (node.type === 'Text') {
    const inner: { texts: string[]; testIds: Record<string, any>; rawNodes: any[] } = {
      texts: [],
      testIds: out.testIds,
      rawNodes: out.rawNodes,
    };
    collect(node.props?.children, inner);
    out.texts.push(inner.texts.join(''));
    return;
  }
  if (node.props?.children) {
    collect(node.props.children, out);
  }
}

function renderEl(fn: () => any) {
  mockStateIdx = 0;
  const out: { texts: string[]; testIds: Record<string, any>; rawNodes: any[] } = {
    texts: [],
    testIds: {},
    rawNodes: [],
  };
  collect(fn(), out);
  return out;
}

describe('Onboarding 5-Step UI Components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.length = 0;
  });

  test('Step 02 PlacementScreen renders Question 1 of 5, VERBAL badge, and options A–D', async () => {
    const sampleQuestions = Array.from({ length: 5 }, (_, i) => ({
      id: `q${i + 1}`,
      skill: i === 0 ? 'verbal' : 'quantitative',
      prompt: `Sample prompt ${i + 1}`,
      options: ['Transient', 'Permanent', 'Fleeting', 'Momentary'],
      difficulty: 3,
    }));
    mockStartPlacement.mockResolvedValueOnce({ sessionId: 'sess_1' });
    mockGetPlacementQuestions.mockResolvedValueOnce({ questions: sampleQuestions, totalCount: 5 });

    // Seed loaded state directly (useEffect is mocked sync without React commit cycle)
    renderEl(() => PlacementScreen());
    await Promise.resolve();
    await Promise.resolve();
    const loaded = renderEl(() => PlacementScreen());

    const joined = loaded.texts.join(' ');
    expect(joined).toContain('Question 1 of 5');
    expect(joined).toContain('VERBAL');
    expect(joined).toContain('Transient');
    expect(joined).toContain('A');
    expect(joined).toContain('D');
    expect(loaded.testIds['placement-option-0']).toBeDefined();
    expect(loaded.testIds['placement-option-3']).toBeDefined();
  });

  test('Step 03 DiagnosticResultsView renders 4 skill cards with real statuses (no 50 XP/day typo)', () => {
    const out = renderEl(() =>
      DiagnosticResultsView({
        results: {
          totalCorrect: 1,
          totalQuestions: 5,
          initialElo: { verbal: 1170, quantitative: 1141, logical: 1170, spatial: 1214 },
          skillBreakdown: {
            verbal: { correct: false },
            quantitative: { correct: false },
            logical: { correct: false },
            spatial: { correct: true },
          },
        },
        onContinue: mockReplace,
      })
    );

    const joined = out.texts.join(' ');
    expect(joined).toContain('Diagnostic Complete!');
    expect(joined).toContain('1/5 correct');
    expect(joined).toContain('Verbal');
    expect(joined).toContain('Quantitative');
    expect(joined).toContain('Logical');
    expect(joined).toContain('Spatial');
    expect(joined).toContain('1170');
    expect(joined).toContain('1141');
    expect(joined).toContain('1214');
    expect(joined).toContain('Correct ✓');
    expect(joined).toContain('✕ Incorrect');
    expect(joined).not.toContain('50 XP/day');
  });

  test('Step 04 GoalsScreen switches selection and submits matching dailyGoal payload', async () => {
    mockSaveGoal.mockResolvedValueOnce({ ok: true });
    mockAsyncGetItem.mockResolvedValueOnce('true');

    let view = renderEl(() => GoalsScreen());
    const joined = view.texts.join(' ');
    expect(joined).toContain('Quick');
    expect(joined).toContain('10 min');
    expect(joined).toContain('25 XP/day');
    expect(joined).toContain('Standard');
    expect(joined).toContain('20 min');
    expect(joined).toContain('50 XP/day');
    expect(joined).toContain('Deep');
    expect(joined).toContain('30 min');
    expect(joined).toContain('75 XP/day');

    view.testIds['goal-card-30'].props.onPress();
    view = renderEl(() => GoalsScreen());
    expect(view.testIds['goal-card-30'].props.accessibilityState.selected).toBe(true);
    expect(view.testIds['goal-card-20'].props.accessibilityState.selected).toBe(false);

    await view.testIds['goals-continue'].props.onPress();
    expect(mockSaveGoal).toHaveBeenCalledWith(30);
    expect(mockReplace).toHaveBeenCalledWith('/onboarding/tutorial');
  });

  test('Step 05 TutorialScreen renders SPRINTY badge, 3 dots, and completes onboarding', async () => {
    mockCompleteOnboarding.mockResolvedValueOnce({ ok: true, onboardingCompleted: true });

    let view = renderEl(() => TutorialScreen());
    const joined = view.texts.join(' ');
    expect(joined).toContain('SPRINTY!');
    expect(joined).toContain("Hi! I'm SPRINTY!");
    expect(view.testIds['tutorial-dot-0']).toBeDefined();
    expect(view.testIds['tutorial-dot-1']).toBeDefined();
    expect(view.testIds['tutorial-dot-2']).toBeDefined();

    view.testIds['tutorial-dot-1'].props.onPress();
    view = renderEl(() => TutorialScreen());
    expect(view.texts.join(' ')).toContain('Personalized ELO Sprints');

    await view.testIds['tutorial-start-sprint'].props.onPress();
    expect(mockCompleteOnboarding).toHaveBeenCalledTimes(1);
    expect(mockSetUserFromResponse).toHaveBeenCalledWith({ onboardingCompleted: true });
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });
});
