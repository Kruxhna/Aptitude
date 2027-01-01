import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import type { HistoryResponse } from '../../api';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

const AnimatedRect =
  typeof Animated?.createAnimatedComponent === 'function'
    ? Animated.createAnimatedComponent(Rect)
    : Rect;

export interface SplinePoint {
  label: string;
  value: number;
  delta?: number | null;
}

export interface SplineSeriesData {
  points: SplinePoint[];
  sessionCount: number;
  yearLabel: string;
  defaultActiveIndex: number;
  isFallback: boolean;
}

const CHART_HEIGHT = 188;

function clampPercent(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function formatAxisDateLabel(isoDate: string): string {
  try {
    const parsed = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return isoDate.slice(5);
    return parsed.toLocaleDateString('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  } catch {
    return isoDate.slice(5);
  }
}

export function buildSprintTrendSeries(
  history: HistoryResponse | null | undefined,
  avgProgress: number
): SplineSeriesData {
  void avgProgress;
  const currentYear = String(new Date().getFullYear());
  const rawHistory = history?.history;

  const byDate = new Map<string, { scoreSum: number; count: number }>();

  if (rawHistory && !Array.isArray(rawHistory) && typeof rawHistory === 'object') {
    Object.values(rawHistory).forEach((skillPoints) => {
      if (!Array.isArray(skillPoints)) return;
      skillPoints.forEach((pt: any) => {
        if (!pt?.date) return;
        const eloScore =
          typeof pt.rating === 'number'
            ? Math.min(100, Math.max(0, Math.round(((pt.rating - 800) / 600) * 100)))
            : Math.round((pt.accuracy || 0) * 100);
        const existing = byDate.get(pt.date) || { scoreSum: 0, count: 0 };
        existing.scoreSum += eloScore;
        existing.count += 1;
        byDate.set(pt.date, existing);
      });
    });
  } else if (Array.isArray(rawHistory)) {
    rawHistory.forEach((pt: any) => {
      if (!pt?.date) return;
      const score =
        typeof pt?.score === 'number'
          ? pt.score
          : typeof pt?.rating === 'number'
          ? Math.round(((pt.rating - 800) / 600) * 100)
          : Math.round((pt?.accuracy || 0) * 100);
      const existing = byDate.get(pt.date) || { scoreSum: 0, count: 0 };
      existing.scoreSum += score;
      existing.count += 1;
      byDate.set(pt.date, existing);
    });
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  if (sortedDates.length === 0) {
    return {
      points: [],
      sessionCount: 0,
      yearLabel: currentYear,
      defaultActiveIndex: 0,
      isFallback: false,
    };
  }

  const sliced = sortedDates.slice(-5);
  const points: SplinePoint[] = sliced.map((dateStr, idx) => {
    const bucket = byDate.get(dateStr)!;
    const value = clampPercent(bucket.scoreSum / bucket.count);
    const prevBucket = idx > 0 ? byDate.get(sliced[idx - 1])! : null;
    const prevValue = prevBucket ? clampPercent(prevBucket.scoreSum / prevBucket.count) : null;
    return {
      label: formatAxisDateLabel(dateStr),
      value,
      delta: prevValue !== null ? value - prevValue : null,
    };
  });
  const totalSessions = Array.isArray(history?.daily)
    ? history.daily.reduce((sum, d) => sum + (Number.isFinite(d?.sessionCount) ? d.sessionCount : 0), 0)
    : sortedDates.length;
  const yearMatch = sliced[sliced.length - 1]?.slice(0, 4);
  return {
    points,
    sessionCount: totalSessions,
    yearLabel: /^\d{4}$/.test(yearMatch) ? yearMatch : currentYear,
    defaultActiveIndex: points.length - 1,
    isFallback: false,
  };
}

export interface SplineCoord {
  x: number;
  y: number;
  label: string;
  value: number;
  delta?: number | null;
}

export function buildSplineSvgGeometry(
  points: SplinePoint[],
  width: number,
  height: number = CHART_HEIGHT
): { coords: SplineCoord[]; linePath: string; areaPath: string } {
  if (points.length === 0 || width <= 0) {
    return { coords: [], linePath: '', areaPath: '' };
  }

  const padX = Math.max(24, Math.round(width * 0.08));
  const padTop = 46;
  const padBottom = 22;
  const usableWidth = Math.max(1, width - padX * 2);
  const usableHeight = Math.max(1, height - padTop - padBottom);

  const coords: SplineCoord[] = points.map((pt, i) => {
    const x = points.length === 1 ? width / 2 : padX + (i / (points.length - 1)) * usableWidth;
    const norm = Math.max(0, Math.min(100, pt.value)) / 100;
    const y = padTop + (1 - norm) * usableHeight;
    return { ...pt, x, y };
  });

  if (coords.length === 1) {
    const p = coords[0];
    const linePath = `M ${p.x - 20} ${p.y} L ${p.x + 20} ${p.y}`;
    return {
      coords,
      linePath,
      areaPath: `${linePath} L ${p.x + 20} ${height} L ${p.x - 20} ${height} Z`,
    };
  }

  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * 0.18;
    const cp1y = Math.max(padTop * 0.45, Math.min(height - padBottom, p1.y + (p2.y - p0.y) * 0.18));
    const cp2x = p2.x - (p3.x - p1.x) * 0.18;
    const cp2y = Math.max(padTop * 0.45, Math.min(height - padBottom, p2.y - (p3.y - p1.y) * 0.18));

    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }

  const firstX = coords[0].x.toFixed(1);
  const lastX = coords[coords.length - 1].x.toFixed(1);
  const areaPath = `${linePath} L ${lastX} ${height} L ${firstX} ${height} Z`;
  return { coords, linePath, areaPath };
}

export interface SprintProgressSplineChartProps {
  series: SplineSeriesData;
  width?: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onSelectPoint?: (point: SplinePoint, index: number) => void;
}

export function SprintProgressSplineChart({
  series,
  width: explicitWidth,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion,
  onSelectPoint,
}: SprintProgressSplineChartProps) {
  const { width: screenWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(
    explicitWidth ?? Math.max(280, Math.min(520, screenWidth - 40))
  );
  const chartWidth = explicitWidth ?? measuredWidth;

  const [activeIndex, setActiveIndex] = useState(series.defaultActiveIndex);
  useEffect(() => {
    setActiveIndex(series.defaultActiveIndex);
  }, [series.defaultActiveIndex, series.points.length]);

  const { isReducedMotion, accessibleTiming } = useAccessibleAnimation();
  const skipMotion = reducedMotion ?? isReducedMotion;

  const geometry = useMemo(
    () => buildSplineSvgGeometry(series.points, chartWidth, CHART_HEIGHT),
    [series.points, chartWidth]
  );

  const safeIndex = Math.max(0, Math.min(geometry.coords.length - 1, activeIndex));
  const activeCoord = geometry.coords[safeIndex] || { x: chartWidth / 2, y: CHART_HEIGHT / 2, label: '', value: 0 };

  const animatedActiveX = useSharedValue(activeCoord.x);

  useEffect(() => {
    animatedActiveX.value = skipMotion
      ? activeCoord.x
      : (accessibleTiming(activeCoord.x, { duration: 280 }) as number);
    return () => cancelAnimation(animatedActiveX);
  }, [activeCoord.x, skipMotion, accessibleTiming, animatedActiveX]);

  const animatedRuleStyle = useAnimatedStyle(() => ({
    width: animatedActiveX.value,
  }));

  const animatedClipProps = useAnimatedProps(() => ({
    width: animatedActiveX.value,
  }));

  const calloutLeft = Math.max(4, Math.min(chartWidth - 68, activeCoord.x - 32));
  const calloutTop = Math.max(2, activeCoord.y - 44);

  const deltaBubbles = geometry.coords
    .map((coord, idx) => ({ coord, idx }))
    .filter(
      ({ coord, idx }) =>
        idx > 0 &&
        idx !== safeIndex &&
        typeof coord.delta === 'number' &&
        coord.delta !== 0
    )
    .slice(0, 3);

  const handleSelectMonth = (idx: number) => {
    setActiveIndex(idx);
    const pt = series.points[idx];
    if (pt) onSelectPoint?.(pt, idx);
  };

  if (series.points.length === 0) {
    return (
      <View style={styles.wrapper} testID="sprint-spline-chart">
        <View style={styles.ruleTrack} pointerEvents="none" accessibilityElementsHidden>
          <View style={styles.ruleInactive} />
        </View>
        <View style={styles.metaRow}>
          <Text style={[styles.metaText, typography.body]}>0 sprints</Text>
          <Text style={[styles.metaText, typography.body]}>{series.yearLabel}</Text>
        </View>
        <View style={styles.emptyBox} testID="sprint-spline-empty">
          <Text style={[styles.emptyTitle, typography.label]}>
            Complete your first sprint
          </Text>
          <Text style={[styles.emptySubtitle, typography.body]}>
            Your skill estimate trend appears here once you finish a session.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View
      style={styles.wrapper}
      onLayout={({ nativeEvent }) => {
        if (!explicitWidth && nativeEvent.layout.width > 0) {
          setMeasuredWidth(nativeEvent.layout.width);
        }
      }}
      testID="sprint-spline-chart"
    >
      {/* Top Split Scrubber Rule */}
      <View style={styles.ruleTrack} pointerEvents="none" accessibilityElementsHidden>
        <View style={styles.ruleInactive} />
        <Animated.View
          style={[styles.ruleActive, { width: activeCoord.x }, animatedRuleStyle]}
        />
      </View>

      {/* Meta Header */}
      <View style={styles.metaRow}>
        <Text style={[styles.metaText, typography.body]}>
          {series.sessionCount} sprints
        </Text>
        <Text style={[styles.metaText, typography.body]}>{series.yearLabel}</Text>
      </View>

      {/* SVG Spline Canvas */}
      <View
        style={[styles.svgBox, { height: CHART_HEIGHT }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height={CHART_HEIGHT}>
          <Defs>
            <LinearGradient id="sprintWashGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={HOME_COLORS.sprintCoralWash} stopOpacity="0.65" />
              <Stop offset="1" stopColor={HOME_COLORS.sprintCanvas} stopOpacity="0" />
            </LinearGradient>
            <ClipPath id="activeWashClip">
              <AnimatedRect
                x={0}
                y={0}
                width={activeCoord.x}
                height={CHART_HEIGHT}
                animatedProps={animatedClipProps}
              />
            </ClipPath>
          </Defs>

          {geometry.areaPath ? (
            <Path
              d={geometry.areaPath}
              fill="url(#sprintWashGrad)"
              clipPath="url(#activeWashClip)"
            />
          ) : null}

          {geometry.linePath ? (
            <Path
              testID="sprint-spline-path"
              d={geometry.linePath}
              stroke={HOME_COLORS.sprintCoralCurve}
              strokeWidth={4.5}
              strokeLinecap="round"
              fill="none"
            />
          ) : null}

          <Line
            x1={activeCoord.x}
            y1={activeCoord.y}
            x2={activeCoord.x}
            y2={CHART_HEIGHT - 8}
            stroke={HOME_COLORS.sprintCardOutline}
            strokeWidth={2}
            strokeDasharray="5 5"
          />

          <Circle
            testID="sprint-active-marker"
            cx={activeCoord.x}
            cy={activeCoord.y}
            r={9}
            fill={HOME_COLORS.inkPrimary}
          />
          <Circle cx={activeCoord.x} cy={activeCoord.y} r={4} fill={HOME_COLORS.white} />
        </Svg>

        {/* Floating Delta Pills */}
        {deltaBubbles.map(({ coord, idx }) => {
          const isLeftSide = idx < safeIndex;
          const prefix = (coord.delta ?? 0) > 0 ? '+' : '';
          const bubbleTop = Math.max(24, Math.min(CHART_HEIGHT - 44, coord.y - 16));
          const bubbleLeft = Math.max(8, Math.min(chartWidth - 52, coord.x - 20));
          return (
            <View
              key={`${coord.label}-${idx}`}
              pointerEvents="none"
              accessibilityElementsHidden
              style={[
                styles.deltaBubble,
                {
                  top: bubbleTop,
                  left: bubbleLeft,
                  backgroundColor: isLeftSide
                    ? HOME_COLORS.sprintDeltaPink
                    : HOME_COLORS.sprintDeltaSand,
                },
              ]}
            >
              <Text style={[styles.deltaText, typography.label]}>
                {prefix}
                {coord.delta}
              </Text>
            </View>
          );
        })}

        {/* Floating Active Callout Pill */}
        <View
          pointerEvents="none"
          testID="sprint-callout-bubble"
          style={[styles.calloutWrap, { left: calloutLeft, top: calloutTop }]}
        >
          <View style={styles.calloutPill}>
            <Text testID="sprint-callout-value" style={[styles.calloutText, typography.label]}>
              {activeCoord.value}%
            </Text>
          </View>
          <View style={styles.calloutCaret} />
        </View>
      </View>

      {/* Interactive X-Axis Pills */}
      <View style={styles.axisRow} accessibilityRole="tablist">
        {series.points.map((pt, idx) => {
          const selected = idx === safeIndex;
          return (
            <HomeButton
              key={`${pt.label}-${idx}`}
              reducedMotion={skipMotion}
              onPress={() => handleSelectMonth(idx)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${pt.label}: ${pt.value} percent`}
              testID={`chart-axis-pill-${idx}`}
              style={[styles.axisPill, selected && styles.axisPillActive]}
            >
              <Text
                numberOfLines={1}
                style={[styles.axisLabel, typography.body, selected && styles.axisLabelActive]}
              >
                {pt.label}
              </Text>
            </HomeButton>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 10,
  },
  ruleTrack: {
    width: '100%',
    height: 4,
    justifyContent: 'center',
  },
  ruleInactive: {
    width: '100%',
    height: 1.5,
    backgroundColor: HOME_COLORS.sprintRuleInactive,
    borderRadius: 1,
  },
  ruleActive: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: 4,
    borderRadius: 2,
    backgroundColor: HOME_COLORS.sprintCoralRule,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaText: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 13,
  },
  svgBox: {
    width: '100%',
    position: 'relative',
  },
  deltaBubble: {
    position: 'absolute',
    minWidth: 40,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deltaText: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 12,
  },
  calloutWrap: {
    position: 'absolute',
    width: 64,
    alignItems: 'center',
  },
  calloutPill: {
    backgroundColor: HOME_COLORS.inkPrimary,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    minWidth: 52,
    alignItems: 'center',
  },
  calloutText: {
    color: HOME_COLORS.white,
    fontSize: 13,
  },
  calloutCaret: {
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: HOME_COLORS.inkPrimary,
    marginTop: -1,
  },
  axisRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  axisPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: 999,
    borderWidth: 1.2,
    borderColor: 'transparent',
  },
  axisPillActive: {
    borderColor: HOME_COLORS.inkPrimary,
  },
  axisLabel: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 12,
  },
  axisLabelActive: {
    color: HOME_COLORS.inkPrimary,
    fontWeight: '700',
  },
  emptyBox: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: HOME_COLORS.sprintCardOutline,
    backgroundColor: HOME_COLORS.sprintCardFill,
    paddingHorizontal: 18,
    paddingVertical: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 15,
  },
  emptySubtitle: {
    color: HOME_COLORS.sprintInkMuted,
    fontSize: 13,
    textAlign: 'center',
  },
});
