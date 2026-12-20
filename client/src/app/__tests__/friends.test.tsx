const mockAddFriend = jest.fn();
const mockAcceptFriendRequest = jest.fn();
const mockRemoveFriend = jest.fn();
const mockGetFriendsList = jest.fn();
const mockGetFriendRequests = jest.fn();
const mockBack = jest.fn();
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
    useCallback: (fn: any) => fn,
  };
});

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: {} } }));
jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  ScrollView: 'ScrollView',
  RefreshControl: 'RefreshControl',
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: (s: any) => s },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => true, push: jest.fn() }),
}));
jest.mock('../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: true }),
}));
jest.mock('../../services/FeedbackProvider', () => ({
  useFeedback: () => ({ feedback: { haptics: { lightTap: jest.fn(), successHeavy: jest.fn() } } }),
}));
jest.mock('../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));
jest.mock('../../components/home/HomeButton', () => ({ HomeButton: 'HomeButton' }));
jest.mock('../../api', () => {
  const actual = jest.requireActual('../../api');
  return {
    ...actual,
    api: {
      getFriendsList: (...args: any[]) => mockGetFriendsList(...args),
      getFriendRequests: (...args: any[]) => mockGetFriendRequests(...args),
      addFriend: (...args: any[]) => mockAddFriend(...args),
      acceptFriendRequest: (...args: any[]) => mockAcceptFriendRequest(...args),
      removeFriend: (...args: any[]) => mockRemoveFriend(...args),
    },
  };
});

import FriendsScreen from '../friends';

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

describe('FriendsScreen', () => {
  beforeEach(() => {
    mockState.length = 0;
    mockStateIdx = 0;
    jest.clearAllMocks();
    mockGetFriendsList.mockResolvedValue({ friends: [] });
    mockGetFriendRequests.mockResolvedValue({ requests: [] });
    mockAddFriend.mockResolvedValue({ message: 'Friend request sent' });
    mockAcceptFriendRequest.mockResolvedValue({ message: 'Friend request accepted', status: 'accepted' });
    mockRemoveFriend.mockResolvedValue({ message: 'Friend removed' });
  });

  test('renders pending requests, accepted friends, and wires add/accept/decline/remove', async () => {
    // State order: friends(0), requests(1), identifier(2), loading(3), refreshing(4), busyId(5), error(6), notice(7)
    mockState[0] = [{ userId: 'u_bob', displayName: 'Bob', xpTotal: 250, weeklyXP: 80, streak: 4, currentLeague: 'Silver' }];
    mockState[1] = [{ id: 'req_1', userId: 'u_carol', displayName: 'Carol', currentLeague: 'Bronze' }];
    mockState[2] = 'alice@example.com';
    mockState[3] = false;

    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(FriendsScreen(), out);
    const joined = out.texts.join(' ');
    expect(joined).toContain('Bob');
    expect(joined).toContain('Carol');

    await out.testIds['friend-add-btn'].props.onPress();
    expect(mockAddFriend).toHaveBeenCalledWith('alice@example.com');

    await out.testIds['friend-accept-req_1'].props.onPress();
    expect(mockAcceptFriendRequest).toHaveBeenCalledWith('req_1');

    await out.testIds['friend-decline-u_carol'].props.onPress();
    expect(mockRemoveFriend).toHaveBeenCalledWith('u_carol');

    await out.testIds['friend-remove-u_bob'].props.onPress();
    expect(mockRemoveFriend).toHaveBeenCalledWith('u_bob');
  });
});
