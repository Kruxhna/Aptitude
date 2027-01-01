import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { svgHiddenProps } from '../../components/svgHiddenProps';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import {
  api,
  type HistoryResponse,
  type PathNode,
  type ProgressResponse,
  type SprintMode,
} from '../../api';
import { useUserStore } from '../../stores/useUserStore';
import { usePathStore, type PathStats } from '../../stores/usePathStore';
import { useFeedback } from '../../services/FeedbackProvider';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { HomeButton } from '../../components/home/HomeButton';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { LessonSearch } from '../../components/home/LessonSearch';
import { NodePreviewTooltip } from '../../components/NodePreviewTooltip';
import { SprintPlanStatsRow } from '../../components/sprint/SprintPlanStatsRow';
import {
  buildSprintTrendSeries,
  SprintProgressSplineChart,
} from '../../components/sprint/SprintProgressSplineChart';
import {
  SprintConfigControls,
  SprintLauncherSheet,
  type SprintDurationType,
} from '../../components/sprint/SprintLauncherSheet';

const COMPLETED_STATES = new Set(['COMPLETED', 'PERFECT', 'REVIEW']);
const GENERIC_NAMES = new Set(['gate aspirant', 'anonymous', 'user', 'guest']);

export function getSprintGreetingFirstName(displayName?: string | null): string {
  const trimmed = typeof displayName === 'string' ? displayName.trim() : '';
  if (!trimmed || GENERIC_NAMES.has(trimmed.toLowerCase())) {
    return 'Aspirant';
  }
  return trimmed.split(/\s+/)[0];
}

export function deriveSprintPlanState(params: {
  nodes: PathNode[];
  stats: PathStats | null;
  progress: ProgressResponse | null;
}): {
  total: number;
  completed: number;
  upcoming: number;
  avgProgress: number;
  currentNode: PathNode | null;
  activeNodeId: string | null;
  activeTopic: string | null;
} {
  const { nodes, stats, progress } = params;
  const countedCompleted = nodes.filter((n) => COMPLETED_STATES.has(n.state)).length;
  const hasStatsTotal = typeof stats?.totalNodes === 'number' && stats.totalNodes > 0;
  const total = hasStatsTotal ? stats!.totalNodes : nodes.length;
  const completed = Math.max(
    0,
    hasStatsTotal && typeof stats?.completedCount === 'number' ? stats.completedCount : countedCompleted
  );
  const upcoming = Math.max(0, total - completed);

  const skillEntries = progress?.skills ? Object.values(progress.skills) : [];
  const validScores = skillEntries
    .map((s) => s?.score)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  let avgProgress = 0;
  if (validScores.length > 0) {
    avgProgress = Math.round(
      Math.max(0, Math.min(100, validScores.reduce((sum, val) => sum + val, 0) / validScores.length))
    );
  } else if (hasStatsTotal && typeof stats?.progressPercent === 'number') {
    avgProgress = Math.max(0, Math.min(100, Math.round(stats.progressPercent)));
  } else if (total > 0) {
    avgProgress = Math.max(0, Math.min(100, Math.round((completed / total) * 100)));
  }

  const available = nodes.filter(n=>n.state==='CURRENT' && !n.reason);
  const currentNode = available.find(n=>n.id===stats?.currentNodeId) || available[0] || null;
  const activeNodeId = currentNode?.id || stats?.currentNodeId || null;
  const activeTopic = currentNode?.topic || stats?.currentTopic || null;

  return {
    total,
    completed,
    upcoming,
    avgProgress,
    currentNode,
    activeNodeId,
    activeTopic,
  };
}

export default function SprintLauncherScreen() {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const scrollViewRef = useRef<ScrollView>(null);
  const launcherTopRef = useRef(0);

  const { feedback } = useFeedback();
  const { fontFamily, isReducedMotionActive: reducedMotion } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const displayName = useUserStore((s) => s.displayName);
  const fetchUserProfile = useUserStore((s) => s.fetchUserProfile);
  const pathNodes = usePathStore((s) => s.nodes);
  const pathStats = usePathStore((s) => s.stats);
  const fetchPathTree = usePathStore((s) => s.fetchPathTree);

  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [mode, setMode] = useState<SprintMode>('test');
  const [durationType, setDurationType] = useState<SprintDurationType>('standard');
  const [launcherSheetVisible, setLauncherSheetVisible] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);

  const [selectedNode, setSelectedNode] = useState<PathNode | null>(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);

  const loadAnalytics = useCallback(async (forceRefresh = false) => {
    const [, , progRes, histRes] = await Promise.allSettled([
      fetchPathTree(forceRefresh),
      fetchUserProfile(),
      api.getProgress(),
      api.getHistory(),
    ]);
    if (progRes.status === 'fulfilled' && progRes.value) {
      setProgress(progRes.value);
    }
    if (histRes.status === 'fulfilled' && histRes.value) {
      setHistory(histRes.value);
    }
  }, [fetchPathTree, fetchUserProfile]);

  useEffect(() => {
    loadAnalytics(false).catch(() => {});
  }, [loadAnalytics]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    feedback.haptics?.lightTap?.();
    await loadAnalytics(true).catch(() => {});
    setRefreshing(false);
  }, [feedback, loadAnalytics]);

  const derived = useMemo(
    () => deriveSprintPlanState({ nodes: pathNodes, stats: pathStats, progress }),
    [pathNodes, pathStats, progress]
  );

  const lengths = derived.currentNode?.availableCounts ?? pathStats?.mixedCounts;
  useEffect(()=>{
    const count=derived.currentNode?.questionCount ?? lengths?.[0];
    if (count) setDurationType(count===5?'quick':count===15?'deep':'standard');
  },[derived.activeNodeId,derived.currentNode?.questionCount,lengths?.[0]]);

  const trendSeries = useMemo(
    () => buildSprintTrendSeries(history, derived.avgProgress),
    [history, derived.avgProgress]
  );

  const firstName = useMemo(() => getSprintGreetingFirstName(displayName), [displayName]);
  const initial = firstName.charAt(0).toUpperCase();

  const dateLabel = useMemo(() => {
    try {
      return new Date().toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
      });
    } catch {
      return new Date().toDateString();
    }
  }, []);

  const launchSprint = useCallback(
    (type: SprintDurationType, sprintMode: SprintMode, nodeId?: string | null) => {
      feedback.haptics?.mediumTap?.();
      feedback.audio?.sprintStart?.();
      router.push({
        pathname: '/sprint/[type]',
        params: nodeId
          ? { type, mode: sprintMode, nodeId }
          : { type, mode: sprintMode },
      } as any);
    },
    [feedback, router]
  );

  const handleOpenPathPicker = useCallback(() => {
    feedback.haptics?.lightTap?.();
    setSearchVisible(true);
  }, [feedback]);

  const handleSelectSearchNode = useCallback(
    (node: PathNode) => {
      setSearchVisible(false);
      setSelectedNode(node);
      setTooltipVisible(true);
    },
    []
  );

  const handleTooltipStartSprint = useCallback(
    (node: PathNode, selectedMode?: SprintMode) => {
      if (!node.reason) launchSprint(node.questionCount===5?'quick':node.questionCount===15?'deep':'standard',selectedMode ?? mode,node.id);
    },
    [durationType, mode, launchSprint]
  );

  const handlePressKpi = useCallback(
    (card: 'total' | 'completed' | 'upcoming') => {
      feedback.haptics?.lightTap?.();
      if (card === 'completed') {
        router.push('/(tabs)/dashboard' as any);
      } else if (pathNodes.length > 0) {
        setSearchVisible(true);
      } else {
        scrollViewRef.current?.scrollTo({ y: launcherTopRef.current, animated: !reducedMotion });
      }
    },
    [feedback, pathNodes.length, reducedMotion, router]
  );

  const contentWidth = Math.min(520, Math.max(280, windowWidth - 32));

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView
        ref={scrollViewRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(116, bottom + 96) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={HOME_COLORS.sprintCoralCurve}
          />
        }
      >
        <View style={[styles.container, { width: contentWidth }]}>
          {/* Header Row */}
          <View style={styles.headerRow}>
            <View style={styles.greetingCol}>
              <Text style={[styles.greetingText, typography.label]}>
                Hi, {firstName} 👋
              </Text>
              <Text style={[styles.dateText, typography.body]}>{dateLabel}</Text>
            </View>

            <View style={styles.headerActions}>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={handleOpenPathPicker}
                accessibilityLabel="Browse path topics"
                testID="sprint-topics-btn"
                style={styles.sandCircleBtn}
              >
                <Svg width={20} height={20} viewBox="0 0 24 24" {...svgHiddenProps}>
                  <Path
                    d="M4 6h16M4 12h11M4 18h16"
                    stroke={HOME_COLORS.inkPrimary}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />
                </Svg>
              </HomeButton>

              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  router.push('/wardrobe' as any);
                }}
                accessibilityLabel="Open mascot wardrobe"
                testID="sprint-avatar-btn"
                style={styles.avatarCircle}
              >
                <Text style={[styles.avatarInitial, typography.heading]}>{initial}</Text>
                <View style={styles.avatarDot} pointerEvents="none" />
              </HomeButton>
            </View>
          </View>

          {/* Main Heading */}
          <Text accessibilityRole="header" style={[styles.pageTitle, typography.heading]}>
            Learning plan
          </Text>

          {/* 3-Card Bento KPI Trio */}
          <SprintPlanStatsRow
            total={derived.total}
            completed={derived.completed}
            upcoming={derived.upcoming}
            typography={typography}
            reducedMotion={reducedMotion}
            onPressCard={handlePressKpi}
          />

          {/* Hero Percentage & Launcher CTA */}
          <View style={styles.heroRow}>
            <View style={styles.heroMetric}>
              <Text style={[styles.heroPercent, typography.heading]} testID="sprint-hero-percent">
                {derived.avgProgress}%
              </Text>
              <Text style={[styles.heroCaption, typography.body]}>Skill estimate</Text>
            </View>

            <View style={styles.heroAction}>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  setLauncherSheetVisible(true);
                }}
                accessibilityLabel="Open sprint options"
                testID="sprint-hero-cta-circle"
                style={styles.heroLaunchCircle}
              >
                <Svg width={22} height={22} viewBox="0 0 24 24" {...svgHiddenProps}>
                  <Path
                    d="M14 4h6v6m0-6-9 9m-1-8H7c-2 0-3 1-3 3v9c0 2 1 3 3 3h9c2 0 3-1 3-3v-3"
                    fill="none"
                    stroke={HOME_COLORS.inkPrimary}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </HomeButton>
              <HomeButton
                reducedMotion={reducedMotion}
                onPress={() => {
                  feedback.haptics?.lightTap?.();
                  setLauncherSheetVisible(true);
                }}
                accessibilityLabel="Start sprint configurator"
                style={styles.heroLinkBtn}
              >
                <Text style={[styles.heroLinkText, typography.label]}>Start sprint</Text>
              </HomeButton>
            </View>
          </View>

          {/* Interactive SVG Spline Trend Chart */}
          <SprintProgressSplineChart
            series={trendSeries}
            width={contentWidth}
            typography={typography}
            reducedMotion={reducedMotion}
            onSelectPoint={(pt) => {
              feedback.haptics?.lightTap?.();
              feedback.announce?.(`${pt.label}: ${pt.value} percent`);
            }}
          />

          {/* Below-Fold Sprint Configuration */}
          <View
            onLayout={({ nativeEvent }) => {
              launcherTopRef.current = nativeEvent.layout.y;
            }}
            style={styles.launcherSection}
          >
            <Text style={[styles.sectionHeading, typography.heading]}>Configure sprint</Text>
            <SprintConfigControls
              mode={mode}
              durationType={durationType}
              availableCounts={lengths} activeTopic={derived.activeTopic}
              activeNodeId={derived.activeNodeId}
              typography={typography}
              reducedMotion={reducedMotion}
              onChangeMode={(nextMode) => {
                feedback.haptics?.lightTap?.();
                setMode(nextMode);
              }}
              onChangeDuration={(nextDuration) => {
                feedback.haptics?.lightTap?.();
                setDurationType(nextDuration);
              }}
              onLaunch={launchSprint}
              onOpenSkillPath={pathNodes.length > 0 ? handleOpenPathPicker : undefined}
            />
          </View>
        </View>
      </ScrollView>

      <SprintLauncherSheet
        visible={launcherSheetVisible}
        onClose={() => setLauncherSheetVisible(false)}
        mode={mode}
        durationType={durationType}
        availableCounts={lengths} activeTopic={derived.activeTopic}
        activeNodeId={derived.activeNodeId}
        typography={typography}
        reducedMotion={reducedMotion}
        onChangeMode={(nextMode) => {
          feedback.haptics?.lightTap?.();
          setMode(nextMode);
        }}
        onChangeDuration={(nextDuration) => {
          feedback.haptics?.lightTap?.();
          setDurationType(nextDuration);
        }}
        onLaunch={launchSprint}
        onOpenSkillPath={pathNodes.length > 0 ? handleOpenPathPicker : undefined}
      />

      <LessonSearch
        visible={searchVisible}
        nodes={pathNodes}
        onClose={() => setSearchVisible(false)}
        onSelect={handleSelectSearchNode}
        typography={typography}
        reducedMotion={reducedMotion}
      />

      <NodePreviewTooltip
        node={selectedNode}
        anchorLayout={null}
        visible={tooltipVisible}
        defaultMode={mode}
        onDismiss={() => setTooltipVisible(false)}
        onStartSprint={handleTooltipStartSprint}
        typography={typography}
        reducedMotion={reducedMotion}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: HOME_COLORS.sprintCanvas,
  },
  scrollContent: {
    paddingTop: 12,
    alignItems: 'center',
  },
  container: {
    gap: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  greetingCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  greetingText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 22,
  },
  dateText: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 14,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sandCircleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: HOME_COLORS.sprintBadgeSand,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: HOME_COLORS.avatarYellow,
    borderWidth: 2.5,
    borderColor: HOME_COLORS.white,
    marginLeft: -8,
  },
  avatarInitial: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 19,
  },
  avatarDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: HOME_COLORS.sprintCoralCurve,
    borderWidth: 2,
    borderColor: HOME_COLORS.sprintCanvas,
  },
  pageTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 32,
    letterSpacing: -0.8,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroMetric: {
    flex: 1,
    minWidth: 0,
  },
  heroPercent: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 64,
    lineHeight: 68,
    letterSpacing: -2.5,
  },
  heroCaption: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 15,
  },
  heroAction: {
    alignItems: 'flex-end',
    gap: 4,
  },
  heroLaunchCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: HOME_COLORS.sprintHeroBtn,
  },
  heroLinkBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 12,
  },
  heroLinkText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
    textDecorationLine: 'underline',
  },
  launcherSection: {
    paddingTop: 8,
    gap: 12,
  },
  sectionHeading: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 22,
    letterSpacing: -0.4,
  },
});
