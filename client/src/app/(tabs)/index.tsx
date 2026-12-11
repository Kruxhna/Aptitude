import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  useWindowDimensions,
  LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { PathNode } from '../../api';
import { usePathStore } from '../../stores/usePathStore';
import { useUserStore } from '../../stores/useUserStore';
import { colors } from '../../theme';
import { LearningProgressCard } from '../../components/LearningProgressCard';
import { PathCanvas, ROW_HEIGHT, TOP_PADDING } from '../../components/PathCanvas';
import { NodePreviewTooltip } from '../../components/NodePreviewTooltip';
import haptics from '../../services/haptics';

export function computePathScrollTarget(params: {
  nodes: PathNode[];
  canvasTopY: number;
  mapHeadingY: number;
  viewportHeight: number;
  rowHeight: number;
  topPadding: number;
}): number {
  const currentNode = params.nodes.find((n) => n.state === 'CURRENT');
  if (!currentNode) {
    return Math.max(0, params.mapHeadingY - 12);
  }
  const nodeCanvasY = currentNode.position.y * params.rowHeight + params.topPadding;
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
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const scrollViewRef = useRef<ScrollView>(null);
  const canvasTopYRef = useRef<number>(0);
  const mapHeadingYRef = useRef<number>(0);
  const viewportHeightRef = useRef<number>(windowHeight);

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
    (nodeId?: string) => {
      setTooltipVisible(false);
      router.push({
        pathname: '/sprint/[type]',
        params: nodeId ? { type: 'standard', nodeId } : { type: 'standard' },
      } as any);
    },
    [router]
  );

  const handleTooltipStartSprint = useCallback(
    (node: PathNode) => {
      navigateToSprint(node.id);
    },
    [navigateToSprint]
  );

  const handlePressPath = useCallback(() => {
    const targetY = computePathScrollTarget({
      nodes: mapNodes,
      canvasTopY: canvasTopYRef.current,
      mapHeadingY: mapHeadingYRef.current,
      viewportHeight: viewportHeightRef.current || windowHeight,
      rowHeight: ROW_HEIGHT,
      topPadding: TOP_PADDING,
    });
    scrollViewRef.current?.scrollTo({ y: targetY, animated: true });
  }, [mapNodes, windowHeight]);

  const handlePressStats = useCallback(() => {
    router.push('/(tabs)/dashboard' as any);
  }, [router]);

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

  return (
    <SafeAreaView style={styles.container}>
      {/* ─── Top Stat Header Bar (Duolingo Pill Bar) ─── */}
      <View style={styles.topBar}>
        <View style={styles.statPill}>
          <Text style={styles.statEmoji}>🔥</Text>
          <Text style={[styles.statNum, { color: '#FF9600' }]}>{streakCount}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statEmoji}>⚡</Text>
          <Text style={[styles.statNum, { color: '#FFC800' }]}>{totalXp.toLocaleString()}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statEmoji}>🎯</Text>
          <Text style={[styles.statNum, { color: '#1CB0F6' }]}>{avgElo}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statEmoji}>🏆</Text>
          <Text style={[styles.statNum, { color: '#CE82FF' }]}>
            {currentLeague || 'Bronze'}
          </Text>
        </View>
      </View>

      {/* Offline Pending Sync Banner */}
      {isPendingSync && (
        <View style={styles.syncBanner}>
          <Text style={styles.syncBannerText}>
            ☁️ Pending offline sync — will update when back online
          </Text>
        </View>
      )}

      {/* ─── Free-Scrolling Container (Card + Learning Path Map) ─── */}
      <ScrollView
        ref={scrollViewRef}
        onLayout={handleScrollLayout}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* ─── Top Learning Progress Card ─── */}
        <LearningProgressCard
          displayName={displayName}
          nodes={storeNodes}
          stats={storeStats}
          lastFetchedAt={lastFetchedAt}
          isLoading={isPathLoading}
          error={pathError}
          onStartSprint={navigateToSprint}
          onPressPath={handlePressPath}
          onPressStats={handlePressStats}
          onRetry={handleRetryPath}
        />

        {/* ─── Section Header ─── */}
        <View
          testID="path-header"
          onLayout={handleMapHeaderLayout}
          style={[styles.pathHeaderRow, { width: Math.max(280, windowWidth - 32) }]}
        >
          <View style={styles.headerLine} />
          <Text style={styles.sectionHeader}>LEARNING PATH</Text>
          <View style={styles.headerLine} />
        </View>

        {/* ─── 2D Coordinate-Based Path Canvas with SVG Bezier Connectors ─── */}
        {mapNodes.length > 0 && (
          <View
            testID="path-canvas-wrapper"
            onLayout={handleCanvasLayout}
            style={[styles.canvasWrapper, { width: windowWidth }]}
          >
            <PathCanvas
              nodes={mapNodes}
              onNodePress={handleNodePress}
              width={Math.max(280, windowWidth - 20)}
            />
          </View>
        )}
      </ScrollView>

      {/* ─── Floating Anchored Node Preview Tooltip ─── */}
      <NodePreviewTooltip
        node={selectedNode}
        anchorLayout={anchorLayout}
        visible={tooltipVisible}
        onDismiss={() => setTooltipVisible(false)}
        onStartSprint={handleTooltipStartSprint}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 2,
    borderBottomColor: colors.cardBorder,
    gap: 8,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.backgroundSoft,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    borderBottomWidth: 3,
    borderBottomColor: '#D5D5D5',
    gap: 5,
    flex: 1,
    justifyContent: 'center',
  },
  statEmoji: {
    fontSize: 16,
  },
  statNum: {
    fontSize: 14,
    fontWeight: '800',
  },
  syncBanner: {
    backgroundColor: '#FEF3C7',
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  syncBannerText: {
    color: '#B45309',
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    paddingBottom: 60,
    alignItems: 'center',
  },
  pathHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
    gap: 12,
  },
  headerLine: {
    flex: 1,
    height: 2,
    backgroundColor: colors.cardBorder,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.textMuted,
    letterSpacing: 1.5,
  },
  canvasWrapper: {
    alignItems: 'center',
  },
});

