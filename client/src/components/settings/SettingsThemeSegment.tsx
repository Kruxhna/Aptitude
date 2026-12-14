import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ThemeMode } from '../../constants/theme';
import type { HomeTypography, SettingsTheme } from '../home/homeTheme';
import { SettingsIcon, type SettingsIconName } from './SettingsIcon';

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: SettingsIconName }> = [
  { mode: 'system', label: 'System', icon: 'theme-system' },
  { mode: 'light', label: 'Light', icon: 'theme-light' },
  { mode: 'dark', label: 'Dark', icon: 'theme-dark' },
];

export interface SettingsThemeSegmentProps {
  value: ThemeMode;
  onSelect: (mode: ThemeMode) => void;
  themeColors: SettingsTheme;
  typography: HomeTypography;
}

export function SettingsThemeSegment({
  value,
  onSelect,
  themeColors,
  typography,
}: SettingsThemeSegmentProps) {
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
        Theme Mode
      </Text>
      <View
        style={[styles.track, { backgroundColor: themeColors.inset }]}
        accessibilityRole="radiogroup"
        accessibilityLabel="Theme mode options"
      >
        {THEME_OPTIONS.map((item) => {
          const isSelected = value === item.mode;
          const ink = isSelected ? '#1A1411' : themeColors.ink;
          return (
            <Pressable
              key={item.mode}
              onPress={() => onSelect(item.mode)}
              accessible={true}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${item.label} theme`}
              testID={`theme-option-${item.mode}`}
              style={({ pressed }) => [
                styles.segment,
                isSelected && [styles.segmentActive, { backgroundColor: themeColors.mintActive }],
                pressed && styles.pressed,
              ]}
            >
              <SettingsIcon name={item.icon} size={16} color={ink} />
              <Text
                style={[
                  styles.segmentText,
                  isSelected ? typography.label : typography.body,
                  { color: ink },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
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
    marginBottom: 10,
  },
  track: {
    flexDirection: 'row',
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  segmentActive: {
    shadowColor: '#1A1411',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 1,
  },
  segmentText: {
    fontSize: 13,
  },
  pressed: {
    opacity: 0.85,
  },
});
