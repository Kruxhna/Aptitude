import React, { useMemo, useState } from 'react';
import { svgHiddenProps } from '../svgHiddenProps';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import type { HistoryResponse, ProgressResponse } from '../../api';
import { HomeButton } from '../home/HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from '../home/homeTheme';

export type PerformanceViewMode = 'months' | 'skills';

export interface RibbonColumn {
  key: string;
  label: string;
  sublabel: string;
  value: number;
  fill: string;
  topLight: string;
  dotColor: string;
}

const MONTH_PALETTE = [
  { fill: HOME_COLORS.peachAccent, topLight: HOME_COLORS.peachAccentLight, dotColor: HOME_COLORS.peachAccent },
  { fill: HOME_COLORS.lavenderRibbon, topLight: HOME_COLORS.lavenderRibbonLight, dotColor: HOME_COLORS.lavenderRibbon },
  { fill: HOME_COLORS.neutralRibbon, topLight: HOME_COLORS.neutralRibbonLight, dotColor: HOME_COLORS.neutralRibbon },
  { fill: HOME_COLORS.sprintBadgeMint, topLight: HOME_COLORS.tealRingLight, dotColor: HOME_COLORS.tealDome },
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'August', 'Sep', 'Oct', 'Nov', 'Dec'];

export function buildPerformanceColumns(
  history: HistoryResponse | null | undefined,
  progress: ProgressResponse | null | undefined,
  viewMode: PerformanceViewMode
): RibbonColumn[] {
  if (viewMode === 'skills') {
    const skillDefs = [
      { id: 'verbal', label: 'Verbal' },
      { id: 'quantitative', label: 'Quant' },
      { id: 'logical', label: 'Logic' },
      { id: 'spatial', label: 'Spatial' },
    ];
    return skillDefs.map((s, idx) => {
      const score = Math.max(8, Math.round(progress?.skills?.[s.id]?.score ?? 45 + idx * 9));
      const palette = MONTH_PALETTE[idx % MONTH_PALETTE.length];
      return {
        key: s.id,
        label: s.label,
        sublabel: `${score}% score`,
        value: score,
        ...palette,
      };
    });
  }

  // Aggregate unique dates from history into YYYY-MM buckets
  const monthDates = new Map<string, Set<string>>();
  const rawHistory = history?.history;
  if (rawHistory && !Array.isArray(rawHistory) && typeof rawHistory === 'object') {
    Object.values(rawHistory).forEach((list) => {
      if (!Array.isArray(list)) return;
      list.forEach((item: any) => {
        if (!item?.date || typeof item.date !== 'string') return;
        const ym = item.date.slice(0, 7);
        if (!monthDates.has(ym)) monthDates.set(ym, new Set());
        monthDates.get(ym)!.add(item.date);
      });
    });
  }

  const sortedMonths = Array.from(monthDates.keys()).sort();
  if (sortedMonths.length >= 2) {
    const latestThree = sortedMonths.slice(-3);
    return latestThree.map((ym, idx) => {
      const monthIndex = Number(ym.slice(5, 7)) - 1;
      const count = monthDates.get(ym)!.size * 4;
      const palette = MONTH_PALETTE[idx % MONTH_PALETTE.length];
      return {
        key: ym,
        label: SHORT_MONTHS[monthIndex] || ym,
        sublabel: `${count} lessons`,
        value: count,
        ...palette,
      };
    });
  }

  const fallbackMonths = [
    { key: 'june', label: 'June', count: 23 },
    { key: 'july', label: 'July', count: 34 },
    { key: 'aug', label: 'August', count: 18 },
  ];
  return fallbackMonths.map((m, idx) => ({
    key: m.key,
    label: m.label,
    sublabel: `${m.count} lessons`,
    value: m.count,
    ...MONTH_PALETTE[idx],
  }));
}

export interface ProgressPerformanceCardProps {
  history: HistoryResponse | null | undefined;
  progress: ProgressResponse | null | undefined;
  typography?: HomeTypography;
  reducedMotion?: boolean;
  onSelectColumn?: (col: RibbonColumn) => void;
  onToggleMode?: (nextMode: PerformanceViewMode) => void;
}

export function ProgressPerformanceCard({
  history,
  progress,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
  onSelectColumn,
  onToggleMode,
}: ProgressPerformanceCardProps) {
  const [viewMode, setViewMode] = useState<PerformanceViewMode>('months');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const columns = useMemo(
    () => buildPerformanceColumns(history, progress, viewMode),
    [history, progress, viewMode]
  );

  const maxVal = Math.max(1, ...columns.map((c) => c.value));
  const selectedCol = columns.find((c) => c.key === selectedKey) || null;

  const handleToggle = () => {
    const next: PerformanceViewMode = viewMode === 'months' ? 'skills' : 'months';
    setViewMode(next);
    setSelectedKey(null);
    onToggleMode?.(next);
  };

  return (
    <View style={styles.card} testID="progress-performance-card">
      <View style={styles.headerRow}>
        <Text style={[styles.title, typography.heading]}>Progress performance</Text>
        <HomeButton
          reducedMotion={reducedMotion}
          onPress={handleToggle}
          accessibilityLabel={`Switch performance view, currently ${viewMode === 'months' ? 'monthly lessons' : 'skill mastery'}`}
          testID="performance-mode-toggle"
          style={styles.moreBtn}
        >
          <Text style={[styles.moreDots, typography.heading]}>•••</Text>
        </HomeButton>
      </View>

      {/* Top-aligned stepped horizontal ribbon blocks */}
      <View style={styles.ribbonArea}>
        <View style={styles.barsRow}>
          {columns.map((col, idx) => {
            const height = Math.round(30 + (col.value / maxVal) * 28);
            const isFirst = idx === 0;
            const isLast = idx === columns.length - 1;
            const isSelected = selectedKey === col.key;
            return (
              <HomeButton
                key={col.key}
                reducedMotion={reducedMotion}
                onPress={() => {
                  setSelectedKey(col.key);
                  onSelectColumn?.(col);
                }}
                accessibilityLabel={`${col.label}: ${col.sublabel}`}
                hitSlop={8}
                testID={`perf-ribbon-${col.key}`}
                style={[
                  styles.ribbonBar,
                  {
                    height,
                    backgroundColor: col.fill,
                    borderTopLeftRadius: isFirst ? 12 : 0,
                    borderBottomLeftRadius: 16,
                    borderTopRightRadius: isLast ? 12 : 0,
                    borderBottomRightRadius: 16,
                  },
                  isSelected && styles.ribbonSelected,
                ]}
              >
                <View style={[styles.bevelStrip, { backgroundColor: col.topLight }]} pointerEvents="none" />
              </HomeButton>
            );
          })}
        </View>

        {/* Vertical dashed guide lines */}
        <View style={styles.guidesRow} pointerEvents="none" accessibilityElementsHidden>
          {columns.map((col, idx) => (
            <View key={`guide-${col.key}`} style={styles.guideCell}>
              <Svg width={2} height={32} {...svgHiddenProps}>
                <Line
                  x1={1}
                  y1={0}
                  x2={1}
                  y2={32}
                  stroke={HOME_COLORS.neutralRibbon}
                  strokeWidth={1.5}
                  strokeDasharray="3 4"
                />
              </Svg>
              {idx === columns.length - 1 && (
                <View style={styles.rightGuideEdge}>
                  <Svg width={2} height={32} {...svgHiddenProps}>
                    <Line
                      x1={1}
                      y1={0}
                      x2={1}
                      y2={32}
                      stroke={HOME_COLORS.neutralRibbon}
                      strokeWidth={1.5}
                      strokeDasharray="3 4"
                    />
                  </Svg>
                </View>
              )}
            </View>
          ))}
        </View>

        {/* Anchor Dots Row */}
        <View style={styles.dotsRow} pointerEvents="none" accessibilityElementsHidden>
          {columns.map((col) => (
            <View key={`dot-${col.key}`} style={styles.dotSlot}>
              <View style={[styles.anchorDot, { backgroundColor: col.dotColor }]} />
            </View>
          ))}
        </View>

        {/* Captions Row */}
        <View style={styles.captionsRow}>
          {columns.map((col) => (
            <View key={`cap-${col.key}`} style={styles.captionCell}>
              <Text numberOfLines={1} style={[styles.capLabel, typography.label]}>
                {col.label}
              </Text>
              <Text numberOfLines={1} style={[styles.capSub, typography.body]}>
                {col.sublabel}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {selectedCol && (
        <Text style={[styles.selectedNote, typography.body]} testID="performance-selected-summary">
          Selected: <Text style={typography.label}>{selectedCol.label}</Text> — {selectedCol.sublabel}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: HOME_COLORS.neutralCard,
    borderRadius: 28,
    padding: 20,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 19,
    letterSpacing: -0.3,
  },
  moreBtn: {
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  moreDots: {
    color: HOME_COLORS.inkMuted,
    fontSize: 15,
    letterSpacing: 1.5,
  },
  ribbonArea: {
    width: '100%',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    width: '100%',
  },
  ribbonBar: {
    flex: 1,
    minWidth: 0,
    minHeight: 30,
    justifyContent: 'flex-start',
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  ribbonSelected: {
    borderWidth: 2,
    borderColor: HOME_COLORS.inkPrimary,
  },
  bevelStrip: {
    width: '100%',
    height: 9,
  },
  guidesRow: {
    flexDirection: 'row',
    width: '100%',
    height: 28,
    marginTop: 2,
  },
  guideCell: {
    flex: 1,
    alignItems: 'flex-start',
  },
  rightGuideEdge: {
    position: 'absolute',
    right: 0,
    top: 0,
  },
  dotsRow: {
    flexDirection: 'row',
    width: '100%',
    marginBottom: 8,
  },
  dotSlot: {
    flex: 1,
    alignItems: 'center',
  },
  anchorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  captionsRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 4,
  },
  captionCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  capLabel: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 14,
  },
  capSub: {
    color: HOME_COLORS.inkMuted,
    fontSize: 12,
  },
  selectedNote: {
    color: HOME_COLORS.inkPrimary,
    fontSize: 12,
    textAlign: 'center',
  },
});
