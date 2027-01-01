import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import type { NodeState, PathNode, SkillCategory } from '../api';
import haptics from '../services/haptics';
import { HomeButton } from './home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from './home/homeTheme';

interface PathNodeItemProps {
  node: PathNode;
  onPress: (node: PathNode, layout: { x: number; y: number; width: number; height: number; pageX: number; pageY: number }) => void;
  size?: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
}

const skillThemes: Record<SkillCategory, { fill: string; icon: string }> = {
  QUANTITATIVE: { fill: HOME_COLORS.coralSoft, icon: '⚡' },
  VERBAL: { fill: HOME_COLORS.tealSoft, icon: '📖' },
  LOGICAL: { fill: '#DCE1CB', icon: '🧠' },
  SPATIAL: { fill: HOME_COLORS.amberSoft, icon: '📐' },
};

const states: Record<NodeState, { label: string; badge?: string; badgeFill?: string }> = {
  LOCKED: { label: 'Locked' },
  CURRENT: { label: 'Current lesson' },
  COMPLETED: { label: 'Completed', badge: '✓', badgeFill: HOME_COLORS.tealSoft },
  PERFECT: { label: 'Perfect', badge: '★', badgeFill: HOME_COLORS.amberSoft },
  REVIEW: { label: 'Review', badge: '!', badgeFill: HOME_COLORS.coralSoft },
};

export const NODE_SIZE = 72;

export const PathNodeItem = React.memo(function PathNodeItem({
  node,
  onPress,
  size = NODE_SIZE,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
}: PathNodeItemProps) {
  const anchor = useRef<View>(null);
  const halo = useSharedValue(1);
  const current = node.state === 'CURRENT';
  const locked = node.unlocked === undefined ? node.state === 'LOCKED' : !node.unlocked;
  const unstocked = !locked && node.playable === false;
  const skill = skillThemes[node.skill] || skillThemes.QUANTITATIVE;
  const state = unstocked
    ? { label: 'Coming soon', badge: '…', badgeFill: HOME_COLORS.creamMuted }
    : locked
    ? states.LOCKED
    : states[node.state] === states.LOCKED
    ? { label: 'Available' }
    : states[node.state];

  useEffect(() => {
    halo.value = 1;
    if (current && !reducedMotion) {
      halo.value = withRepeat(withTiming(1.07, { duration: 1250 }), -1, true);
    }
    return () => cancelAnimation(halo);
  }, [current, reducedMotion, halo]);

  const haloStyle = useAnimatedStyle(() => ({ transform: [{ scale: halo.value }] }));

  const openPreview = () => {
    haptics.buttonPress();
    anchor.current?.measureInWindow((x, y, width, height) => {
      onPress(node, { x, y, width, height, pageX: x, pageY: y });
    });
  };

  return (
    <View ref={anchor} style={styles.node} collapsable={false}>
      {current && (
        <View style={styles.startBadge} pointerEvents="none">
          <Text style={[styles.startText, typography.label]}>START</Text>
        </View>
      )}
      <View style={styles.discWrap}>
        {current && (
          <Animated.View
            pointerEvents="none"
            style={[styles.halo, { width: size + 12, height: size + 12 }, haloStyle]}
          />
        )}
        <HomeButton
          onPress={openPreview}
          reducedMotion={reducedMotion}
          accessibilityLabel={`${node.topic}, ${node.skill}, ${state.label}`}
          style={[
            styles.disc,
            { width: size, height: size, backgroundColor: locked ? HOME_COLORS.creamMuted : skill.fill },
            current && styles.currentDisc,
          ]}
        >
          <Text aria-hidden style={styles.icon}>{locked ? '🔒' : skill.icon}</Text>
          {state.badge && (
            <View style={[styles.stateBadge, { backgroundColor: state.badgeFill }]}>
              <Text aria-hidden style={[styles.stateText, typography.heading]}>{state.badge}</Text>
            </View>
          )}
        </HomeButton>
      </View>
      <Text style={[styles.topic, typography.label]} numberOfLines={2}>{node.topic}</Text>
      <Text style={[styles.skill, typography.body]}>{node.skill}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  node: { width: 120, alignItems: 'center' },
  discWrap: { alignItems: 'center', justifyContent: 'center' },
  halo: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 2,
    borderColor: HOME_COLORS.coral,
    backgroundColor: HOME_COLORS.coralSoft,
  },
  disc: { borderRadius: 999 },
  currentDisc: { borderWidth: 2, borderColor: HOME_COLORS.coralDark },
  icon: { fontSize: 26 },
  stateBadge: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 23,
    height: 23,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: HOME_COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateText: { color: HOME_COLORS.ink, fontSize: 13 },
  startBadge: {
    position: 'absolute',
    top: -27,
    borderRadius: 999,
    backgroundColor: HOME_COLORS.ink,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  startText: { color: HOME_COLORS.cream, fontSize: 11, letterSpacing: 1.1 },
  topic: { color: HOME_COLORS.ink, textAlign: 'center', fontSize: 14, marginTop: 7 },
  skill: { color: HOME_COLORS.inkMuted, textAlign: 'center', fontSize: 10, letterSpacing: 0.5 },
});
