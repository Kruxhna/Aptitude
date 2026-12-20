import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export interface FriendRowCardProps {
  title: string;
  subtitle: string;
  badgeText?: string;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  primaryActionLabel?: string;
  primaryActionTestID?: string;
  onPrimaryAction?: () => void;
  secondaryActionLabel?: string;
  secondaryActionTestID?: string;
  onSecondaryAction?: () => void;
  disabled?: boolean;
}

export function FriendRowCard({
  title,
  subtitle,
  badgeText,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  primaryActionLabel,
  primaryActionTestID,
  onPrimaryAction,
  secondaryActionLabel,
  secondaryActionTestID,
  onSecondaryAction,
  disabled = false,
}: FriendRowCardProps) {
  const initial = (title.trim()[0] || '?').toUpperCase();

  return (
    <View style={styles.card}>
      <View style={styles.avatar}>
        <Text style={[styles.avatarText, typography.heading]}>{initial}</Text>
      </View>

      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text numberOfLines={1} style={[styles.name, typography.label]}>
            {title}
          </Text>
          {badgeText ? (
            <View style={styles.badge}>
              <Text style={[styles.badgeText, typography.label]}>{badgeText}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.sub, typography.body]}>{subtitle}</Text>
      </View>

      <View style={styles.actions}>
        {primaryActionLabel && onPrimaryAction ? (
          <HomeButton
            reducedMotion={reducedMotion}
            disabled={disabled}
            onPress={onPrimaryAction}
            testID={primaryActionTestID}
            style={styles.primaryBtn}
          >
            <Text style={[styles.primaryText, typography.label]}>{primaryActionLabel}</Text>
          </HomeButton>
        ) : null}
        {secondaryActionLabel && onSecondaryAction ? (
          <HomeButton
            reducedMotion={reducedMotion}
            disabled={disabled}
            onPress={onSecondaryAction}
            testID={secondaryActionTestID}
            style={styles.secondaryBtn}
          >
            <Text style={[styles.secondaryText, typography.label]}>{secondaryActionLabel}</Text>
          </HomeButton>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: HOME_COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.settingsCardBorder,
    padding: 12,
    gap: 10,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: HOME_COLORS.lavenderSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: HOME_COLORS.olympiadBg, fontSize: 16 },
  info: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: HOME_COLORS.inkPrimary, fontSize: 14, flexShrink: 1 },
  badge: {
    backgroundColor: HOME_COLORS.creamSurface,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: { color: HOME_COLORS.inkMuted, fontSize: 10 },
  sub: { color: HOME_COLORS.inkMuted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 6 },
  primaryBtn: {
    backgroundColor: HOME_COLORS.tealDome,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
  },
  primaryText: { color: HOME_COLORS.white, fontSize: 12 },
  secondaryBtn: {
    backgroundColor: HOME_COLORS.neutralCard,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
  },
  secondaryText: { color: HOME_COLORS.inkMuted, fontSize: 12 },
});
