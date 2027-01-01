const mockSubmitAnswer = jest.fn();
const mockRejoin = jest.fn();
const mockResetBattle = jest.fn();
const mockReplace = jest.fn();
let mockBattleState: any = {};

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    useEffect: () => {},
    useCallback: (fn: any) => fn,
  };
});
jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Modal: ({ visible, children }: any) => (visible ? { type: 'Modal', props: { children } } : null),
  AppState: { addEventListener: () => ({ remove: jest.fn() }) },
  StyleSheet: { create: (s: any) => s, absoluteFill: {} },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'battle_123' }),
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
}));
jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: true }),
}));
jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));
jest.mock('../../../components/home/HomeButton', () => ({ HomeButton: 'HomeButton' }));
jest.mock('../../../components/QuestionCard', () => ({ QuestionCard: 'QuestionCard' }));
jest.mock('../../../components/TimerBar', () => ({ TimerBar: 'TimerBar' }));
jest.mock('../../../services/battleSocket', () => ({
  submitBattleAnswerEvent: (...args: any[]) => mockSubmitAnswer(...args),
  rejoinBattle: (...args: any[]) => mockRejoin(...args),
  disconnectBattleSocket: jest.fn(),
}));
jest.mock('../../../stores/useBattleStore', () => ({
  useBattleStore: (selector: any) => selector(mockBattleState),
}));

import BattleArenaScreen from '../[id]';

function collect(node: any, out: { texts: string[]; testIds: Record<string, any>; cards: any[] }) {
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
    if (node.type === 'QuestionCard') out.cards.push(node);
    if (typeof node.type === 'function') {
      collect(node.type(node.props), out);
      return;
    }
    collect(node.props?.children, out);
  }
}

describe('BattleArenaScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBattleState = {
      status: 'OPPONENT_DISCONNECTED',
      battleId: 'battle_123',
      opponent: { displayName: 'Bob', elo: 1020 },
      questions: [
        {
          _id: 'sq1',
          id: 'sq1',
          type: 'spatial',
          skill: 'spatial',
          text: 'Match rotation',
          imagePath: '/assets/spatial/q1.png',
          imageOptions: ['/assets/spatial/a.png', '/assets/spatial/b.png'],
          parTimeSeconds: 30,
        },
      ],
      currentQuestionIndex: 0,
      selectedAnswer: null,
      myScore: 220,
      opponentScore: 140,
      myProgress: 1,
      opponentProgress: 1,
      isWinner: null,
      isDraw: false,
      eloDelta: 0,
      newElo: null,
      gemsEarned: 0,
      forfeitCountdown: 12,
      lastError: null,
      submitBattleAnswer: jest.fn(),
      resetBattle: mockResetBattle,
    };
  });

  test('renders split scores, spatial question payload without correctAnswer, and disconnect banner', () => {
    const out: { texts: string[]; testIds: Record<string, any>; cards: any[] } = { texts: [], testIds: {}, cards: [] };
    collect(BattleArenaScreen(), out);
    const joined = out.texts.join(' ');
    expect(joined).toContain('220');
    expect(joined).toContain('140');
    expect(out.testIds['battle-disconnect-banner']).toBeDefined();
    expect(joined.replace(/\s+/g, '')).toContain('12s');
    expect(out.cards).toHaveLength(1);
    expect(out.cards[0].props.question.imagePath).toBe('/assets/spatial/q1.png');
    expect(out.cards[0].props.question.correctAnswer).toBeUndefined();
    expect(out.cards[0].props.question.correctImageIndex).toBeUndefined();

    // QuestionCard emits canonical zero-based spatial index directly
    out.cards[0].props.onAnswer(1);
    expect(mockSubmitAnswer).toHaveBeenCalledWith('battle_123', 0, 1);
  });

  test('renders game-over summary with winner, ELO delta, new ELO, and gems earned', () => {
    mockBattleState = {
      ...mockBattleState,
      status: 'GAME_OVER',
      isWinner: true,
      isDraw: false,
      eloDelta: 16,
      newElo: 1036,
      gemsEarned: 25,
      forfeitCountdown: null,
    };

    const out: { texts: string[]; testIds: Record<string, any>; cards: any[] } = { texts: [], testIds: {}, cards: [] };
    collect(BattleArenaScreen(), out);
    const joined = out.texts.join(' ');
    expect(joined).toContain('Victory');
    expect(joined).toContain('+16');
    expect(joined).toContain('1036');
    expect(joined.replace(/\s+/g, '')).toContain('+25');

    out.testIds['battle-done-btn'].props.onPress();
    expect(mockResetBattle).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });
});
