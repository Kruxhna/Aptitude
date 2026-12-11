import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  Platform,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { PathNode, SkillCategory } from '../api';
import { PathStats } from '../stores/usePathStore';
import { SpriteAnimator } from './SpriteAnimator';
import haptics from '../services/haptics';

const SPRINTY_IDLE_SPRITE = require('../../assets/sprites/sprinty_idle_hover_sprite.png');

export const LEARNING_CARD_COLORS = {
  coral: '#ED6B85',
  cream: '#FDFCE8',
  creamMuted: '#EAE7CC',
  gold: '#F8B239',
  teal: '#438D80',
  deepTeal: '#20584F',
  ink: '#171C19',
  inkMuted: '#4A524D',
  trackDotted: 'rgba(253, 252, 232, 0.45)',
};

const UNAVAILABLE_NAMES = new Set(['gate aspirant', 'anonymous', 'user', 'guest']);

const SKILL_LABELS: Record<SkillCategory, string> = {
  SPATIAL: 'Spatial aptitude',
  QUANTITATIVE: 'Quantitative aptitude',
  VERBAL: 'Verbal aptitude',
  LOGICAL: 'Logical aptitude',
};

const COMPLETED_STATES = new Set(['COMPLETED', 'PERFECT', 'REVIEW']);

export type CardStatus = 'loading' | 'error' | 'empty' | 'ready';
export type CardActionMode = 'sprint' | 'review-path' | 'view-path' | 'none';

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
  onPressPath: () => void;
  onPressStats: () => void;
  onRetry: () => void;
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

// Semicircle gauge coordinates inside viewBox 0 0 360 166
const GAUGE_CX = 192;
const GAUGE_CY = 148;
const GAUGE_R = 64;

function buildGaugeGeometry(fraction: number) {
  const startX = GAUGE_CX - GAUGE_R;
  const startY = GAUGE_CY;
  const endX = GAUGE_CX + GAUGE_R;
  const endY = GAUGE_CY;
  const trackPath = `M ${startX} ${startY} A ${GAUGE_R} ${GAUGE_R} 0 0 1 ${endX} ${endY}`;

  if (fraction <= 0) {
    return { trackPath, progressPath: null, tipX: startX, tipY: startY };
  }

  const theta = Math.PI * (1 - fraction);
  const tipX = Number((GAUGE_CX + GAUGE_R * Math.cos(theta)).toFixed(2));
  const tipY = Number((GAUGE_CY - GAUGE_R * Math.sin(theta)).toFixed(2));
  const progressPath =
    fraction >= 1
      ? trackPath
      : `M ${startX} ${startY} A ${GAUGE_R} ${GAUGE_R} 0 0 1 ${tipX} ${tipY}`;

  return { trackPath, progressPath, tipX, tipY };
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
  date,
}: LearningProgressCardProps) {
  const { width, fontScale } = useWindowDimensions();
  const stackSummary = fontScale >= 1.3 || width < 340;

  const { greeting, initial } = useMemo(() => formatGreeting(displayName), [displayName]);
  const dateLabel = useMemo(() => formatLocalDateLabel(date), [date]);
  const summary = useMemo(
    () => deriveLearningProgress({ nodes, stats, lastFetchedAt, isLoading, error }),
    [nodes, stats, lastFetchedAt, isLoading, error]
  );

  const gauge = useMemo(() => buildGaugeGeometry(summary.fraction), [summary.fraction]);

  const handleSprintPress = () => {
    haptics.impactLight();
    onStartSprint(summary.currentNodeId || undefined);
  };

  const handlePathPress = () => {
    haptics.impactLight();
    onPressPath();
  };

  const handleStatsPress = () => {
    haptics.impactLight();
    onPressStats();
  };

  const handleRetryPress = () => {
    haptics.impactLight();
    onRetry();
  };

  return (
    <View style={styles.outerWrap}>
      <View style={styles.card}>
        {/* ─── 1. Coral Greeting Band ─── */}
        <View style={styles.greetingBand}>
          <View style={styles.greetingLeft}>
            <Text style={styles.greetingText}>{greeting}</Text>
            <Text style={styles.dateText}>{dateLabel}</Text>
          </View>
          <View
            style={styles.avatarCircle}
            accessible={false}
            accessibilityElementsHidden={true}
            importantForAccessibility="no-hide-descendants"
          >
            <Text style={styles.avatarInitial}>{initial}</Text>
          </View>
        </View>

        {/* ─── 2. Cream Summary Panel overlapping Coral ─── */}
        <View style={styles.summaryPanel}>
          <Text style={styles.skillLabel}>{summary.skillLabel}</Text>
          <Text style={styles.cardHeading}>Learning progress</Text>

          {summary.status === 'empty' ? (
            <View style={styles.emptyNotice}>
              <Text style={styles.emptyTitle}>No lessons available</Text>
              <Text style={styles.emptySub}>
                Check back later or refresh once lessons are published.
              </Text>
            </View>
          ) : summary.status === 'loading' ? (
            <View style={styles.placeholderWrap} accessible={true} accessibilityLabel="Loading learning progress">
              <View style={styles.placeholderLineWide} />
              <View style={styles.placeholderLineShort} />
            </View>
          ) : summary.status === 'error' ? (
            <View style={styles.emptyNotice}>
              <Text style={styles.emptyTitle}>Could not load lessons</Text>
              <Text style={styles.emptySub}>
                Check your connection and tap Retry to fetch your path.
              </Text>
            </View>
          ) : (
            <View style={[styles.metricsRow, stackSummary && styles.metricsRowStacked]}>
              <View style={[styles.topicCol, stackSummary && styles.fullWidthCol]}>
                <View style={styles.metaLabelRow}>
                  <View style={styles.metaIconDot}>
                    <Text style={styles.metaIconGlyph} accessibilityElementsHidden={true}>
                      ✦
                    </Text>
                  </View>
                  <Text style={styles.metaCaption}>Current topic</Text>
                </View>
                <Text style={styles.metaValue}>{summary.currentTopic}</Text>
              </View>

              <View style={[styles.countCol, stackSummary && styles.fullWidthCol]}>
                <View style={styles.metaLabelRow}>
                  <View style={styles.metaIconDot}>
                    <Text style={styles.metaIconGlyph} accessibilityElementsHidden={true}>
                      ▤
                    </Text>
                  </View>
                  <Text style={styles.metaCaption}>Lessons completed</Text>
                </View>
                <Text style={styles.metaValue}>
                  {summary.completedCount} of {summary.totalNodes}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* ─── 3 & 4. Gold Curve + Sprinty Portrait + Teal Curve & Gauge ─── */}
        <View style={styles.curvesStage}>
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
            <View style={styles.svgAspectBox}>
              <Svg
                width="100%"
                height="100%"
                viewBox="0 0 360 166"
                preserveAspectRatio="none"
                accessibilityElementsHidden={true}
                importantForAccessibility="no-hide-descendants"
              >
                {/* Sweeping Gold Band */}
                <Path
                  d="M 0 10 Q 120 44 240 16 Q 305 2 360 18 L 360 166 L 0 166 Z"
                  fill={LEARNING_CARD_COLORS.gold}
                />
                {/* Bottom Teal Curve */}
                <Path
                  d="M 0 94 Q 180 28 360 94 L 360 166 L 0 166 Z"
                  fill={LEARNING_CARD_COLORS.teal}
                />

                {/* Semicircle Progress Gauge (omitted on empty / loading / error) */}
                {summary.status === 'ready' && (
                  <>
                    <Path
                      testID="gauge-track-arc"
                      d={gauge.trackPath}
                      stroke={LEARNING_CARD_COLORS.trackDotted}
                      strokeWidth={6}
                      strokeDasharray="3 8"
                      strokeLinecap="round"
                      fill="none"
                    />
                    {gauge.progressPath && (
                      <Path
                        testID="gauge-progress-arc"
                        d={gauge.progressPath}
                        stroke={LEARNING_CARD_COLORS.cream}
                        strokeWidth={6}
                        strokeLinecap="round"
                        fill="none"
                      />
                    )}
                    {summary.fraction > 0 && (
                      <Circle
                        testID="gauge-tip-dot"
                        cx={gauge.tipX}
                        cy={gauge.tipY}
                        r={6.5}
                        fill={LEARNING_CARD_COLORS.ink}
                        stroke={LEARNING_CARD_COLORS.cream}
                        strokeWidth={2}
                      />
                    )}
                  </>
                )}
              </Svg>

              {/* Sprinty Circular Cream-Rimmed Portrait overlapping gold & teal curves */}
              <View
                style={styles.portraitWrap}
                pointerEvents="none"
                accessible={false}
                accessibilityElementsHidden={true}
                importantForAccessibility="no-hide-descendants"
              >
                <View style={styles.portraitCircle}>
                  <SpriteAnimator
                    source={SPRINTY_IDLE_SPRITE}
                    style={styles.portraitSprite}
                    frameCount={4}
                    fps={8}
                  />
                </View>
              </View>
            </View>

            {/* Centered Readable Percentage Pill on Deep Teal */}
            {summary.status === 'ready' && (
              <View style={styles.percentRow}>
                <View style={styles.percentPill}>
                  <Text style={styles.percentText}>{summary.percent}% complete</Text>
                </View>
              </View>
            )}
          </View>

          {/* ─── 5. Actions Bar on Teal Surface ─── */}
          <View style={styles.actionsBand}>
            {summary.status === 'error' ? (
              <Pressable
                onPress={handleRetryPress}
                style={({ pressed }) => [styles.primaryPillBtn, pressed && styles.pressedBtn]}
                accessibilityRole="button"
                accessibilityLabel="Retry"
              >
                <Text style={styles.primaryPillBtnText}>Retry</Text>
              </Pressable>
            ) : summary.status === 'loading' ? (
              <View style={styles.loadingActionSpacer} />
            ) : summary.status === 'empty' ? (
              <Pressable
                onPress={handleStatsPress}
                style={({ pressed }) => [styles.secondaryPillBtn, pressed && styles.pressedBtn]}
                accessibilityRole="button"
                accessibilityLabel="Stats"
              >
                <Text style={styles.secondaryPillText}>Stats</Text>
              </Pressable>
            ) : summary.actionMode === 'sprint' ? (
              <View
                testID="actions-row"
                style={[styles.actionsRow, stackSummary && styles.actionsRowWrapped]}
              >
                <Pressable
                  onPress={handlePathPress}
                  style={({ pressed }) => [styles.secondaryPillBtn, pressed && styles.pressedBtn]}
                  accessibilityRole="button"
                  accessibilityLabel="Open learning path"
                >
                  <Text style={styles.secondaryPillText}>Path</Text>
                </Pressable>

                <Pressable
                  onPress={handleSprintPress}
                  style={({ pressed }) => [styles.playColumnBtn, pressed && styles.pressedBtn]}
                  accessibilityRole="button"
                  accessibilityLabel={`Start sprint: ${summary.currentTopic}`}
                >
                  <View style={styles.playCircle}>
                    <Svg width={22} height={22} viewBox="0 0 24 24" accessibilityElementsHidden={true}>
                      <Path d="M8 5.5v13l10.5-6.5L8 5.5z" fill={LEARNING_CARD_COLORS.ink} />
                    </Svg>
                  </View>
                  <View style={styles.playLabelPill}>
                    <Text style={styles.playLabelText}>Start sprint</Text>
                  </View>
                </Pressable>

                <Pressable
                  onPress={handleStatsPress}
                  style={({ pressed }) => [styles.secondaryPillBtn, pressed && styles.pressedBtn]}
                  accessibilityRole="button"
                  accessibilityLabel="Open performance stats"
                >
                  <Text style={styles.secondaryPillText}>Stats</Text>
                </Pressable>
              </View>
            ) : (
              /* Map-only states: 15 of 15 (Review path) or partial without current node (View path) */
              <View style={styles.mapOnlyActionsRow}>
                <Pressable
                  onPress={handlePathPress}
                  style={({ pressed }) => [styles.primaryPillBtn, pressed && styles.pressedBtn]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    summary.actionMode === 'review-path' ? 'Review path' : 'View path'
                  }
                >
                  <Text style={styles.primaryPillBtnText}>
                    {summary.actionMode === 'review-path' ? 'Review path' : 'View path'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleStatsPress}
                  style={({ pressed }) => [styles.secondaryPillBtn, pressed && styles.pressedBtn]}
                  accessibilityRole="button"
                  accessibilityLabel="Open performance stats"
                >
                  <Text style={styles.secondaryPillText}>Stats</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const sansFont = Platform.select({
  ios: 'System',
  android: 'sans-serif',
  default: 'sans-serif',
});

const styles = StyleSheet.create({
  outerWrap: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 12,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: LEARNING_CARD_COLORS.cream,
    shadowColor: '#171C19',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
  },

  // ── 1. Coral Greeting Band ──
  greetingBand: {
    backgroundColor: LEARNING_CARD_COLORS.coral,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  greetingLeft: {
    flex: 1,
    minWidth: 0,
  },
  greetingText: {
    fontFamily: sansFont,
    fontSize: 18,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.ink,
    lineHeight: 24,
  },
  dateText: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '600',
    color: LEARNING_CARD_COLORS.ink,
    opacity: 0.85,
    marginTop: 2,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: LEARNING_CARD_COLORS.cream,
    borderWidth: 2,
    borderColor: LEARNING_CARD_COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontFamily: sansFont,
    fontSize: 18,
    fontWeight: '800',
    color: LEARNING_CARD_COLORS.ink,
  },

  // ── 2. Cream Summary Panel ──
  summaryPanel: {
    backgroundColor: LEARNING_CARD_COLORS.cream,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -20,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
  },
  skillLabel: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.inkMuted,
    marginBottom: 4,
  },
  cardHeading: {
    fontFamily: sansFont,
    fontSize: 28,
    fontWeight: '800',
    color: LEARNING_CARD_COLORS.ink,
    lineHeight: 34,
    marginBottom: 16,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  metricsRowStacked: {
    flexDirection: 'column',
  },
  topicCol: {
    flex: 2,
    minWidth: 0,
  },
  countCol: {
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
    gap: 6,
    marginBottom: 4,
  },
  metaIconDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: LEARNING_CARD_COLORS.creamMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaIconGlyph: {
    fontSize: 11,
    color: LEARNING_CARD_COLORS.ink,
    fontWeight: '700',
  },
  metaCaption: {
    fontFamily: sansFont,
    fontSize: 12,
    fontWeight: '600',
    color: LEARNING_CARD_COLORS.inkMuted,
    flexShrink: 1,
  },
  metaValue: {
    fontFamily: sansFont,
    fontSize: 16,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.ink,
    lineHeight: 22,
  },
  emptyNotice: {
    paddingVertical: 8,
  },
  emptyTitle: {
    fontFamily: sansFont,
    fontSize: 17,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.ink,
    marginBottom: 4,
  },
  emptySub: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '500',
    color: LEARNING_CARD_COLORS.inkMuted,
    lineHeight: 18,
  },
  placeholderWrap: {
    gap: 10,
    paddingVertical: 6,
  },
  placeholderLineWide: {
    height: 18,
    width: '72%',
    borderRadius: 9,
    backgroundColor: LEARNING_CARD_COLORS.creamMuted,
  },
  placeholderLineShort: {
    height: 14,
    width: '42%',
    borderRadius: 7,
    backgroundColor: LEARNING_CARD_COLORS.creamMuted,
  },

  // ── 3 & 4. Curves + Gauge + Sprinty Portrait ──
  curvesStage: {
    backgroundColor: LEARNING_CARD_COLORS.teal,
  },
  svgAspectBox: {
    width: '100%',
    aspectRatio: 360 / 166,
    backgroundColor: LEARNING_CARD_COLORS.cream,
    position: 'relative',
  },
  portraitWrap: {
    position: 'absolute',
    left: '4.5%',
    top: '8%',
  },
  portraitCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFF3C4',
    borderWidth: 3.5,
    borderColor: LEARNING_CARD_COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#171C19',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 4,
  },
  portraitSprite: {
    width: 50,
    height: 50,
  },
  percentRow: {
    alignItems: 'center',
    marginTop: -6,
    marginBottom: 14,
  },
  percentPill: {
    backgroundColor: LEARNING_CARD_COLORS.deepTeal,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
  },
  percentText: {
    fontFamily: sansFont,
    fontSize: 13,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.cream,
  },

  // ── 5. Actions Band ──
  actionsBand: {
    backgroundColor: LEARNING_CARD_COLORS.teal,
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 2,
    alignItems: 'center',
  },
  actionsRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  actionsRowWrapped: {
    justifyContent: 'center',
    rowGap: 12,
  },
  mapOnlyActionsRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    flexWrap: 'wrap',
  },
  playColumnBtn: {
    minWidth: 92,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  playCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: LEARNING_CARD_COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#171C19',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 5,
  },
  playLabelPill: {
    backgroundColor: LEARNING_CARD_COLORS.deepTeal,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  playLabelText: {
    fontFamily: sansFont,
    fontSize: 12,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.cream,
  },
  secondaryPillBtn: {
    minWidth: 68,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: LEARNING_CARD_COLORS.deepTeal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryPillText: {
    fontFamily: sansFont,
    fontSize: 14,
    fontWeight: '700',
    color: LEARNING_CARD_COLORS.cream,
  },
  primaryPillBtn: {
    minWidth: 132,
    minHeight: 48,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: LEARNING_CARD_COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPillBtnText: {
    fontFamily: sansFont,
    fontSize: 15,
    fontWeight: '800',
    color: LEARNING_CARD_COLORS.ink,
  },
  pressedBtn: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  loadingActionSpacer: {
    height: 48,
  },
});
