/**
 * LearningProgressCard.tsx
 * The tall rounded Home panel: coral greeting, cream progress summary and the
 * amber/teal sprint artwork with its gauge and controls.
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  Platform,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PathNode, SkillCategory } from '../api';
import { PathStats } from '../stores/usePathStore';
import { useAccessibility } from '../services/AccessibilityProvider';
import haptics from '../services/haptics';
import { HomeProgressArtwork } from './home/HomeProgressArtwork';
import { HOME_COLORS, CardStatus, CardActionMode } from './home/homeTheme';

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
  nodes: PathNode[];
  stats: PathStats | null;
  lastFetchedAt: number | null;
  isLoading: boolean;
  error: string | null;
  onStartSprint: (nodeId?: string) => void;
  onPressPath: (nodeId?: string) => void;
  onPressStats: () => void;
  onRetry: () => void;
  onPressSearch: () => void;
  onPressAvatar: () => void;
  onPressChooseSprint: () => void;
  onToggleSound: () => void;
  soundEnabled: boolean;
  date?: Date;
}

export function formatGreeting(displayName?: string | null): { greeting: string; initial: string } {
  const trimmed = typeof displayName === 'string' ? displayName.trim() : '';
  if (!trimmed || UNAVAILABLE_NAMES.has(trimmed.toLowerCase())) {
    return { greeting: 'Hi there', initial: 'G' };
  }
  return {
    greeting: `Hi, ${trimmed}`,
    initial: trimmed.charAt(0).toUpperCase(),
  };
}

export function formatLocalDateLabel(date: Date = new Date()): string {
  try {
    return date.toLocaleDateString(undefined, {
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

const sansFont = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'sans-serif',
});

interface IconCircleButtonProps {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
  style?: any;
}

function IconCircleButton({ label, onPress, children, style }: IconCircleButtonProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconCircle,
        style,
        focused && styles.iconFocused,
        pressed && styles.pressedBtn,
      ]}
    >
      {children}
    </Pressable>
  );
}

export function LearningProgressCard({
  displayName,
  nodes,
  stats,
  lastFetchedAt,
  isLoading,
  error,
  onStartSprint,
  onPressPath,
  onPressStats,
  onRetry,
  onPressSearch,
  onPressAvatar,
  onPressChooseSprint,
  onToggleSound,
  soundEnabled,
  date,
}: LearningProgressCardProps) {
  const { width: windowWidth, fontScale } = useWindowDimensions();

  let accessibilityFont: string | undefined;
  try {
    accessibilityFont = useAccessibility().fontFamily;
  } catch {
    // Card can render outside AccessibilityProvider (e.g. in unit tests).
  }
  const fontFamily = accessibilityFont || sansFont;

  const panelWidth = Math.max(240, Math.min(440, windowWidth - 32));
  const stackSummary = fontScale >= 1.3 || windowWidth < 340;
  const compact = panelWidth < 360;

  const { greeting, initial } = useMemo(() => formatGreeting(displayName), [displayName]);
  const dateLabel = useMemo(() => formatLocalDateLabel(date), [date]);
  const summary = useMemo(
    () => deriveLearningProgress({ nodes, stats, lastFetchedAt, isLoading, error }),
    [nodes, stats, lastFetchedAt, isLoading, error]
  );

  const playLabel =
    summary.actionMode === 'sprint'
      ? 'Start sprint'
      : summary.actionMode === 'review-path'
      ? 'Review path'
      : summary.actionMode === 'view-path'
      ? 'View path'
      : 'Choose a lesson';
  const playAccessibilityLabel =
    summary.actionMode === 'sprint' ? `Start sprint: ${summary.currentTopic}` : playLabel;

  const handleSprintPress = () => {
    haptics.impactLight();
    if (summary.actionMode === 'sprint') {
      onStartSprint(summary.currentNodeId || undefined);
    } else {
      onPressPath(summary.currentNodeId || undefined);
    }
  };

  const handlePathPress = () => {
    haptics.impactLight();
    onPressPath(summary.currentNodeId || undefined);
  };

  const handleStatsPress = () => {
    haptics.impactLight();
    onPressStats();
  };

  const handleRetryPress = () => {
    haptics.impactLight();
    onRetry();
  };

  const handleSoundPress = () => {
    haptics.impactLight();
    onToggleSound();
  };

  const handleSearchPress = () => {
    haptics.impactLight();
    onPressSearch();
  };

  const handleAvatarPress = () => {
    haptics.impactLight();
    onPressAvatar();
  };

  const handleChooseSprintPress = () => {
    haptics.impactLight();
    onPressChooseSprint();
  };

  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        {/* ─── 1. Coral Greeting Band ─── */}
        <View style={styles.greetingBand}>
          <View style={styles.greetingRow}>
            <View style={styles.greetingLeft}>
              <Text style={[styles.greetingText, fontFamily ? { fontFamily } : undefined]}>
                {greeting}
              </Text>
              <Text style={[styles.dateText, fontFamily ? { fontFamily } : undefined]}>
                {dateLabel}
              </Text>
            </View>

            <View style={styles.iconsRow}>
              <IconCircleButton
                label="Search lessons"
                onPress={handleSearchPress}
                style={styles.searchCircle}
              >
                <Svg width={22} height={22} viewBox="0 0 24 24" accessibilityElementsHidden={true}>
                  <Path
                    d="M 10.5 4 A 6.5 6.5 0 1 0 10.5 17 A 6.5 6.5 0 1 0 10.5 4 M 15.5 15.5 L 21 21"
                    stroke={HOME_COLORS.cream}
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    fill="none"
                  />
                </Svg>
              </IconCircleButton>
              <IconCircleButton label="Open account preferences" onPress={handleAvatarPress}>
                <Text style={[styles.avatarInitial, fontFamily ? { fontFamily } : undefined]}>
                  {initial}
                </Text>
              </IconCircleButton>
            </View>
          </View>

          <View style={[styles.ctaRow, stackSummary && styles.ctaRowStacked]}>
            <Pressable
              onPress={handleChooseSprintPress}
              accessibilityRole="button"
              accessibilityLabel="Choose sprint"
              style={({ pressed }) => [
                styles.chooseSprintPill,
                pressed && styles.pressedBtn,
              ]}
            >
              <Text style={[styles.chooseSprintText, fontFamily ? { fontFamily } : undefined]}>
                Choose sprint
              </Text>
            </Pressable>

            <Pressable
              onPress={handleStatsPress}
              accessibilityRole="button"
              accessibilityLabel="View stats"
              style={({ pressed }) => [styles.viewStatsButton, pressed && styles.pressedBtn]}
            >
              <Text style={[styles.viewStatsText, fontFamily ? { fontFamily } : undefined]}>
                View stats
              </Text>
              <Text style={styles.arrowGlyph} accessibilityElementsHidden={true}>
                ↗
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ─── 2. Cream Summary Panel with center notch ─── */}
        <View style={[styles.summaryPanel, compact && styles.summaryPanelCompact]}>
          <View style={styles.notch} pointerEvents="none" accessible={false}>
            <View style={styles.notchDash} />
          </View>

          <Text style={[styles.skillLabel, fontFamily ? { fontFamily } : undefined]}>
            {summary.skillLabel}
          </Text>
          <Text style={[styles.cardHeading, fontFamily ? { fontFamily } : undefined]}>
            Learning progress
          </Text>

          {summary.status === 'empty' ? (
            <View style={styles.emptyNotice}>
              <Text style={[styles.emptyTitle, fontFamily ? { fontFamily } : undefined]}>
                No lessons available
              </Text>
              <Text style={[styles.emptySub, fontFamily ? { fontFamily } : undefined]}>
                Check back later or refresh once lessons are published.
              </Text>
            </View>
          ) : summary.status === 'loading' ? (
            <View
              style={styles.placeholderWrap}
              accessible={true}
              accessibilityLabel="Loading learning progress"
            >
              <View style={styles.placeholderLineWide} />
              <View style={styles.placeholderLineShort} />
            </View>
          ) : summary.status === 'error' ? (
            <View style={styles.emptyNotice}>
              <Text style={[styles.emptyTitle, fontFamily ? { fontFamily } : undefined]}>
                Could not load lessons
              </Text>
              <Text style={[styles.emptySub, fontFamily ? { fontFamily } : undefined]}>
                Check your connection and tap Retry to fetch your path.
              </Text>
              <Pressable
                onPress={handleRetryPress}
                accessibilityRole="button"
                accessibilityLabel="Retry"
                style={({ pressed }) => [styles.retryPill, pressed && styles.pressedBtn]}
              >
                <Text style={[styles.retryText, fontFamily ? { fontFamily } : undefined]}>
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : (
            <View
              style={[styles.metricsRow, stackSummary && styles.metricsRowStacked]}
            >
              <View style={[styles.metricCol, stackSummary && styles.fullWidthCol]}>
                <View style={styles.metaLabelRow}>
                  <View style={styles.metaIconDot}>
                    <Text style={styles.metaIconGlyph} accessibilityElementsHidden={true}>
                      ✦
                    </Text>
                  </View>
                  <Text
                    style={[styles.metaCaption, fontFamily ? { fontFamily } : undefined]}
                  >
                    Current activity
                  </Text>
                </View>
                <Text
                  style={[styles.metaValue, fontFamily ? { fontFamily } : undefined]}
                  numberOfLines={stackSummary ? undefined : 2}
                >
                  {summary.currentTopic}
                </Text>
              </View>

              <View style={[styles.metricColCount, stackSummary && styles.fullWidthCol]}>
                <View style={styles.metaLabelRow}>
                  <View style={styles.metaIconDot}>
                    <Text style={styles.metaIconGlyph} accessibilityElementsHidden={true}>
                      ▤
                    </Text>
                  </View>
                  <Text
                    style={[styles.metaCaption, fontFamily ? { fontFamily } : undefined]}
                  >
                    Lessons completed
                  </Text>
                </View>
                <Text style={[styles.metaValue, fontFamily ? { fontFamily } : undefined]}>
                  {summary.completedCount} of {summary.totalNodes}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* ─── 3 & 4. Artwork, gauge and sprint launcher ─── */}
        <View
          accessible={summary.status === 'ready'}
          accessibilityRole={summary.status === 'ready' ? 'progressbar' : undefined}
          accessibilityLabel={summary.status === 'ready' ? 'Learning progress' : undefined}
          accessibilityValue={
            summary.status === 'ready'
              ? {
                  min: 0,
                  max: 100,
                  now: summary.percent,
                  text: `${summary.completedCount} of ${summary.totalNodes} lessons completed, ${summary.percent} percent`,
                }
              : undefined
          }
        >
          <HomeProgressArtwork
            width={panelWidth}
            fraction={summary.fraction}
            percent={summary.percent}
            status={summary.status}
            soundEnabled={soundEnabled}
            playLabel={playLabel}
            playAccessibilityLabel={playAccessibilityLabel}
            fontFamily={fontFamily}
            onPressSound={handleSoundPress}
            onPressPlay={handleSprintPress}
            onPressLessons={handlePathPress}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 8,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 30,
    overflow: 'hidden',
    backgroundColor: HOME_COLORS.cream,
    shadowColor: HOME_COLORS.ink,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 8,
  },

  // ── 1. Coral Greeting Band ──
  greetingBand: {
    backgroundColor: HOME_COLORS.coral,
    paddingHorizontal: 32,
    paddingTop: 26,
    paddingBottom: 56,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  greetingLeft: {
    flex: 1,
    minWidth: 0,
  },
  greetingText: {
    fontFamily: sansFont,
    fontSize: 24,
    fontWeight: '800',
    color: HOME_COLORS.ink,
    lineHeight: 31,
  },
  dateText: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '600',
    color: HOME_COLORS.ink,
    opacity: 0.9,
    marginTop: 3,
  },
  iconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: HOME_COLORS.cream,
    borderWidth: 2,
    borderColor: HOME_COLORS.ink,
  },
  searchCircle: {
    backgroundColor: 'rgba(253, 252, 233, 0.55)',
    marginRight: -10,
  },
  iconFocused: {
    borderColor: HOME_COLORS.white,
    borderWidth: 3,
  },
  avatarInitial: {
    fontFamily: sansFont,
    fontSize: 19,
    fontWeight: '900',
    color: HOME_COLORS.ink,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    marginTop: 26,
  },
  ctaRowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 6,
  },
  chooseSprintPill: {
    minHeight: 48,
    minWidth: 180,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: HOME_COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooseSprintText: {
    fontFamily: sansFont,
    fontSize: 17,
    fontWeight: '800',
    color: HOME_COLORS.cream,
  },
  viewStatsButton: {
    minHeight: 48,
    minWidth: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
  },
  viewStatsText: {
    fontFamily: sansFont,
    fontSize: 16,
    fontWeight: '800',
    color: HOME_COLORS.ink,
  },
  arrowGlyph: {
    fontSize: 20,
    fontWeight: '800',
    color: HOME_COLORS.ink,
  },

  // ── 2. Cream Summary Panel ──
  summaryPanel: {
    backgroundColor: HOME_COLORS.cream,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    marginTop: -28,
    paddingHorizontal: 32,
    paddingTop: 30,
    paddingBottom: 22,
  },
  summaryPanelCompact: {
    paddingHorizontal: 24,
  },
  notch: {
    position: 'absolute',
    top: -9,
    left: '50%',
    marginLeft: -26,
    width: 52,
    height: 18,
    borderRadius: 12,
    backgroundColor: HOME_COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notchDash: {
    width: 20,
    height: 3,
    borderRadius: 2,
    backgroundColor: HOME_COLORS.white,
  },
  skillLabel: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '700',
    color: HOME_COLORS.inkMuted,
    marginBottom: 4,
  },
  cardHeading: {
    fontFamily: sansFont,
    fontSize: 37,
    fontWeight: '900',
    color: HOME_COLORS.ink,
    lineHeight: 42,
    marginBottom: 14,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  metricsRowStacked: {
    flexDirection: 'column',
    gap: 12,
  },
  metricCol: {
    flex: 2,
    minWidth: 0,
  },
  metricColCount: {
    flex: 1,
    minWidth: 0,
  },
  fullWidthCol: {
    flex: 0,
    width: '100%',
  },
  metaLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 5,
  },
  metaIconDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: HOME_COLORS.creamMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaIconGlyph: {
    fontSize: 13,
    color: HOME_COLORS.ink,
    fontWeight: '800',
  },
  metaCaption: {
    fontFamily: sansFont,
    fontSize: 14,
    fontWeight: '700',
    color: HOME_COLORS.inkMuted,
    flexShrink: 1,
  },
  metaValue: {
    fontFamily: sansFont,
    fontSize: 18,
    fontWeight: '800',
    color: HOME_COLORS.ink,
    lineHeight: 24,
  },
  emptyNotice: {
    paddingVertical: 4,
  },
  emptyTitle: {
    fontFamily: sansFont,
    fontSize: 18,
    fontWeight: '800',
    color: HOME_COLORS.ink,
    marginBottom: 4,
  },
  emptySub: {
    fontFamily: sansFont,
    fontSize: 14,
    fontWeight: '600',
    color: HOME_COLORS.inkMuted,
    lineHeight: 20,
  },
  placeholderWrap: {
    gap: 10,
    paddingVertical: 6,
  },
  placeholderLineWide: {
    height: 18,
    width: '72%',
    borderRadius: 9,
    backgroundColor: HOME_COLORS.creamMuted,
  },
  placeholderLineShort: {
    height: 14,
    width: '42%',
    borderRadius: 7,
    backgroundColor: HOME_COLORS.creamMuted,
  },
  retryPill: {
    minHeight: 48,
    minWidth: 120,
    alignSelf: 'flex-start',
    marginTop: 12,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: HOME_COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '800',
    color: HOME_COLORS.cream,
  },
  pressedBtn: {
    opacity: 0.85,
  },
});
