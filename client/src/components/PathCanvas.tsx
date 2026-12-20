import React, { useMemo } from 'react';
import { svgHiddenProps } from './svgHiddenProps';
import { View, StyleSheet, Dimensions } from 'react-native';
import Svg, { Path as SvgPath } from 'react-native-svg';
import { PathNode } from '../api';
import { PathNodeItem, NODE_SIZE } from './PathNodeItem';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from './home/homeTheme';

interface PathCanvasProps {
  nodes: PathNode[];
  onNodePress: (
    node: PathNode,
    layout: { x: number; y: number; width: number; height: number; pageX: number; pageY: number }
  ) => void;
  width?: number;
  rowHeight?: number;
  typography?: HomeTypography;
  reducedMotion?: boolean;
}

export const ROW_HEIGHT = 135;
export const TOP_PADDING = 50;
export const BOTTOM_PADDING = 120;

interface Point {
  x: number;
  y: number;
}

interface Connector {
  id: string;
  from: Point;
  to: Point;
  fromNode: PathNode;
  toNode: PathNode;
  type: 'trunk' | 'branch-out' | 'branch-merge';
}

export function PathCanvas({
  nodes,
  onNodePress,
  width = Dimensions.get('window').width,
  rowHeight = ROW_HEIGHT,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
}: PathCanvasProps) {
  // Calculate total canvas height from nodes
  const maxY = useMemo(() => {
    if (!nodes.length) return 600;
    const highestY = Math.max(...nodes.map((n) => n.position.y));
    return highestY * rowHeight + TOP_PADDING + BOTTOM_PADDING;
  }, [nodes, rowHeight]);

  // Compute absolute pixel coordinates for each node
  const nodeCoordinates = useMemo(() => {
    const map = new Map<string, { x: number; y: number; node: PathNode }>();
    nodes.forEach((node) => {
      const clampedX = Math.max(0.18, Math.min(0.82, node.position.x));
      const px = Math.max(64, Math.min(width - 64, clampedX * width));
      const py = node.position.y * rowHeight + TOP_PADDING;
      map.set(node.id, { x: px, y: py, node });
    });
    return map;
  }, [nodes, width, rowHeight]);

  // Generate cubic Bezier connectors
  const connectors = useMemo(() => {
    const list: Connector[] = [];
    const trunkNodes = nodes.filter((n) => !n.isBranch);
    const branchNodes = nodes.filter((n) => n.isBranch);

    // 1. Trunk sequential connections
    for (let i = 0; i < trunkNodes.length - 1; i++) {
      const fromNode = trunkNodes[i];
      const toNode = trunkNodes[i + 1];
      const fromPos = nodeCoordinates.get(fromNode.id);
      const toPos = nodeCoordinates.get(toNode.id);

      if (fromPos && toPos) {
        list.push({
          id: `trunk-${fromNode.id}-${toNode.id}`,
          from: { x: fromPos.x, y: fromPos.y },
          to: { x: toPos.x, y: toPos.y },
          fromNode,
          toNode,
          type: 'trunk',
        });
      }
    }

    // 2. Branch offshoot and merge connections
    branchNodes.forEach((bNode) => {
      const bPos = nodeCoordinates.get(bNode.id);
      if (!bPos) return;

      // Branch offshoot from parent
      if (bNode.branchParentId) {
        const parentPos = nodeCoordinates.get(bNode.branchParentId);
        const parentNode = nodes.find((n) => n.id === bNode.branchParentId);
        if (parentPos && parentNode) {
          list.push({
            id: `branch-out-${parentNode.id}-${bNode.id}`,
            from: { x: parentPos.x, y: parentPos.y },
            to: { x: bPos.x, y: bPos.y },
            fromNode: parentNode,
            toNode: bNode,
            type: 'branch-out',
          });
        }
      }

      // Branch merge to target
      if (bNode.mergeTargetId) {
        const targetPos = nodeCoordinates.get(bNode.mergeTargetId);
        const targetNode = nodes.find((n) => n.id === bNode.mergeTargetId);
        if (targetPos && targetNode) {
          list.push({
            id: `branch-merge-${bNode.id}-${targetNode.id}`,
            from: { x: bPos.x, y: bPos.y },
            to: { x: targetPos.x, y: targetPos.y },
            fromNode: bNode,
            toNode: targetNode,
            type: 'branch-merge',
          });
        }
      }
    });

    return list;
  }, [nodes, nodeCoordinates]);

  // Helper to build cubic Bezier curve string
  const buildBezierPath = (p1: Point, p2: Point) => {
    const dy = p2.y - p1.y;
    const cy1 = p1.y + dy * 0.45;
    const cy2 = p2.y - dy * 0.45;
    return `M ${p1.x} ${p1.y} C ${p1.x} ${cy1}, ${p2.x} ${cy2}, ${p2.x} ${p2.y}`;
  };

  return (
    <View style={[styles.canvasContainer, { width, height: maxY }]}>
      <Svg style={StyleSheet.absoluteFill} width={width} height={maxY} pointerEvents="none" {...svgHiddenProps}>
        {connectors.map((c) => {
          const pathD = buildBezierPath(c.from, c.to);
          const isFromCompleted =
            c.fromNode.state === 'COMPLETED' ||
            c.fromNode.state === 'PERFECT' ||
            c.fromNode.state === 'REVIEW';
          const isToCompleted =
            c.toNode.state === 'COMPLETED' ||
            c.toNode.state === 'PERFECT' ||
            c.toNode.state === 'REVIEW';
          const completed = isFromCompleted && isToCompleted;
          const current = isFromCompleted && c.toNode.state === 'CURRENT';

          return (
            <SvgPath
              key={c.id}
              d={pathD}
              stroke={completed ? HOME_COLORS.teal : current ? HOME_COLORS.coralDark : HOME_COLORS.border}
              strokeWidth={completed ? 6 : 5}
              strokeDasharray={completed ? undefined : '6 9'}
              strokeLinecap="round"
              fill="none"
            />
          );
        })}
      </Svg>

      {/* ── Path Node Items (Positioned absolutely on top of SVG canvas) ── */}
      {nodes.map((node) => {
        const pos = nodeCoordinates.get(node.id);
        if (!pos) return null;

        return (
          <View
            key={node.id}
            style={[
              styles.nodePlacement,
              {
                left: pos.x - 60, // center 120px wide component at pos.x
                top: pos.y - NODE_SIZE / 2,
              },
            ]}
          >
            <PathNodeItem node={node} onPress={onNodePress} typography={typography} reducedMotion={reducedMotion} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  canvasContainer: {
    position: 'relative',
    backgroundColor: 'transparent',
  },
  nodePlacement: {
    position: 'absolute',
    width: 120,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
});
