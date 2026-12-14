import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { HomeTypography, SettingsTheme } from '../home/homeTheme';
import { SettingsIcon, type SettingsIconName } from './SettingsIcon';

export interface SettingsToggleRowProps {
  icon: SettingsIconName;
  label: string;
  sublabel?: string;
  themeColors: SettingsTheme;
  typography: HomeTypography;
  iconColor?: string;
  children: React.ReactNode;
}

export function SettingsToggleRow({
  icon,
  label,
  sublabel,
  themeColors,
  typography,
  iconColor,
  children,
}: SettingsToggleRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.rowLeft}>
        <View style={styles.iconWrap} accessibilityElementsHidden>
          <SettingsIcon name={icon} size={22} color={iconColor ?? themeColors.ink} />
        </View>
        <View style={styles.textCol}>
          <Text style={[styles.label, typography.label, { color: themeColors.ink }]}>
            {label}
          </Text>
          {sublabel ? (
            <Text style={[styles.sublabel, typography.body, { color: themeColors.muted }]}>
              {sublabel}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.rowRight}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 58,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 12,
  },
  iconWrap: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
  },
  rowRight: {
    marginLeft: 14,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  label: {
    fontSize: 15,
    lineHeight: 20,
  },
  sublabel: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
});
