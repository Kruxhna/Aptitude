import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LeagueTier } from '../../api';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const TIER_DEFINITIONS: { tier: LeagueTier; range: string; accent: string }[] = [
  { tier: 'Bronze', range: '0 – 50 XP / week', accent: '#CD7F32' },
  { tier: 'Silver', range: '51 – 150 XP / week', accent: '#C0C0C0' },
  { tier: 'Gold', range: '151 – 300 XP / week', accent: '#F2AE34' },
  { tier: 'Platinum', range: '301 – 500 XP / week', accent: '#64B5F6' },
  { tier: 'Diamond', range: '501 – 800 XP / week', accent: '#B9F2FF' },
  { tier: 'Titan', range: '801+ XP / week', accent: '#A855F7' },
];

export interface LeagueTierModalProps {
  visible: boolean;
  selectedLeague: LeagueTier;
  currentLeague: string;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onSelectLeague: (tier: LeagueTier) => void;
  onStartSprint: () => void;
  onClose: () => void;
}

export function LeagueTierModal({
  visible,
  selectedLeague,
  currentLeague,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onSelectLeague,
  onStartSprint,
  onClose,
}: LeagueTierModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      accessibilityViewIsModal={true}
    >
      <View style={styles.backdrop} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={[styles.title, typography.heading]}>
              League Tiers
            </Text>
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={onClose}
              accessibilityLabel="Close league tiers"
              style={styles.closeBtn}
            >
              <Text style={[styles.closeText, typography.label]}>Done</Text>
            </HomeButton>
          </View>

          <Text style={[styles.subtitle, typography.body]}>
            Select any tier to inspect standings. Weekly reset runs Sunday 00:00 UTC.
          </Text>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {TIER_DEFINITIONS.map(({ tier, range, accent }) => {
              const isSelected = selectedLeague === tier;
              const isCurrent = currentLeague === tier;
              return (
                <HomeButton
                  key={tier}
                  reducedMotion={reducedMotion}
                  onPress={() => {
                    onSelectLeague(tier);
                    onClose();
                  }}
                  accessibilityLabel={`${tier} league, ${range}${isCurrent ? ', your current tier' : ''}`}
                  style={[styles.tierRow, isSelected && styles.tierRowSelected]}
                >
                  <View style={[styles.dot, { backgroundColor: accent }]} />
                  <View style={styles.tierInfo}>
                    <View style={styles.tierNameRow}>
                      <Text style={[styles.tierName, typography.label]}>{tier}</Text>
                      {isCurrent && (
                        <View style={styles.currentPill}>
                          <Text style={[styles.currentPillText, typography.label]}>Current</Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.tierRange, typography.body]}>{range}</Text>
                  </View>
                  <Text style={[styles.chevron, typography.heading]}>{isSelected ? '✓' : '›'}</Text>
                </HomeButton>
              );
            })}
          </ScrollView>

          <HomeButton
            reducedMotion={reducedMotion}
            onPress={() => {
              onClose();
              onStartSprint();
            }}
            accessibilityLabel="Start sprint to earn XP"
            style={styles.sprintCta}
          >
            <Text style={[styles.sprintCtaText, typography.label]}>Earn XP in a Sprint ⚡</Text>
          </HomeButton>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26,20,17,0.42)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: HOME_COLORS.creamSurface,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    maxHeight: '80%',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 25,
  },
  closeBtn: {
    backgroundColor: HOME_COLORS.tealRingLight,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  closeText: {
    color: HOME_COLORS.tealPillDark,
    fontSize: 14,
  },
  subtitle: {
    color: HOME_COLORS.inkMuted,
    fontSize: 13,
  },
  list: {
    flexGrow: 0,
  },
  tierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 18,
    marginBottom: 8,
    backgroundColor: HOME_COLORS.white,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.iconBadgeBg,
    gap: 12,
  },
  tierRowSelected: {
    borderColor: HOME_COLORS.lbCanvasTeal,
    backgroundColor: HOME_COLORS.rankOtherBg,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  tierInfo: {
    flex: 1,
    gap: 2,
  },
  tierNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tierName: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 16,
  },
  currentPill: {
    backgroundColor: HOME_COLORS.promoPink,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  currentPillText: {
    color: HOME_COLORS.white,
    fontSize: 10,
  },
  tierRange: {
    color: HOME_COLORS.inkMuted,
    fontSize: 13,
  },
  chevron: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 18,
  },
  sprintCta: {
    backgroundColor: HOME_COLORS.inkPrimary,
    borderRadius: 999,
    paddingVertical: 14,
  },
  sprintCtaText: {
    color: HOME_COLORS.creamSurface,
    fontSize: 15,
  },
});
