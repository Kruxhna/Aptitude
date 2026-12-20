const mockPush = jest.fn();

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));
const mockBack = jest.fn();
const mockGetShopCatalog = jest.fn();
const mockBuyShopItem = jest.fn();
const mockActivateBoost = jest.fn();
const mockSetUserFromResponse = jest.fn();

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
    useEffect: (fn: any) => {
      // Skipped during synchronous tree render tests
      void fn;
    },
    useCallback: (fn: any) => fn,
  };
});

jest.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  ActivityIndicator: 'ActivityIndicator',
  RefreshControl: 'RefreshControl',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: any) => s },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }),
}));

jest.mock('../../services/AccessibilityProvider', () => ({
  useAccessibility: () => ({ fontFamily: undefined, isReducedMotionActive: true }),
}));

jest.mock('../../services/FeedbackProvider', () => ({
  useFeedback: () => ({ feedback: { haptics: { lightTap: jest.fn(), mediumTap: jest.fn(), successHeavy: jest.fn() }, audio: { buttonTap: jest.fn() } } }),
}));

jest.mock('../../components/home/useHomeTypography', () => ({
  useHomeTypography: () => ({ body: {}, label: {}, heading: {} }),
}));

jest.mock('../../components/home/HomeButton', () => ({
  HomeButton: 'HomeButton',
}));

jest.mock('../../api', () => {
  const actual = jest.requireActual('../../api');
  return {
    ...actual,
    api: {
      getShopCatalog: (...args: any[]) => mockGetShopCatalog(...args),
      buyShopItem: (...args: any[]) => mockBuyShopItem(...args),
      activateBoost: (...args: any[]) => mockActivateBoost(...args),
    },
  };
});

jest.mock('../../stores/useUserStore', () => {
  const store: any = (selector: any) =>
    selector({
      gems: 120,
      freezesAvailable: 2,
      inventory: [{ itemId: 'hint_pack_5', quantity: 3 }, { itemId: 'double_xp_15m', quantity: 1 }],
      activeBoosts: [{ boostType: 'DOUBLE_XP', expiresAt: new Date(Date.now() + 9 * 60 * 1000).toISOString(), multiplier: 2 }],
      unlockedCostumes: ['DEFAULT', 'WIZARD_HAT'],
      setUserFromResponse: mockSetUserFromResponse,
    });
  store.getState = () => ({ setUserFromResponse: mockSetUserFromResponse });
  return { useUserStore: store };
});

import ShopScreen from '../shop';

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

describe('ShopScreen', () => {
  beforeEach(() => {
    mockState.length = 0;
    mockStateIdx = 0;
    jest.clearAllMocks();
  });

  test('renders gem balance, active Double XP countdown, inventory counts, and Wardrobe link', () => {
    mockState[0] = {
      gems: 120,
      freezesAvailable: 2,
      unlockedCostumes: ['DEFAULT', 'WIZARD_HAT'],
      inventory: [
        { itemId: 'hint_pack_5', quantity: 3 },
        { itemId: 'double_xp_15m', quantity: 1 },
      ],
      activeBoosts: [
        { boostType: 'DOUBLE_XP', expiresAt: new Date(Date.now() + 9 * 60 * 1000).toISOString(), multiplier: 2 },
      ],
      items: [
        { id: 'streak_freeze', name: 'Streak Freeze', description: 'Protect streak', priceGems: 50, category: 'STREAK', icon: '🧊' },
        { id: 'double_xp_15m', name: 'Double XP (15 Min)', description: '2x XP', priceGems: 40, category: 'BOOST', icon: '⚡' },
        { id: 'hint_pack_5', name: '50/50 Hint Pack (5x)', description: '5 hints', priceGems: 30, category: 'CONSUMABLE', icon: '💡' },
        { id: 'WIZARD_HAT', name: 'Wizard SPRINTY', description: 'Starry hat', priceGems: 150, category: 'COSMETIC', icon: '🧙' },
      ],
    };
    mockState[1] = false; // loading

    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(ShopScreen(), out);
    const joined = out.texts.join(' ');

    expect(joined).toContain('120');
    expect(joined).toContain('Double XP');
    expect(out.testIds['shop-active-boost-banner']).toBeDefined();
    expect(out.testIds['shop-inventory-freezes']).toBeDefined();
    expect(out.testIds['shop-inventory-hints']).toBeDefined();
    expect(out.testIds['shop-wardrobe-link']).toBeDefined();

    out.testIds['shop-wardrobe-link'].props.onPress();
    expect(mockPush).toHaveBeenCalledWith('/wardrobe');
  });

  test('triggers purchase and activation with idempotency keys', async () => {
    mockBuyShopItem.mockResolvedValue({
      success: true,
      gems: 70,
      inventory: [{ itemId: 'double_xp_15m', quantity: 1 }],
      activeBoosts: [],
      freezesAvailable: 3,
      unlockedCostumes: ['DEFAULT'],
    });
    mockActivateBoost.mockResolvedValue({
      success: true,
      gems: 70,
      inventory: [{ itemId: 'double_xp_15m', quantity: 0 }],
      activeBoosts: [{ boostType: 'DOUBLE_XP', expiresAt: new Date(Date.now() + 900000).toISOString(), multiplier: 2 }],
    });

    mockState[0] = {
      gems: 120,
      freezesAvailable: 2,
      unlockedCostumes: ['DEFAULT'],
      inventory: [{ itemId: 'double_xp_15m', quantity: 1 }],
      activeBoosts: [],
      items: [
        { id: 'streak_freeze', name: 'Streak Freeze', description: 'Protect streak', priceGems: 50, category: 'STREAK', icon: '🧊' },
        { id: 'double_xp_15m', name: 'Double XP (15 Min)', description: '2x XP', priceGems: 40, category: 'BOOST', icon: '⚡' },
      ],
    };
    mockState[1] = false;

    const out: { texts: string[]; testIds: Record<string, any> } = { texts: [], testIds: {} };
    collect(ShopScreen(), out);

    await out.testIds['shop-buy-streak_freeze'].props.onPress();
    expect(mockBuyShopItem).toHaveBeenCalledWith('streak_freeze', expect.stringMatching(/^shop_buy_streak_freeze_/));

    await out.testIds['shop-activate-double_xp_15m'].props.onPress();
    expect(mockActivateBoost).toHaveBeenCalledWith('double_xp_15m', expect.stringMatching(/^shop_act_double_xp_15m_/));
  });
});
