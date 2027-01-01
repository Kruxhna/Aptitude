import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { SprintMode } from '../../api';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export type SprintDurationType = 'quick' | 'standard' | 'deep';

const DURATION_OPTIONS: {
  type: SprintDurationType;
  title: string;
  meta: string;
  badge?: string;
}[] = [
  { type: 'quick', title: 'Quick', meta: '5m · 5Q' },
  { type: 'standard', title: 'Standard', meta: '10m · 10Q', badge: 'BEST' },
  { type: 'deep', title: 'Deep', meta: '15m · 15Q' },
];

export interface SprintConfigControlsProps {
  mode: SprintMode;
  durationType: SprintDurationType;
  activeTopic?: string | null;
  activeNodeId?: string | null;
  availableCounts?: number[];
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onChangeMode: (mode: SprintMode) => void;
  onChangeDuration: (type: SprintDurationType) => void;
  onLaunch: (type: SprintDurationType, mode: SprintMode, nodeId?: string | null) => void;
  onOpenSkillPath?: () => void;
}

export function SprintConfigControls({
  mode,
  durationType,
  activeTopic,
  activeNodeId,
  availableCounts = [5,10,15],
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onChangeMode,
  onChangeDuration,
  onLaunch,
  onOpenSkillPath,
}: SprintConfigControlsProps) {
  const enabled = (type:SprintDurationType)=>availableCounts.includes({quick:5,standard:10,deep:15}[type]);
  return (
    <View style={styles.controlsWrap} testID="sprint-config-controls">
      {/* Mode Segmented Control */}
      <View style={styles.modeRow} accessibilityRole="tablist">
        <HomeButton
          reducedMotion={reducedMotion}
          onPress={() => onChangeMode('test')}
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === 'test' }}
          accessibilityLabel="Ranked Test mode, ELO and timer enabled"
          testID="mode-tab-test"
          style={[styles.modePill, mode === 'test' ? styles.modeActive : styles.modeInactive]}
        >
          <Text style={[styles.modeTitle, typography.label, mode === 'test' && styles.modeTitleActive]}>
            Ranked Test
          </Text>
          <Text style={[styles.modeSub, typography.body, mode === 'test' && styles.modeSubActive]}>
            ELO + Timer
          </Text>
        </HomeButton>

        <HomeButton
          reducedMotion={reducedMotion}
          onPress={() => onChangeMode('learn')}
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === 'learn' }}
          accessibilityLabel="Learn Mode, hints and strategy tips enabled"
          testID="mode-tab-learn"
          style={[styles.modePill, mode === 'learn' ? styles.modeActive : styles.modeInactive]}
        >
          <Text style={[styles.modeTitle, typography.label, mode === 'learn' && styles.modeTitleActive]}>
            Learn Mode
          </Text>
          <Text style={[styles.modeSub, typography.body, mode === 'learn' && styles.modeSubActive]}>
            Hints + Tips
          </Text>
        </HomeButton>
      </View>

      {/* Duration Pills */}
      <View style={styles.durationRow}>
        {DURATION_OPTIONS.filter(opt=>enabled(opt.type)).map((opt) => {
          const selected = durationType === opt.type;
          return (
            <HomeButton
              key={opt.type}
              reducedMotion={reducedMotion}
              onPress={() => onChangeDuration(opt.type)}
              accessibilityLabel={`${opt.title} sprint, ${opt.meta}`}
              accessibilityState={{ selected }}
              testID={`duration-pill-${opt.type}`}
              style={[styles.durationCard, selected ? styles.durationSelected : styles.durationDefault]}
            >
              <Text style={[styles.durationTitle, typography.label]}>{opt.title}</Text>
              <Text style={[styles.durationMeta, typography.body]}>{opt.meta}</Text>
              {opt.badge && (
                <View style={styles.recPill}>
                  <Text style={[styles.recText, typography.label]}>{opt.badge}</Text>
                </View>
              )}
            </HomeButton>
          );
        })}
      </View>

      {/* Active Node Context */}
      {activeTopic ? (
        <View style={styles.topicBanner}>
          <View style={styles.topicDot} />
          <Text numberOfLines={1} style={[styles.topicText, typography.body]}>
            Current focus: <Text style={typography.label}>{activeTopic}</Text>
          </Text>
        </View>
      ) : null}

      {/* Actions */}
      <View style={styles.actionStack}>
        <HomeButton
          reducedMotion={reducedMotion}
          disabled={!enabled(durationType)}
          onPress={() => onLaunch(durationType, mode, activeNodeId)}
          accessibilityLabel={`Launch ${durationType} ${mode} sprint`}
          testID="launch-sprint-cta"
          style={styles.launchBtn}
        >
          <Text style={[styles.launchText, typography.heading]}>
            {!enabled(durationType) ? 'Unavailable for this length' : mode === 'learn' ? 'Start Guided Practice ⚡' : 'Start Ranked Sprint ⚡'}
          </Text>
        </HomeButton>

        {onOpenSkillPath && (
          <HomeButton
            reducedMotion={reducedMotion}
            onPress={onOpenSkillPath}
            accessibilityLabel="Pick any topic from skill path"
            testID="browse-skill-path-btn"
            style={styles.secondaryBtn}
          >
            <Text style={[styles.secondaryText, typography.label]}>Browse Skill Path Topics</Text>
          </HomeButton>
        )}
      </View>
    </View>
  );
}

export interface SprintLauncherSheetProps extends SprintConfigControlsProps {
  visible: boolean;
  onClose: () => void;
}

export function SprintLauncherSheet({
  visible,
  onClose,
  onLaunch,
  onOpenSkillPath,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  ...controlsProps
}: SprintLauncherSheetProps) {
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
          <View style={styles.sheetHeader}>
            <Text accessibilityRole="header" style={[styles.sheetTitle, typography.heading]}>
              Configure Sprint
            </Text>
            <HomeButton
              reducedMotion={reducedMotion}
              onPress={onClose}
              accessibilityLabel="Close sprint configurator"
              style={styles.closeBtn}
            >
              <Text style={[styles.closeText, typography.label]}>Done</Text>
            </HomeButton>
          </View>

          <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
            <SprintConfigControls
              {...controlsProps}
              typography={typography}
              reducedMotion={reducedMotion}
              onLaunch={(type, mode, nodeId) => {
                onClose();
                onLaunch(type, mode, nodeId);
              }}
              onOpenSkillPath={
                onOpenSkillPath
                  ? () => {
                      onClose();
                      onOpenSkillPath();
                    }
                  : undefined
              }
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  controlsWrap: {
    gap: 12,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modePill: {
    flex: 1,
    borderRadius: 22,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'flex-start',
  },
  modeActive: {
    backgroundColor: HOME_COLORS.inkPrimary,
  },
  modeInactive: {
    backgroundColor: HOME_COLORS.sprintCardFill,
  },
  modeTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 15,
  },
  modeTitleActive: {
    color: HOME_COLORS.sprintCanvas,
  },
  modeSub: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 12,
    marginTop: 1,
  },
  modeSubActive: {
    color: HOME_COLORS.sprintBadgeSand,
  },
  durationRow: {
    flexDirection: 'row',
    gap: 10,
  },
  durationCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 22,
    paddingVertical: 14,
    paddingHorizontal: 8,
    gap: 2,
  },
  durationDefault: {
    backgroundColor: HOME_COLORS.sprintCanvas,
    borderWidth: 1.5,
    borderColor: HOME_COLORS.sprintCardOutline,
  },
  durationSelected: {
    backgroundColor: HOME_COLORS.sprintCardFill,
    borderWidth: 2,
    borderColor: HOME_COLORS.sprintCoralCurve,
  },
  durationTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 15,
  },
  durationMeta: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 12,
  },
  recPill: {
    marginTop: 4,
    backgroundColor: HOME_COLORS.sprintBadgePink,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  recText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 9,
  },
  topicBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: HOME_COLORS.sprintCardFill,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  topicDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: HOME_COLORS.sprintCoralCurve,
  },
  topicText: {
    flex: 1,
    color: HOME_COLORS.inkPrimary,
    fontSize: 13,
  },
  actionStack: {
    gap: 10,
  },
  launchBtn: {
    backgroundColor: HOME_COLORS.sprintCoralCurve,
    borderRadius: 999,
    paddingVertical: 15,
  },
  launchText: {
    color: HOME_COLORS.white,
    fontSize: 16,
  },
  secondaryBtn: {
    backgroundColor: HOME_COLORS.sprintCardFill,
    borderRadius: 999,
    paddingVertical: 13,
  },
  secondaryText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26,20,17,0.42)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: HOME_COLORS.sprintCanvas,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 520,
    maxHeight: '82%',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 24,
  },
  closeBtn: {
    backgroundColor: HOME_COLORS.sprintCardFill,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  closeText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
});
