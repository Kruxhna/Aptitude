import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ColorBlindMode, ThemeColors } from '../../constants/theme';
import type { HomeTypography, SettingsTheme } from '../home/homeTheme';

const COLOR_BLIND_OPTIONS: Array<{ key: ColorBlindMode; label: string }> = [
  { key: 'none', label: 'Standard' },
  { key: 'protanopia', label: 'Protanopia' },
  { key: 'deuteranopia', label: 'Deuteranopia' },
  { key: 'tritanopia', label: 'Tritanopia' },
];

export interface ColorBlindPresetCardProps {
  value: ColorBlindMode;
  onSelect: (mode: ColorBlindMode) => void;
  a11yColors: ThemeColors;
  themeColors: SettingsTheme;
  typography: HomeTypography;
}

export function ColorBlindPresetCard({
  value,
  onSelect,
  a11yColors,
  themeColors,
  typography,
}: ColorBlindPresetCardProps) {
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
      <Text style={[styles.title, typography.label, { color: themeColors.ink }]}>
        Color-Blind Palette Presets
      </Text>

      <View style={styles.chipRow}>
        {COLOR_BLIND_OPTIONS.map((item) => {
          const isSelected = value === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => onSelect(item.key)}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={`${item.label} color palette`}
              accessibilityState={{ selected: isSelected }}
              testID={`colorblind-chip-${item.key}`}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: isSelected ? themeColors.mintBadgeBg : themeColors.card,
                  borderColor: isSelected ? themeColors.mintBorder : themeColors.cardBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  isSelected ? typography.label : typography.body,
                  { color: isSelected ? themeColors.mintText : themeColors.ink },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={[
          styles.previewBox,
          { backgroundColor: themeColors.inset },
        ]}
        testID="active-validation-palette"
      >
        <Text style={[styles.previewTitle, typography.label, { color: themeColors.ink }]}>
          Active Validation Palette:
        </Text>
        <View style={styles.swatchRow}>
          <View
            style={[styles.swatchPill, { backgroundColor: a11yColors.duoGreen }]}
            testID="palette-pill-correct"
          >
            <Text style={[styles.swatchText, typography.label, { color: themeColors.swatchTextOnColor }]}>
              ✓ Correct
            </Text>
          </View>
          <View
            style={[styles.swatchPill, { backgroundColor: a11yColors.duoRed }]}
            testID="palette-pill-wrong"
          >
            <Text style={[styles.swatchText, typography.label, { color: themeColors.swatchTextOnColor }]}>
              ✕ Wrong
            </Text>
          </View>
          <View
            style={[styles.swatchPill, { backgroundColor: a11yColors.duoGold }]}
            testID="palette-pill-streak"
          >
            <Text style={[styles.swatchText, typography.label, { color: themeColors.swatchTextOnColor }]}>
              ⚡ Streak
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  title: {
    fontSize: 15,
    marginBottom: 12,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.25,
    minHeight: 36,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.85,
  },
  previewBox: {
    borderRadius: 16,
    padding: 12,
  },
  previewTitle: {
    fontSize: 12,
    marginBottom: 8,
  },
  swatchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  swatchPill: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchText: {
    fontSize: 12,
  },
});
