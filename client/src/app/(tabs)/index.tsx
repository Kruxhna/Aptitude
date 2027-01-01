import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  RefreshControl,
  LayoutChangeEvent,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { PathNode } from '../../api';
import { usePathStore } from '../../stores/usePathStore';
import { useUserStore } from '../../stores/useUserStore';
import { LearningProgressCard } from '../../components/LearningProgressCard';
import { LessonSearch } from '../../components/home/LessonSearch';
import { HOME_COLORS } from '../../components/home/homeTheme';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { PathCanvas, ROW_HEIGHT, TOP_PADDING } from '../../components/PathCanvas';
import { NodePreviewTooltip } from '../../components/NodePreviewTooltip';
import { useFeedback } from '../../services/FeedbackProvider';
import { useAccessibility } from '../../services/AccessibilityProvider';
import haptics from '../../services/haptics';

export function computePathScrollTarget(params: {
  nodes: PathNode[];
  canvasTopY: number;
  mapHeadingY: number;
  viewportHeight: number;
  rowHeight: number;
  topPadding: number;
  /** When provided (e.g. from lesson search), scroll to this node. */
  targetNodeId?: string | null;
}): number {
  const node = params.targetNodeId
    ? params.nodes.find((n) => n.id === params.targetNodeId) || null
    : params.nodes.find((n) => n.state === 'CURRENT') || null;

  if (!node) {
    return Math.max(0, params.mapHeadingY - 12);
  }
  const nodeCanvasY = node.position.y * params.rowHeight + params.topPadding;
  const nodeYInScroll = params.canvasTopY + nodeCanvasY;
  return Math.max(0, nodeYInScroll - params.viewportHeight / 2 + 36);
}

// ─── Default Fallback DAG Nodes for Instant Offline Load ─────────
const DEFAULT_PATH_NODES: PathNode[] = [
  {
    id: 'node-1',
    skill: 'QUANTITATIVE',
    topic: 'Algebra & Ratios',
    description: 'Master linear equations, proportions, and algebraic expressions.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1000,
    xpReward: 35,
    state: 'PERFECT',
    isBranch: false,
    position: { x: 0.5, y: 0 },
    accuracy: 1.0,
  },
  {
    id: 'node-2',
    skill: 'VERBAL',
    topic: 'Vocabulary & Synonyms',
    description: 'Build core word power, contextual antonyms, and verbal clarity.',
    questionCount: 5,
    estimatedMinutes: 3,
    eloRequirement: 1020,
    xpReward: 30,
    state: 'COMPLETED',
    isBranch: false,
    position: { x: 0.64, y: 1 },
    accuracy: 0.8,
  },
  {
    id: 'node-2-branch-spatial',
    skill: 'SPATIAL',
    topic: '2D Rotations & Mirrors',
    description: 'Visualize planar rotations, reflections, and mirror symmetry.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1050,
    xpReward: 40,
    state: 'CURRENT',
    isBranch: true,
    branchParentId: 'node-2',
    mergeTargetId: 'node-3',
    position: { x: 0.18, y: 1.8 },
  },
  {
    id: 'node-3',
    skill: 'LOGICAL',
    topic: 'Deductive Syllogisms',
    description: 'Analyze premises, Venn deductions, and valid conclusions.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1060,
    xpReward: 45,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.46, y: 2.6 },
  },
  {
    id: 'node-4',
    skill: 'QUANTITATIVE',
    topic: 'Percentages & Profit',
    description: 'Solve discounts, markup ratios, and compounded changes.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1080,
    xpReward: 35,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.36, y: 3.6 },
  },
  {
    id: 'node-4-branch-verbal',
    skill: 'VERBAL',
    topic: 'Grammar & Error Spotting',
    description: 'Sentence correction, subject-verb agreement, and prepositions.',
    questionCount: 5,
    estimatedMinutes: 3,
    eloRequirement: 1100,
    xpReward: 30,
    state: 'LOCKED',
    isBranch: true,
    branchParentId: 'node-4',
    mergeTargetId: 'node-5',
    position: { x: 0.82, y: 4.4 },
  },
  {
    id: 'node-5',
    skill: 'LOGICAL',
    topic: 'Blood Relations & Direction',
    description: 'Family tree puzzles, compass bearings, and distance vectors.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1120,
    xpReward: 40,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.50, y: 5.2 },
  },
  {
    id: 'node-6',
    skill: 'SPATIAL',
    topic: 'Paper Folding & Cutting',
    description: 'Transparent sheets, punched hole unfoldings, and pattern symmetry.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1140,
    xpReward: 40,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.64, y: 6.2 },
  },
  {
    id: 'node-6-branch-quant',
    skill: 'QUANTITATIVE',
    topic: 'Speed, Time & Distance',
    description: 'Relative speed, trains, circular tracks, and boat streams.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1160,
    xpReward: 50,
    state: 'LOCKED',
    isBranch: true,
    branchParentId: 'node-6',
    mergeTargetId: 'node-7',
    position: { x: 0.18, y: 7.0 },
  },
  {
    id: 'node-7',
    skill: 'VERBAL',
    topic: 'Reading Comprehension',
    description: 'Passage inference, central themes, and tone evaluation.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1180,
    xpReward: 45,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.50, y: 7.8 },
  },
  {
    id: 'node-8',
    skill: 'QUANTITATIVE',
    topic: 'Data Interpretation',
    description: 'Bar graphs, pie charts, tabular analysis, and trend forecasting.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1200,
    xpReward: 50,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.36, y: 8.8 },
  },
  {
    id: 'node-9',
    skill: 'LOGICAL',
    topic: 'Seating Arrangements',
    description: 'Circular tables, multi-variable constraints, and matrix grids.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1220,
    xpReward: 50,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.52, y: 9.8 },
  },
  {
    id: 'node-10',
    skill: 'SPATIAL',
    topic: '3D Cube & Block Projections',
    description: 'Orthographic projections, painted cubes, and isometric views.',
    questionCount: 5,
    estimatedMinutes: 4,
    eloRequirement: 1250,
    xpReward: 45,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.64, y: 10.8 },
  },
  {
    id: 'node-11',
    skill: 'QUANTITATIVE',
    topic: 'Probability & Combinatorics',
    description: 'Permutations, combinations, conditional probability, and Bayes.',
    questionCount: 5,
    estimatedMinutes: 5,
    eloRequirement: 1280,
    xpReward: 55,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.50, y: 11.8 },
  },
  {
    id: 'node-12',
    skill: 'QUANTITATIVE',
    topic: 'GATE Mastery Sprint',
    description: 'Grand comprehensive challenge across all 4 aptitude sections.',
    questionCount: 10,
    estimatedMinutes: 8,
    eloRequirement: 1300,
    xpReward: 100,
    state: 'LOCKED',
    isBranch: false,
    position: { x: 0.40, y: 12.8 },
  },
];

export default function HomeScreen() {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const scrollViewRef = useRef<ScrollView>(null);
  const canvasTopYRef = useRef<number>(0);
  const mapHeadingYRef = useRef<number>(0);
  const viewportHeightRef = useRef<number>(windowHeight);
  const contentOffsets = useRef({ layoutY: 0, pathY: 0 });

  // Granular atomic Zustand selectors
  const storeNodes = usePathStore((s) => s.nodes);
  const storeStats = usePathStore((s) => s.stats);
  const lastFetchedAt = usePathStore((s) => s.lastFetchedAt);
  const isPathLoading = usePathStore((s) => s.isLoading);
  const pathError = usePathStore((s) => s.error);
  const fetchPathTree = usePathStore((s) => s.fetchPathTree);

  const displayName = useUserStore((s) => s.displayName);
  const streakCount = useUserStore((s) => s.currentStreak);
  const totalXp = useUserStore((s) => s.totalXp);
  const currentLeague = useUserStore((s) => s.currentLeague);
  const userElo = useUserStore((s) => s.elo);
  const isPendingSync = useUserStore((s) => s.isPendingSync);
  const fetchUserProfile = useUserStore((s) => s.fetchUserProfile);

  const [refreshing, setRefreshing] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);

  // Tooltip State
  const [selectedNode, setSelectedNode] = useState<PathNode | null>(null);
  const [anchorLayout, setAnchorLayout] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    pageX: number;
    pageY: number;
  } | null>(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);

  const { preferences, setSoundEnabled, feedback } = useFeedback();
  const { fontFamily, isReducedMotionActive: reducedMotion } = useAccessibility();
  const typography = useHomeTypography(fontFamily);
  const soundEnabled = preferences.soundEnabled;
  const availableWidth = Math.min(1160, windowWidth - (windowWidth >= 920 ? 48 : 24));
  const wide = availableWidth >= 820;
  const panelWidth = wide ? Math.round(availableWidth * 0.44) : Math.min(520, availableWidth);
  const pathWidth = wide ? availableWidth - panelWidth - 24 : panelWidth;
  const wrapStats = pathWidth < 348 || fontScale >= 1.3;
  const rowHeight = ROW_HEIGHT * Math.max(1, (fontScale + 1) / 2);

  useEffect(() => {
    fetchPathTree().catch(() => {});
    fetchUserProfile().catch(() => {});
  }, [fetchPathTree, fetchUserProfile]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    haptics.impactLight();
    await Promise.all([
      fetchPathTree(true).catch(() => {}),
      fetchUserProfile().catch(() => {}),
    ]);
    setRefreshing(false);
  }, [fetchPathTree, fetchUserProfile]);

  const mapNodes =
    storeNodes.length > 0
      ? storeNodes
      : lastFetchedAt !== null
      ? []
      : DEFAULT_PATH_NODES;

  const scrollToNode = useCallback(
    (targetNodeId?: string | null) => {
      const pathOrigin = contentOffsets.current.layoutY + contentOffsets.current.pathY;
      const targetY = computePathScrollTarget({
        nodes: mapNodes,
        canvasTopY: pathOrigin + canvasTopYRef.current,
        mapHeadingY: pathOrigin + mapHeadingYRef.current,
        viewportHeight: viewportHeightRef.current || windowHeight,
        rowHeight,
        topPadding: TOP_PADDING,
        targetNodeId,
      });
      scrollViewRef.current?.scrollTo({ y: targetY, animated: !reducedMotion });
    },
    [mapNodes, windowHeight, rowHeight, reducedMotion]
  );

  const handleNodePress = useCallback(
    (
      node: PathNode,
      layout: { x: number; y: number; width: number; height: number; pageX: number; pageY: number }
    ) => {
      setSelectedNode(node);
      setAnchorLayout(layout);
      setTooltipVisible(true);
    },
    []
  );

  const navigateToSprint = useCallback(
    (nodeId?: string, mode: 'learn' | 'test' = 'test', questionCount?: number) => {
      setTooltipVisible(false);
      const type =
        questionCount === 5
          ? 'quick'
          : questionCount === 15
          ? 'deep'
          : 'standard';
      router.push({
        pathname: '/sprint/[type]',
        params: nodeId ? { type, mode, nodeId } : { type, mode },
      } as any);
    },
    [router]
  );

  const handleStartSprintFromCard = useCallback(
    (nodeId?: string) => {
      feedback.haptics?.mediumTap?.();
      feedback.audio?.sprintStart?.();
      const target = nodeId ? storeNodes.find((n) => n.id === nodeId) : null;
      if (target && target.playable === false) {
        navigateToSprint(undefined, 'test');
        return;
      }
      navigateToSprint(nodeId, 'test', target?.questionCount);
    },
    [feedback, navigateToSprint, storeNodes]
  );

  const handleTooltipStartSprint = useCallback(
    (node: PathNode, mode?: 'learn' | 'test', questionCount?: number) => {
      if (node.playable === false) {
        navigateToSprint(undefined, mode ?? 'test', questionCount);
        return;
      }
      navigateToSprint(node.id, mode ?? 'test', questionCount);
    },
    [navigateToSprint]
  );

  const handlePressPath = useCallback(
    (nodeId?: string) => {
      scrollToNode(nodeId);
    },
    [scrollToNode]
  );

  const handlePreviewLesson = useCallback(
    (node: PathNode) => {
      setSearchVisible(false);
      setSelectedNode(node);
      setAnchorLayout(null);
      setTooltipVisible(true);
      scrollToNode(node.id);
    },
    [scrollToNode]
  );

  const handlePressStats = useCallback(() => {
    router.push('/(tabs)/dashboard' as any);
  }, [router]);

  const handleChooseSprint = useCallback(() => {
    router.push('/(tabs)/sprint' as any);
  }, [router]);

  const handlePressLeague = useCallback(() => {
    router.push('/(tabs)/leaderboard');
  }, [router]);

  const handleAvatar = useCallback(() => {
    router.push('/wardrobe' as any);
  }, [router]);

  const handleToggleSound = useCallback(() => {
    const next = !soundEnabled;
    setSoundEnabled(next).catch(() => {});
    feedback.announce(next ? 'Sound effects on' : 'Sound effects off');
  }, [soundEnabled, setSoundEnabled, feedback]);

  const handleRetryPath = useCallback(() => {
    fetchPathTree(true).catch(() => {});
  }, [fetchPathTree]);

  const handleScrollLayout = (e: LayoutChangeEvent) => {
    viewportHeightRef.current = e.nativeEvent.layout.height;
  };

  const handleMapHeaderLayout = (e: LayoutChangeEvent) => {
    mapHeadingYRef.current = e.nativeEvent.layout.y;
  };

  const handleCanvasLayout = (e: LayoutChangeEvent) => {
    canvasTopYRef.current = e.nativeEvent.layout.y;
  };

  const avgElo = Math.round(
    ((userElo.verbal || 1000) +
      (userElo.quantitative || 1000) +
      (userElo.logical || 1000) +
      (userElo.spatial || 1000)) /
      4
  );

  const pathStats = [
    { icon: '🔥', label: 'Streak', value: streakCount, fill: HOME_COLORS.coralSoft },
    { icon: '⚡', label: 'XP', value: totalXp.toLocaleString(), fill: HOME_COLORS.amberSoft },
    { icon: '🎯', label: 'Elo', value: avgElo, fill: HOME_COLORS.tealSoft },
    { icon: '🏆', label: 'League', value: currentLeague || 'Bronze', fill: HOME_COLORS.creamMuted },
  ];

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      {isPendingSync && (
        <View style={styles.syncBanner}>
          <Text style={[styles.syncBannerText, typography.label]}>
            ☁️ Pending offline sync — will update when back online
          </Text>
        </View>
      )}

      <ScrollView
        ref={scrollViewRef}
        onLayout={handleScrollLayout}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={HOME_COLORS.deepTeal} />
        }
      >
        <View
          testID="home-layout"
          onLayout={({ nativeEvent }) => { contentOffsets.current.layoutY = nativeEvent.layout.y; }}
          style={[
            styles.pageLayout,
            wide && styles.desktopLayout,
            { width: wide ? availableWidth : panelWidth },
          ]}
        >
          <LearningProgressCard
            displayName={displayName}
            width={panelWidth}
            typography={typography}
            reducedMotion={reducedMotion}
            nodes={storeNodes}
            stats={storeStats}
            lastFetchedAt={lastFetchedAt}
            isLoading={isPathLoading}
            error={pathError}
            soundEnabled={soundEnabled}
            onStartSprint={handleStartSprintFromCard}
            onPressPath={handlePressPath}
            onPreviewLesson={handlePreviewLesson}
            onPressStats={handlePressStats}
            onRetry={handleRetryPath}
            onPressSearch={() => setSearchVisible(true)}
            onPressAvatar={handleAvatar}
            onPressChooseSprint={handleChooseSprint}
            onPressLeague={handlePressLeague}
            onToggleSound={handleToggleSound}
          />

          <View
            testID="learning-path-panel"
            onLayout={({ nativeEvent }) => { contentOffsets.current.pathY = nativeEvent.layout.y; }}
            style={[styles.pathPanel, { width: pathWidth }]}
          >
            <View
              testID="path-header"
              onLayout={handleMapHeaderLayout}
              style={styles.pathHeader}
            >
              <Text accessibilityRole="header" style={[styles.sectionHeading, typography.heading]}>Learning path</Text>
              <Pressable
                onPress={() => router.push('/review' as any)}
                accessibilityRole="button"
                accessibilityLabel="Open review queue"
                testID="home-review-btn"
                style={styles.reviewLinkBtn}
              >
                <Text style={[styles.reviewLinkText, typography.label]}>Review</Text>
              </Pressable>
            </View>
            <View testID="stats-row" style={styles.statsRow}>
              {pathStats.map(({ icon, label, value, fill }) => (
                <View
                  key={label}
                  accessible
                  accessibilityLabel={`${label}, ${value}`}
                  style={[styles.stat, { backgroundColor: fill }, wrapStats && styles.statWrapped]}
                >
                  <Text style={styles.statEmoji} aria-hidden>{icon}</Text>
                  <Text style={[styles.statValue, typography.heading]}>{value}</Text>
                  <Text style={[styles.statLabel, typography.body]}>{label}</Text>
                </View>
              ))}
            </View>
            {mapNodes.length > 0 && (
              <View testID="path-canvas-wrapper" onLayout={handleCanvasLayout}>
                <PathCanvas
                  nodes={mapNodes}
                  onNodePress={handleNodePress}
                  width={pathWidth}
                  rowHeight={rowHeight}
                  typography={typography}
                  reducedMotion={reducedMotion}
                />
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {/* ─── Floating Anchored Node Preview Tooltip ─── */}
      <NodePreviewTooltip
        node={selectedNode}
        anchorLayout={anchorLayout}
        visible={tooltipVisible}
        onDismiss={() => setTooltipVisible(false)}
        onStartSprint={handleTooltipStartSprint}
        typography={typography}
        reducedMotion={reducedMotion}
      />

      {/* ─── Local lesson search sheet ─── */}
      <LessonSearch
        visible={searchVisible}
        nodes={mapNodes}
        onClose={() => setSearchVisible(false)}
        onSelect={handlePreviewLesson}
        typography={typography}
        reducedMotion={reducedMotion}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: HOME_COLORS.surround },
  syncBanner: {
    backgroundColor: HOME_COLORS.amberSoft,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  syncBannerText: { color: HOME_COLORS.ink, fontSize: 13, textAlign: 'center' },
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 116,
    alignItems: 'center',
    flexGrow: 1,
  },
  pageLayout: { gap: 16 },
  desktopLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: 24, marginTop: 12 },
  pathPanel: {
    backgroundColor: HOME_COLORS.cream,
    borderRadius: 36,
    paddingTop: 24,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  pathHeader: {
    paddingHorizontal: 22,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewLinkBtn: {
    backgroundColor: HOME_COLORS.tealSoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  reviewLinkText: { color: HOME_COLORS.deepTeal, fontSize: 13 },
  sectionHeading: { color: HOME_COLORS.ink, fontSize: 32, letterSpacing: -0.6 },
  statsRow: {
    flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: 18, gap: 7, marginBottom: 10,
  },
  stat: {
    flexBasis: 0,
    flexGrow: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 9,
    borderRadius: 18,
    gap: 1,
  },
  statWrapped: { flexBasis: '46%' },
  statEmoji: { fontSize: 17 },
  statValue: { color: HOME_COLORS.ink, fontSize: 18, textAlign: 'center' },
  statLabel: { color: HOME_COLORS.inkMuted, fontSize: 12, textAlign: 'center' },
});
