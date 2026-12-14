import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SprintyMascot } from '../SprintyMascot';
import { HomeButton } from '../home/HomeButton';
import type { HomeTypography, SettingsTheme } from '../home/homeTheme';

export interface SettingsMascotCardProps {
  activeCostume: string;
  onCustomize: () => void;
  themeColors: SettingsTheme;
  typography: HomeTypography;
  reducedMotion?: boolean;
}

export function SettingsMascotCard({
  activeCostume,
  onCustomize,
  themeColors,
  typography,
  reducedMotion,
}: SettingsMascotCardProps) {
  const formattedSkin = activeCostume.replace(/_/g, ' ');

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: themeColors.card,
          borderColor: themeColors.cardBorder,
          borderWidth: themeColors.cardBorderWidth,
        },
      ]}
    >
      <View style={styles.mascotWrap}>
        <SprintyMascot size="sm" overrideEmotion="IDLE_HOVER" />
      </View>

      <View style={styles.infoCol}>
        <Text style={[styles.title, typography.label, { color: themeColors.ink }]}>
          SPRINTY Wardrobe & Cosmetics
        </Text>
        <Text style={[styles.subtitle, typography.body, { color: themeColors.muted }]}>
          Active Skin: {formattedSkin}
        </Text>
      </View>

      <HomeButton
        reducedMotion={reducedMotion}
        onPress={onCustomize}
        accessibilityLabel="Customize SPRINTY wardrobe"
        testID="wardrobe-customize-btn"
        style={[styles.ctaPill, { backgroundColor: themeColors.coral }]}
      >
        <Text style={[styles.ctaText, typography.label, { color: themeColors.coralText }]}>
          Customize →
        </Text>
      </HomeButton>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  mascotWrap: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  ctaPill: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  ctaText: {
    fontSize: 13,
  },
});
