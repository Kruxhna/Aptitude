import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  api,
  toApiError,
  type ActiveBoost,
  type ShopCatalogResponse,
  type ShopItem,
} from '../api';
import { useUserStore } from '../stores/useUserStore';
import { useAccessibility } from '../services/AccessibilityProvider';
import { useFeedback } from '../services/FeedbackProvider';
import { HomeButton } from '../components/home/HomeButton';
import { HOME_COLORS } from '../components/home/homeTheme';
import { useHomeTypography } from '../components/home/useHomeTypography';
import { ShopCatalogItemCard } from '../components/shop/ShopCatalogItemCard';

function makeIdempotencyKey(prefix: string, itemId: string): string {
  return `${prefix}_${itemId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatCountdown(expiresAt: string, nowMs: number): string {
  const remainingSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ShopScreen() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { fontFamily, isReducedMotionActive } = useAccessibility();
  const { feedback } = useFeedback();
  const typography = useHomeTypography(fontFamily);

  const storeGems = useUserStore((s) => s.gems);
  const storeFreezes = useUserStore((s) => s.freezesAvailable);
  const storeInventory = useUserStore((s) => s.inventory);
  const storeActiveBoosts = useUserStore((s) => s.activeBoosts);
  const storeUnlockedCostumes = useUserStore((s) => s.unlockedCostumes);

  const [catalog, setCatalog] = useState<ShopCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyBuyId, setBusyBuyId] = useState<string | null>(null);
  const [busyActivateId, setBusyActivateId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const syncUserFromShop = useCallback((data: Partial<ShopCatalogResponse> & { activeCostume?: string }) => {
    useUserStore.getState().setUserFromResponse({
      gems: data.gems,
      inventory: data.inventory,
      activeBoosts: data.activeBoosts,
      streak:
        typeof data.freezesAvailable === 'number'
          ? { current: useUserStore.getState().currentStreak ?? 0, freezesAvailable: data.freezesAvailable }
          : undefined,
      mascot: data.unlockedCostumes
        ? {
            activeCostume: data.activeCostume || useUserStore.getState().activeCostume || 'DEFAULT',
            unlockedCostumes: data.unlockedCostumes,
          }
        : undefined,
    });
  }, []);

  const loadCatalog = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setErrorMsg(null);
        const data = await api.getShopCatalog();
        setCatalog(data);
        syncUserFromShop(data);
      } catch (err) {
        setErrorMsg(toApiError(err, 'Could not load shop items.').message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [syncUserFromShop]
  );

  useEffect(() => {
    loadCatalog(false).catch(() => {});
  }, [loadCatalog]);

  useEffect(() => {
    const hasBoost = (catalog?.activeBoosts ?? storeActiveBoosts).some(
      (b) => new Date(b.expiresAt).getTime() > Date.now()
    );
    if (!hasBoost) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [catalog?.activeBoosts, storeActiveBoosts]);

  const handleBuy = async (item: ShopItem) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyBuyId(item.id);
    try {
      const key = makeIdempotencyKey('shop_buy', item.id);
      const res = await api.buyShopItem(item.id, key);
      feedback.haptics?.successHeavy?.();
      setNoticeMsg(res.message || `Purchased ${item.name}`);
      setCatalog((prev) =>
        prev
          ? {
              ...prev,
              gems: res.gems,
              inventory: res.inventory || prev.inventory,
              activeBoosts: res.activeBoosts || prev.activeBoosts,
              freezesAvailable: res.freezesAvailable ?? prev.freezesAvailable,
              unlockedCostumes: res.unlockedCostumes || prev.unlockedCostumes,
            }
          : prev
      );
      syncUserFromShop(res);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Purchase failed. Please try again.').message);
    } finally {
      setBusyBuyId(null);
    }
  };

  const handleActivate = async (item: ShopItem) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyActivateId(item.id);
    try {
      const key = makeIdempotencyKey('shop_act', item.id);
      const res = await api.activateBoost(item.id, key);
      feedback.haptics?.successHeavy?.();
      setNoticeMsg(res.message || `Activated ${item.name}`);
      setCatalog((prev) =>
        prev
          ? {
              ...prev,
              gems: res.gems,
              inventory: res.inventory || prev.inventory,
              activeBoosts: res.activeBoosts || prev.activeBoosts,
            }
          : prev
      );
      syncUserFromShop(res);
    } catch (err) {
      setErrorMsg(toApiError(err, 'Could not activate boost.').message);
    } finally {
      setBusyActivateId(null);
    }
  };

  const gems = catalog?.gems ?? storeGems;
  const inventory = catalog?.inventory ?? storeInventory;
  const activeBoosts: ActiveBoost[] = (catalog?.activeBoosts ?? storeActiveBoosts).filter(
    (b) => new Date(b.expiresAt).getTime() > nowMs
  );
  const freezesAvailable = catalog?.freezesAvailable ?? storeFreezes;
  const unlockedCostumes = catalog?.unlockedCostumes ?? storeUnlockedCostumes;
  const items = catalog?.items ?? [];

  const getQty = (itemId: string) =>
    inventory.find((entry) => entry.itemId === itemId)?.quantity ?? 0;

  const hintPacksRemaining = getQty('hint_pack_5');
  const activeDoubleXp = activeBoosts.find((b) => b.boostType === 'DOUBLE_XP');
  const utilityItems = items.filter((item) => item.category !== 'COSMETIC');
  const cosmeticItems = items.filter((item) => item.category === 'COSMETIC');

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <View style={styles.header}>
        <HomeButton
          reducedMotion={isReducedMotionActive}
          onPress={() => (router.canGoBack() ? router.back() : router.push('/(tabs)/dashboard' as any))}
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Text style={[styles.backText, typography.heading]}>‹</Text>
        </HomeButton>
        <Text accessibilityRole="header" style={[styles.headerTitle, typography.heading]}>
          Shop & Boosts
        </Text>
        <View style={styles.gemPill} testID="shop-gem-balance">
          <Text style={[styles.gemText, typography.label]}>💎 {gems}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(40, bottom + 24) }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadCatalog(true)} />
        }
      >
        <View style={styles.container}>
          {activeDoubleXp ? (
            <View style={styles.boostBanner} testID="shop-active-boost-banner">
              <Text style={[styles.boostTitle, typography.label]}>
                ⚡ Double XP Active ({activeDoubleXp.multiplier}x)
              </Text>
              <Text style={[styles.boostTimer, typography.heading]}>
                {formatCountdown(activeDoubleXp.expiresAt, nowMs)}
              </Text>
            </View>
          ) : null}

          <View style={styles.inventoryRow}>
            <View style={styles.invCard} testID="shop-inventory-freezes">
              <Text style={styles.invEmoji}>🧊</Text>
              <Text style={[styles.invValue, typography.heading]}>{freezesAvailable}</Text>
              <Text style={[styles.invLabel, typography.body]}>Streak Freezes</Text>
            </View>
            <View style={styles.invCard} testID="shop-inventory-hints">
              <Text style={styles.invEmoji}>💡</Text>
              <Text style={[styles.invValue, typography.heading]}>{hintPacksRemaining}</Text>
              <Text style={[styles.invLabel, typography.body]}>Hint Tokens</Text>
            </View>
          </View>

          {errorMsg ? (
            <View style={styles.errorBanner} testID="shop-error-banner">
              <Text style={[styles.errorText, typography.body]}>{errorMsg}</Text>
            </View>
          ) : null}
          {noticeMsg ? (
            <View style={styles.noticeBanner}>
              <Text style={[styles.noticeText, typography.label]}>{noticeMsg}</Text>
            </View>
          ) : null}

          {loading ? (
            <ActivityIndicator size="large" color={HOME_COLORS.olympiadBg} style={styles.loader} />
          ) : (
            <>
              <Text style={[styles.sectionTitle, typography.label]}>BOOSTS &amp; SUPPLIES</Text>
              <View style={styles.list}>
                {utilityItems.map((item) => (
                  <ShopCatalogItemCard
                    key={item.id}
                    item={item}
                    gems={gems}
                    ownedQty={getQty(item.id)}
                    isBuying={busyBuyId === item.id}
                    isActivating={busyActivateId === item.id}
                    typography={typography}
                    reducedMotion={isReducedMotionActive}
                    onBuy={handleBuy}
                    onActivate={handleActivate}
                  />
                ))}
              </View>

              <View style={styles.cosmeticHeader}>
                <Text style={[styles.sectionTitle, typography.label]}>SPRINTY COSMETICS</Text>
                <HomeButton
                  reducedMotion={isReducedMotionActive}
                  onPress={() => router.push('/wardrobe' as any)}
                  accessibilityLabel="Open SPRINTY Wardrobe"
                  testID="shop-wardrobe-link"
                  style={styles.wardrobeLink}
                >
                  <Text style={[styles.wardrobeLinkText, typography.label]}>Open Wardrobe →</Text>
                </HomeButton>
              </View>
              <View style={styles.list}>
                {cosmeticItems.map((item) => (
                  <ShopCatalogItemCard
                    key={item.id}
                    item={item}
                    gems={gems}
                    isUnlocked={unlockedCostumes.includes(item.id)}
                    isBuying={busyBuyId === item.id}
                    typography={typography}
                    reducedMotion={isReducedMotionActive}
                    onBuy={handleBuy}
                    onOpenWardrobe={() => router.push('/wardrobe' as any)}
                  />
                ))}
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HOME_COLORS.settingsCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: HOME_COLORS.settingsHeaderBg,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.settingsCardBorder,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: HOME_COLORS.settingsBackBtn,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: { color: HOME_COLORS.inkPrimary, fontSize: 22, lineHeight: 24 },
  headerTitle: { color: HOME_COLORS.inkPrimary, fontSize: 20 },
  gemPill: {
    backgroundColor: HOME_COLORS.lavenderSurface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  gemText: { color: HOME_COLORS.olympiadBg, fontSize: 13 },
  scroll: { paddingHorizontal: 16, paddingTop: 16, alignItems: 'center' },
  container: { width: '100%', maxWidth: 520, gap: 12 },
  boostBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: HOME_COLORS.amberBand,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  boostTitle: { color: HOME_COLORS.inkPrimary, fontSize: 14 },
  boostTimer: { color: HOME_COLORS.inkPrimary, fontSize: 18 },
  inventoryRow: { flexDirection: 'row', gap: 12 },
  invCard: {
    flex: 1,
    backgroundColor: HOME_COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.settingsCardBorder,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 2,
  },
  invEmoji: { fontSize: 20 },
  invValue: { color: HOME_COLORS.inkPrimary, fontSize: 22 },
  invLabel: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  errorBanner: { backgroundColor: '#FEE2E2', borderRadius: 14, padding: 12 },
  errorText: { color: '#991B1B', fontSize: 13 },
  noticeBanner: { backgroundColor: HOME_COLORS.settingsMintBadgeBg, borderRadius: 14, padding: 12 },
  noticeText: { color: HOME_COLORS.settingsMintText, fontSize: 13 },
  loader: { marginVertical: 32 },
  sectionTitle: { color: HOME_COLORS.settingsMuted, fontSize: 11, letterSpacing: 1, marginTop: 6 },
  cosmeticHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  wardrobeLink: { paddingVertical: 4, paddingHorizontal: 6 },
  wardrobeLinkText: { color: HOME_COLORS.olympiadBg, fontSize: 13 },
  list: { gap: 10 },
});
