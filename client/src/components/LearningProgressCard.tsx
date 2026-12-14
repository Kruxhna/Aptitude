/**
 * LearningProgressCard.tsx
 * The tall rounded Home panel: coral greeting, cream progress summary and the
 * amber/teal sprint artwork with its gauge and controls.
 */

import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PathNode, SkillCategory } from '../api';
import { PathStats } from '../stores/usePathStore';
import haptics from '../services/haptics';
import { HomeButton } from './home/HomeButton';
import { HomeProgressArtwork } from './home/HomeProgressArtwork';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type CardStatus, type CardActionMode, type HomeTypography } from './home/homeTheme';

// Backwards-compatible token export used by existing callers/tests.
export const LEARNING_CARD_COLORS = HOME_COLORS;
export type { CardStatus, CardActionMode };

const UNAVAILABLE_NAMES = new Set(['gate aspirant', 'anonymous', 'user', 'guest']);

const SKILL_LABELS: Record<SkillCategory, string> = {
  SPATIAL: 'Spatial aptitude',
  QUANTITATIVE: 'Quantitative aptitude',
  VERBAL: 'Verbal aptitude',
  LOGICAL: 'Logical aptitude',
};

const COMPLETED_STATES = new Set(['COMPLETED', 'PERFECT', 'REVIEW']);

export interface DerivedLearningProgress {
  status: CardStatus;
  completedCount: number;
  totalNodes: number;
  fraction: number;
  percent: number;
  skillLabel: string;
  currentTopic: string;
  currentNodeId: string | null;
  actionMode: CardActionMode;
}

export interface LearningProgressCardProps {
  displayName?: string | null;
  width?: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  nodes: PathNode[];
  stats: PathStats | null;
  lastFetchedAt: number | null;
  isLoading: boolean;
  error: string | null;
  onStartSprint: (nodeId?: string) => void;
  onPressPath: (nodeId?: string) => void;
  onPreviewLesson: (node: PathNode) => void;
  onPressStats: () => void;
  onRetry: () => void;
  onPressSearch: () => void;
  onPressAvatar: () => void;
  onPressChooseSprint: () => void;
  onPressLeague: () => void;
  onToggleSound: () => void;
  soundEnabled: boolean;
  date?: Date;
}

export function formatGreeting(displayName?: string | null): { greeting: string; initial: string } {
  const trimmed = typeof displayName === 'string' ? displayName.trim() : '';
  if (!trimmed || UNAVAILABLE_NAMES.has(trimmed.toLowerCase())) {
    return { greeting: 'Hi there', initial: 'G' };
  }
  const firstName = trimmed.split(/\s+/)[0];
  return {
    greeting: `Hi, ${firstName}`,
    initial: firstName.charAt(0).toUpperCase(),
  };
}

export function formatLocalDateLabel(date: Date = new Date()): string {
  try {
    return date.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return date.toDateString();
  }
}

export function deriveLearningProgress(input: {
  nodes: PathNode[];
  stats: PathStats | null;
  lastFetchedAt: number | null;
  isLoading: boolean;
  error: string | null;
}): DerivedLearningProgress {
  const { nodes, stats, lastFetchedAt, isLoading, error } = input;
  const hasSavedNodes = nodes.length > 0;

  if (!hasSavedNodes && lastFetchedAt === null) {
    if (isLoading) {
      return {
        status: 'loading',
        completedCount: 0,
        totalNodes: 0,
        fraction: 0,
        percent: 0,
        skillLabel: 'Aptitude path',
        currentTopic: 'Loading lessons...',
        currentNodeId: null,
        actionMode: 'none',
      };
    }
    if (error) {
      return {
        status: 'error',
        completedCount: 0,
        totalNodes: 0,
        fraction: 0,
        percent: 0,
        skillLabel: 'Offline',
        currentTopic: 'Could not load lessons',
        currentNodeId: null,
        actionMode: 'none',
      };
    }
    return {
      status: 'loading',
      completedCount: 0,
      totalNodes: 0,
      fraction: 0,
      percent: 0,
      skillLabel: 'Aptitude path',
      currentTopic: 'Loading lessons...',
      currentNodeId: null,
      actionMode: 'none',
    };
  }

  if (!hasSavedNodes && lastFetchedAt !== null) {
    return {
      status: 'empty',
      completedCount: 0,
      totalNodes: 0,
      fraction: 0,
      percent: 0,
      skillLabel: 'Aptitude path',
      currentTopic: 'No lessons available',
      currentNodeId: null,
      actionMode: 'none',
    };
  }

  const countedCompleted = nodes.filter((n) => COMPLETED_STATES.has(n.state)).length;
  const useStats =
    stats &&
    typeof stats.totalNodes === 'number' &&
    typeof stats.completedCount === 'number' &&
    stats.totalNodes > 0;

  const totalNodes = useStats ? stats!.totalNodes : nodes.length;
  const completedCount = Math.max(0, useStats ? stats!.completedCount : countedCompleted);
  const fraction = totalNodes > 0 ? Math.max(0, Math.min(1, completedCount / totalNodes)) : 0;
  const percent = Math.round(fraction * 100);

  const currentNode = nodes.find((n) => n.state === 'CURRENT') || null;
  const isAllComplete = totalNodes > 0 && completedCount >= totalNodes && !currentNode;

  let actionMode: CardActionMode = 'view-path';
  if (currentNode) {
    actionMode = 'sprint';
  } else if (isAllComplete) {
    actionMode = 'review-path';
  }

  const skillLabel = currentNode
    ? SKILL_LABELS[currentNode.skill] || 'Aptitude path'
    : isAllComplete
    ? 'All skills mastered'
    : 'Aptitude path';

  const currentTopic = currentNode
    ? currentNode.topic
    : isAllComplete
    ? 'Path completed'
    : 'Choose a topic on the map';

  return {
    status: 'ready',
    completedCount,
    totalNodes,
    fraction,
    percent,
    skillLabel,
    currentTopic,
    currentNodeId: currentNode?.id || null,
    actionMode,
  };
}

function withPressFeedback(action: () => void) {
  return () => {
    haptics.impactLight();
    action();
  };
}

function ProgressMetric({
  label,
  value,
  glyph,
  accent,
  typography,
  onPress,
  reducedMotion,
  accessibilityLabel,
}: {
  label: string;
  value: React.ReactNode;
  glyph: string;
  accent: string;
  typography: HomeTypography;
  onPress?: () => void;
  reducedMotion?: boolean;
  accessibilityLabel?: string;
}) {
  const inner = (
    <>
      <View style={styles.metricDisc} aria-hidden>
        <Svg width={24} height={24} viewBox="0 0 24 24" accessibilityElementsHidden>
          <Path d={glyph} fill="none" stroke={HOME_COLORS.inkMuted} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={styles.metricText}>
        <Text style={[styles.metricLabel, typography.body]}>{label}</Text>
        <Text style={[styles.metricValue, typography.label, { color: accent }]}>{value}</Text>
      </View>
    </>
  );

  if (onPress) {
    return (
      <HomeButton
        onPress={onPress}
        reducedMotion={reducedMotion}
        accessibilityLabel={accessibilityLabel}
        style={[styles.metric, styles.metricInteractive]}
      >
        {inner}
      </HomeButton>
    );
  }

  return <View style={styles.metric}>{inner}</View>;
}

export function LearningProgressCard({
  displayName,
  width,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  nodes,
  stats,
  lastFetchedAt,
  isLoading,
  error,
  onStartSprint,
  onPressPath,
  onPreviewLesson,
  onPressStats,
  onRetry,
  onPressSearch,
  onPressAvatar,
  onPressChooseSprint,
  onPressLeague,
  onToggleSound,
  soundEnabled,
  date,
}: LearningProgressCardProps) {
  const { width: viewportWidth, fontScale } = useWindowDimensions();
  const panelWidth = width ?? Math.min(520, viewportWidth - 24);
  const stackMetrics = fontScale >= 1.3 || panelWidth < 340;
  const compact = panelWidth < 345;
  const { greeting, initial } = useMemo(() => formatGreeting(displayName), [displayName]);
  const dateLabel = useMemo(() => formatLocalDateLabel(date), [date]);
  const summary = useMemo(
    () => deriveLearningProgress({ nodes, stats, lastFetchedAt, isLoading, error }),
    [nodes, stats, lastFetchedAt, isLoading, error]
  );

  const playLabel = {
    sprint: 'Start sprint',
    'review-path': 'Review path',
    'view-path': 'View path',
    none: 'Choose a lesson',
  }[summary.actionMode];

  const pressPath = withPressFeedback(() => onPressPath(summary.currentNodeId ?? undefined));
  const pressPlay =
    summary.actionMode === 'sprint'
      ? withPressFeedback(() => onStartSprint(summary.currentNodeId ?? undefined))
      : pressPath;
  const pressChooseSprint = withPressFeedback(onPressChooseSprint);

  return (
    <View style={[styles.card, { width: panelWidth }]} testID="home-progress-panel">
      <View style={[styles.greetingBand, compact && styles.compactInsets]}>
        <View style={[styles.greetingRow, fontScale >= 1.7 && styles.greetingStack]}>
          <View style={styles.greetingCopy}>
            <Text style={[styles.greeting, typography.heading]}>{greeting}</Text>
            <Text style={[styles.date, typography.body]}>{dateLabel}</Text>
          </View>
          <View style={styles.iconsRow}>
            <HomeButton
              accessibilityLabel="Search lessons"
              onPress={withPressFeedback(onPressSearch)}
              reducedMotion={reducedMotion}
              style={styles.search}
            >
              <Svg width={22} height={22} viewBox="0 0 24 24" accessibilityElementsHidden>
                <Path
                  d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13Zm5 11.5L21 21"
                  stroke={HOME_COLORS.ink}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  fill="none"
                />
              </Svg>
            </HomeButton>
            <HomeButton
              accessibilityLabel="Open mascot wardrobe"
              onPress={withPressFeedback(onPressAvatar)}
              reducedMotion={reducedMotion}
              style={styles.avatar}
            >
              <Text style={[styles.avatarInitial, typography.heading]}>{initial}</Text>
            </HomeButton>
          </View>
        </View>

        <View style={styles.ctaRow}>
          <View style={styles.ctaRing}>
            <HomeButton onPress={pressChooseSprint} accessibilityLabel="Choose sprint" reducedMotion={reducedMotion} style={styles.primary}>
              <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden>
                <Path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z" fill={HOME_COLORS.cream} />
              </Svg>
              <Text style={[styles.primaryLabel, typography.label]}>Choose sprint</Text>
            </HomeButton>
          </View>

          <HomeButton
            onPress={withPressFeedback(onPressStats)}
            accessibilityLabel="View stats"
            reducedMotion={reducedMotion}
            style={styles.link}
          >
            <Svg width={19} height={19} viewBox="0 0 24 24" accessibilityElementsHidden>
              <Path d="M14 4h6v6m0-6-9 9m-1-8H7c-2 0-3 1-3 3v9c0 2 1 3 3 3h9c2 0 3-1 3-3v-3" fill="none" stroke={HOME_COLORS.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
            <Text style={[styles.linkLabel, typography.label]}>View stats</Text>
          </HomeButton>
        </View>
      </View>

      <View style={styles.summaryEdge} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox="0 0 360 44" preserveAspectRatio="none">
          <Path d="M0 44C0 20 20 0 48 0H144C160 0 163 15 180 15C197 15 200 0 216 0H312C340 0 360 20 360 44Z" fill={HOME_COLORS.cream} />
        </Svg>
        <View style={styles.notchDash} />
      </View>

      <View style={[styles.summary, compact && styles.compactInsets]}>
        <Text style={[styles.skillLabel, typography.label]}>{summary.skillLabel}</Text>
        <Text accessibilityRole="header" style={[styles.heading, compact && styles.headingCompact, typography.heading]}>
          Learning progress
        </Text>

        {summary.status === 'ready' ? (
          <View style={[styles.metricsRow, stackMetrics && styles.stacked]}>
            <ProgressMetric
              label="Current activity"
              value={summary.currentTopic}
              glyph="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5m4-2v6"
              accent={HOME_COLORS.activityTeal}
              typography={typography}
              onPress={summary.currentNodeId ? pressPlay : undefined}
              reducedMotion={reducedMotion}
              accessibilityLabel={summary.currentNodeId ? `Start current activity: ${summary.currentTopic}` : undefined}
            />
            <ProgressMetric
              label="Lessons completed"
              value={`${summary.completedCount} of ${summary.totalNodes}`}
              glyph="M12 6v14m0-14C9 4 6 4 3 5v13c3-1 6-1 9 2 3-3 6-3 9-2V5c-3-1-6-1-9 1Zm-6 3h3m-3 4h3"
              accent={HOME_COLORS.lessonsBerry}
              typography={typography}
            />
          </View>
        ) : summary.status === 'loading' ? (
          <View accessible accessibilityLabel="Loading learning progress" style={styles.statusBlock}>
            <View style={[styles.placeholderLine, { width: '72%' }]} />
            <View style={[styles.placeholderLine, { width: '42%' }]} />
          </View>
        ) : (
          <View style={styles.statusBlock}>
            <Text style={[styles.statusTitle, typography.label]}>
              {summary.status === 'error' ? 'Could not load lessons' : 'No lessons available'}
            </Text>
            <Text style={[styles.statusCopy, typography.body]}>
              {summary.status === 'error'
                ? 'Check your connection and tap Retry to fetch your path.'
                : 'Check back later or refresh once lessons are published.'}
            </Text>
            {summary.status === 'error' && (
              <HomeButton
                onPress={withPressFeedback(onRetry)}
                accessibilityLabel="Retry"
                reducedMotion={reducedMotion}
                style={[styles.primary, styles.retry]}
              >
                <Text style={[styles.primaryLabel, typography.label]}>Retry</Text>
              </HomeButton>
            )}
          </View>
        )}
      </View>

      <HomeProgressArtwork
        width={panelWidth}
        fraction={summary.fraction}
        percent={summary.percent}
        progressDescription={`${summary.completedCount} of ${summary.totalNodes} lessons completed, ${summary.percent} percent`}
        status={summary.status}
        lessons={nodes}
        soundEnabled={soundEnabled}
        playLabel={playLabel}
        playAccessibilityLabel={summary.actionMode === 'sprint' ? `Start sprint: ${summary.currentTopic}` : playLabel}
        typography={typography}
        fontScale={fontScale}
        reducedMotion={reducedMotion}
        onPressSound={withPressFeedback(onToggleSound)}
        onPressPlay={pressPlay}
        onPressLessons={pressPath}
        onSelectLesson={onPressPath}
        onActivateLesson={onPreviewLesson}
        onPressChooseSprint={pressChooseSprint}
        onPressLeague={withPressFeedback(onPressLeague)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 42, overflow: 'hidden', backgroundColor: HOME_COLORS.cream },
  greetingBand: {
    backgroundColor: HOME_COLORS.coral,
    paddingHorizontal: 26,
    paddingTop: 26,
    paddingBottom: 12,
    gap: 14,
  },
  compactInsets: { paddingHorizontal: 20 },
  greetingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  greetingStack: { flexWrap: 'wrap' },
  greetingCopy: { flex: 1, minWidth: 0, gap: 3 },
  greeting: { color: HOME_COLORS.white, fontSize: 30, letterSpacing: -0.5 },
  date: { color: HOME_COLORS.ink, fontSize: 15 },
  iconsRow: { flexDirection: 'row', alignItems: 'center' },
  search: { width: 54, height: 54, borderRadius: 27, backgroundColor: HOME_COLORS.coralSoft },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: HOME_COLORS.avatarYellow,
    borderWidth: 3,
    borderColor: HOME_COLORS.coral,
    marginLeft: -6,
  },
  avatarInitial: { color: HOME_COLORS.ink, fontSize: 23 },
  ctaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  ctaRing: {
    borderRadius: 999,
    borderColor: 'rgba(26, 20, 17, 0.45)',
    borderWidth: 1,
    padding: 3,
    flexShrink: 1,
  },
  primary: {
    flexDirection: 'row',
    gap: 9,
    backgroundColor: HOME_COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 17,
    paddingVertical: 10,
  },
  primaryLabel: { color: HOME_COLORS.cream, fontSize: 16, flexShrink: 1 },
  link: { flexDirection: 'row', borderRadius: 18, gap: 5, flexShrink: 1 },
  linkLabel: { color: HOME_COLORS.ink, fontSize: 14, flexShrink: 1 },
  summaryEdge: {
    height: 38,
    backgroundColor: HOME_COLORS.coral,
    alignItems: 'center',
  },
  notchDash: {
    position: 'absolute',
    top: 2,
    width: 26,
    height: 5,
    borderRadius: 999,
    backgroundColor: HOME_COLORS.white,
  },
  summary: { paddingHorizontal: 26, paddingBottom: 15 },
  skillLabel: { color: HOME_COLORS.inkMuted, fontSize: 15, marginBottom: 2 },
  heading: { color: HOME_COLORS.ink, fontSize: 32, letterSpacing: -0.8, marginBottom: 16 },
  headingCompact: { fontSize: 28 },
  metricsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  metric: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 },
  metricInteractive: { justifyContent: 'flex-start', borderRadius: 14 },
  metricDisc: {
    width: 43,
    height: 43,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: HOME_COLORS.creamMuted,
  },
  metricText: { flex: 1, minWidth: 0, gap: 2 },
  metricLabel: { color: HOME_COLORS.ink, fontSize: 13 },
  metricValue: { fontSize: 16 },
  statusBlock: { gap: 7 },
  statusTitle: { fontSize: 17, color: HOME_COLORS.ink },
  statusCopy: { fontSize: 14, color: HOME_COLORS.inkMuted },
  placeholderLine: { borderRadius: 10, height: 14, backgroundColor: HOME_COLORS.creamMuted },
  retry: { alignSelf: 'flex-start' },
});
