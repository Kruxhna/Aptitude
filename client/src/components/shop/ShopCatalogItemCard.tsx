import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { ShopItem } from '../../api';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export interface ShopCatalogItemCardProps {
  item: ShopItem;
  gems: number;
  ownedQty?: number;
  isUnlocked?: boolean;
  isBuying?: boolean;
  isActivating?: boolean;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onBuy: (item: ShopItem) => void;
  onActivate?: (item: ShopItem) => void;
  onOpenWardrobe?: () => void;
}

export function ShopCatalogItemCard({
  item,
  gems,
  ownedQty = 0,
  isUnlocked = false,
  isBuying = false,
  isActivating = false,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onBuy,
  onActivate,
  onOpenWardrobe,
}: ShopCatalogItemCardProps) {
  const isCosmetic = item.category === 'COSMETIC';
  const isBoost = item.category === 'BOOST' || item.effect?.type === 'ACTIVE_BOOST';
  const canAfford = gems >= item.priceGems;
  const buyDisabled = isBuying || !canAfford || (isCosmetic && isUnlocked);

  return (
    <View style={styles.card} testID={`shop-item-${item.id}`}>
      <View style={styles.iconBox}>
        <Text style={styles.icon}>{item.icon || '🎁'}</Text>
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text numberOfLines={1} style={[styles.name, typography.label]}>
            {item.name}
          </Text>
          {!isCosmetic && ownedQty > 0 ? (
            <View style={styles.ownedPill}>
              <Text style={[styles.ownedText, typography.label]}>Owned: {ownedQty}</Text>
            </View>
          ) : null}
          {isCosmetic && isUnlocked ? (
            <View style={styles.unlockedPill}>
              <Text style={[styles.unlockedText, typography.label]}>Unlocked</Text>
            </View>
          ) : null}
        </View>

        <Text style={[styles.description, typography.body]}>{item.description}</Text>

        <View style={styles.actions}>
          {isCosmetic && isUnlocked ? (
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={() => onOpenWardrobe?.()}
              accessibilityLabel={`Equip ${item.name} in Wardrobe`}
              testID={`shop-equip-${item.id}`}
              style={styles.secondaryBtn}
            >
              <Text style={[styles.secondaryText, typography.label]}>Equip in Wardrobe</Text>
            </HomeButton>
          ) : (
            <HomeButton
              reducedMotion={reducedMotion}
              disabled={buyDisabled}
              onPress={() => onBuy(item)}
              accessibilityLabel={`Buy ${item.name} for ${item.priceGems} gems`}
              testID={`shop-buy-${item.id}`}
              style={[styles.buyBtn, buyDisabled && styles.buyBtnDisabled]}
            >
              {isBuying ? (
                <ActivityIndicator size="small" color={HOME_COLORS.white} />
              ) : (
                <Text style={[styles.buyText, typography.label]}>
                  {item.priceGems === 0 ? 'Free' : `💎 ${item.priceGems}`}
                </Text>
              )}
            </HomeButton>
          )}

          {isBoost && ownedQty > 0 && onActivate ? (
            <HomeButton
              reducedMotion={reducedMotion}
              disabled={isActivating}
              onPress={() => onActivate(item)}
              accessibilityLabel={`Activate ${item.name}`}
              testID={`shop-activate-${item.id}`}
              style={styles.activateBtn}
            >
              {isActivating ? (
                <ActivityIndicator size="small" color={HOME_COLORS.inkPrimary} />
              ) : (
                <Text style={[styles.activateText, typography.label]}>Activate</Text>
              )}
            </HomeButton>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: HOME_COLORS.white,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.settingsCardBorder,
    padding: 14,
    gap: 12,
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: HOME_COLORS.creamSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { fontSize: 24 },
  body: { flex: 1, minWidth: 0, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { color: HOME_COLORS.inkPrimary, fontSize: 15, flexShrink: 1 },
  description: { color: HOME_COLORS.inkMuted, fontSize: 12, lineHeight: 17 },
  ownedPill: {
    backgroundColor: HOME_COLORS.lavenderSurface,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  ownedText: { color: HOME_COLORS.olympiadBg, fontSize: 11 },
  unlockedPill: {
    backgroundColor: HOME_COLORS.settingsMintBadgeBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  unlockedText: { color: HOME_COLORS.settingsMintText, fontSize: 11 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  buyBtn: {
    backgroundColor: HOME_COLORS.olympiadBg,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    minHeight: 38,
    minWidth: 76,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyBtnDisabled: { opacity: 0.45 },
  buyText: { color: HOME_COLORS.white, fontSize: 13 },
  activateBtn: {
    backgroundColor: HOME_COLORS.amberBand,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activateText: { color: HOME_COLORS.inkPrimary, fontSize: 13 },
  secondaryBtn: {
    backgroundColor: HOME_COLORS.creamSurface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: HOME_COLORS.border,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: HOME_COLORS.inkPrimary, fontSize: 12 },
});
