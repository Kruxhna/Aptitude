const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockJoinQueue = jest.fn().mockResolvedValue(undefined);
const mockLeaveQueue = jest.fn();
const mockDisconnect = jest.fn();
const mockResetBattle = jest.fn();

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
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: (s: any) => s },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack, canGoBack: () => true }),
}));
jest.mock('../../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: true }),
}));
jest.mock('../../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));
jest.mock('../../../components/home/HomeButton', () => ({ HomeButton: 'HomeButton' }));
jest.mock('../../../services/battleSocket', () => ({
  joinBattleQueue: (...args: any[]) => mockJoinQueue(...args),
  leaveBattleQueue: (...args: any[]) => mockLeaveQueue(...args),
  disconnectBattleSocket: (...args: any[]) => mockDisconnect(...args),
}));
jest.mock('../../../stores/useUserStore', () => ({
  useUserStore: (selector: any) => selector({ socialOptOut: { battles: false }, userId: 'u1' }),
}));
jest.mock('../../../stores/useBattleStore', () => ({
  useBattleStore: (selector: any) => selector(mockBattleState),
}));

import BattleMatchmakingScreen from '../index';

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

describe('BattleMatchmakingScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBattleState = {
      status: 'SEARCHING',
      battleId: null,
      queuedElo: 1080,
      searchRadius: 250,
      lastError: null,
      resetBattle: mockResetBattle,
    };
  });

  test('renders searching status with expanding ELO radius and cancel button', () => {
    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(BattleMatchmakingScreen(), out);
    const joined = out.texts.join(' ');
    expect(joined.replace(/\s+/g, '')).toContain('±250');
    expect(joined).toContain('1080');

    out.testIds['battle-cancel-queue'].props.onPress();
    expect(mockLeaveQueue).toHaveBeenCalledTimes(1);
    expect(mockResetBattle).toHaveBeenCalledTimes(1);
  });

  test('renders retry action on error state', () => {
    mockBattleState = {
      status: 'IDLE',
      battleId: null,
      queuedElo: null,
      searchRadius: 100,
      lastError: 'Socket connection failed',
      resetBattle: mockResetBattle,
    };

    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(BattleMatchmakingScreen(), out);
    expect(out.texts.join(' ')).toContain('Socket connection failed');

    out.testIds['battle-join-queue'].props.onPress();
    expect(mockJoinQueue).toHaveBeenCalledTimes(1);
  });
});
