import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { NodeState, PathNode, SkillCategory } from '../api';
import haptics from '../services/haptics';
import { HomeButton } from './home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from './home/homeTheme';

interface NodePreviewTooltipProps {
  node: PathNode | null;
  anchorLayout: { x: number; y: number; width: number; height: number; pageX: number; pageY: number } | null;
  visible: boolean;
  onDismiss: () => void;
  onStartSprint: (node: PathNode) => void;
  typography?: HomeTypography;
  reducedMotion?: boolean;
}

const skillIcons: Record<SkillCategory, string> = {
  QUANTITATIVE: '⚡',
  VERBAL: '📖',
  LOGICAL: '🧠',
  SPATIAL: '📐',
};

const stateLabels: Partial<Record<NodeState, { label: string; fill: string }>> = {
  PERFECT: { label: '★ PERFECT', fill: HOME_COLORS.amberSoft },
  REVIEW: { label: '⚠️ DECAY', fill: HOME_COLORS.coralSoft },
  COMPLETED: { label: '✓ COMPLETED', fill: HOME_COLORS.tealSoft },
  LOCKED: { label: '🔒 LOCKED', fill: HOME_COLORS.creamMuted },
};

const actionLabels: Record<NodeState, string> = {
  LOCKED: 'LOCKED',
  CURRENT: 'START SPRINT 🚀',
  REVIEW: 'REFRESH SKILL ⚡',
  COMPLETED: 'PRACTICE AGAIN 🔄',
  PERFECT: 'PRACTICE AGAIN 🔄',
};

const EDGE = 16;

export function NodePreviewTooltip({
  node,
  anchorLayout,
  visible,
  onDismiss,
  onStartSprint,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
}: NodePreviewTooltipProps) {
  const { width, height } = useWindowDimensions();
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const opacity = useSharedValue(0);
  const motion = useAnimatedStyle(() => ({ opacity: opacity.value }));

  useEffect(() => {
    opacity.value = visible ? withTiming(1, { duration: reducedMotion ? 0 : 160 }) : 0;
    return () => cancelAnimation(opacity);
  }, [visible, reducedMotion, opacity]);

  useEffect(() => {
    if (visible && node) haptics.modalOpen();
  }, [visible, node]);

  if (!visible || !node) return null;

  const locked = node.state === 'LOCKED';
  const state = stateLabels[node.state];
  const cardWidth = Math.min(width - EDGE * 2, 400);
  const maxHeight = height - EDGE * 2;
  const cardHeight = Math.min(measuredHeight || 310, maxHeight);
  let left = (width - cardWidth) / 2;
  let top = (height - cardHeight) / 2;
  if (anchorLayout) {
    const anchorCenter = anchorLayout.pageX + anchorLayout.width / 2;
    left = Math.max(EDGE, Math.min(width - EDGE - cardWidth, anchorCenter - cardWidth / 2));
    const below = anchorLayout.pageY + anchorLayout.height + 10;
    const above = anchorLayout.pageY - cardHeight - 10;
    if (below >= EDGE && below + cardHeight <= height - EDGE) top = below;
    else if (above >= EDGE && above + cardHeight <= height - EDGE) top = above;
  }

  const startSprint = () => {
    haptics.buttonPress();
    onDismiss();
    onStartSprint(node);
  };

  const metadata = [
    ['📝', `${node.questionCount} questions`],
    ['⏱️', `~${node.estimatedMinutes} min`],
    ['⚡', `+${node.xpReward || 35} XP`],
  ];

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onDismiss}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Close lesson preview" />
        <Animated.View
          onLayout={({ nativeEvent }) => setMeasuredHeight(nativeEvent.layout.height)}
          style={[
            styles.card,
            { width: cardWidth, maxHeight, top, left },
            motion,
          ]}
        >
          <ScrollView contentContainerStyle={styles.cardContent} bounces={false}>
            <View style={styles.badges}>
              <Text style={[styles.pill, styles.skillPill, typography.label]}>
                {skillIcons[node.skill]} {node.skill}
              </Text>
              {state && (
                <Text style={[styles.pill, typography.label, { backgroundColor: state.fill }]}>{state.label}</Text>
              )}
            </View>

            <Text accessibilityRole="header" style={[styles.title, typography.heading]}>{node.topic}</Text>
            {node.description ? <Text style={[styles.description, typography.body]}>{node.description}</Text> : null}

            <View style={styles.metadata}>
              {metadata.map(([icon, value]) => (
                <View key={value} style={styles.metaItem}>
                  <Text aria-hidden style={styles.metaIcon}>{icon}</Text>
                  <Text style={[styles.metaText, typography.label]}>{value}</Text>
                </View>
              ))}
            </View>

            {node.accuracy != null && !locked && (
              <Text style={[styles.note, styles.accuracy, typography.label]}>
                Best Accuracy: {Math.round(node.accuracy * 100)}%
              </Text>
            )}
            {locked && (
              <Text style={[styles.note, styles.lockedNote, typography.body]}>
                Complete previous lessons on the path to unlock this topic.
              </Text>
            )}

            <HomeButton
              disabled={locked}
              accessibilityState={{ disabled: locked }}
              onPress={startSprint}
              reducedMotion={reducedMotion}
              style={[styles.action, locked && styles.lockedAction]}
            >
              <Text style={[styles.actionLabel, typography.label, locked && styles.lockedLabel]}>
                {actionLabels[node.state]}
              </Text>
            </HomeButton>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(28,19,8,0.38)' },
  card: {
    position: 'absolute',
    borderRadius: 30,
    backgroundColor: HOME_COLORS.cream,
    borderWidth: 1,
    borderColor: HOME_COLORS.border,
    overflow: 'hidden',
  },
  cardContent: { padding: 20, gap: 12 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: 'hidden',
    fontSize: 11,
    color: HOME_COLORS.ink,
  },
  skillPill: { backgroundColor: HOME_COLORS.amberSoft },
  title: { color: HOME_COLORS.ink, fontSize: 25 },
  description: { color: HOME_COLORS.inkMuted, fontSize: 15 },
  metadata: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: HOME_COLORS.creamMuted,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaIcon: { fontSize: 13 },
  metaText: { color: HOME_COLORS.ink, fontSize: 12 },
  note: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    overflow: 'hidden',
    textAlign: 'center',
    fontSize: 13,
  },
  accuracy: { color: HOME_COLORS.deepTeal, backgroundColor: HOME_COLORS.tealSoft },
  lockedNote: { color: HOME_COLORS.inkMuted, backgroundColor: HOME_COLORS.creamMuted },
  action: { backgroundColor: HOME_COLORS.ink, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 12 },
  lockedAction: { backgroundColor: HOME_COLORS.creamMuted },
  actionLabel: { color: HOME_COLORS.cream, fontSize: 14, textAlign: 'center' },
  lockedLabel: { color: HOME_COLORS.inkMuted },
});
