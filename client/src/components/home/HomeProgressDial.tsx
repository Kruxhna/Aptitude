import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { PathNode } from '../../api';
import { useAccessibleAnimation } from '../../hooks/useAccessibleAnimation';
import { HOME_COLORS, type HomeTypography } from './homeTheme';

const AnimatedPath =
  typeof Animated?.createAnimatedComponent === 'function'
    ? Animated.createAnimatedComponent(Path)
    : Path;

const VIEW_WIDTH = 360;
const VIEW_HEIGHT = 120;
const CENTER_X = 180;
const CENTER_Y = 90;
const RADIUS_X = 150;
const RADIUS_Y = 68;
const HANDLE = 44;
const TRACK_START = `M ${CENTER_X - RADIUS_X} ${CENTER_Y} A ${RADIUS_X} ${RADIUS_Y} 0 0 1`;
const TRACK = `${TRACK_START} ${CENTER_X + RADIUS_X} ${CENTER_Y}`;
const webDial = Platform.select({ web: { touchAction: 'none', cursor: 'pointer' as const } });

function measureEllipseArc(fractionLimit: number): number {
  'worklet';
  const clamped = Math.max(0, Math.min(1, fractionLimit));
  if (clamped <= 0) return 0;
  const steps = 32;
  let total = 0;
  let prevX = CENTER_X - RADIUS_X;
  let prevY = CENTER_Y;
  for (let i = 1; i <= steps; i++) {
    const f = (clamped * i) / steps;
    const angle = Math.PI * (1 - f);
    const x = CENTER_X + RADIUS_X * Math.cos(angle);
    const y = CENTER_Y - RADIUS_Y * Math.sin(angle);
    const dx = x - prevX;
    const dy = y - prevY;
    total += Math.sqrt(dx * dx + dy * dy);
    prevX = x;
    prevY = y;
  }
  return total;
}

const TOTAL_ARC_LENGTH = measureEllipseArc(1);

function pointAt(fraction: number) {
  const angle = Math.PI * (1 - fraction);
  return {
    x: CENTER_X + RADIUS_X * Math.cos(angle),
    y: CENTER_Y - RADIUS_Y * Math.sin(angle),
  };
}

function fractionAt(x: number) {
  const cosine = Math.max(-1, Math.min(1, (x - CENTER_X) / RADIUS_X));
  return 1 - Math.acos(cosine) / Math.PI;
}

type DialProps = {
  width: number;
  fraction: number;
  percent: number;
  progressDescription: string;
  lessons: PathNode[];
  typography: HomeTypography;
  reducedMotion?: boolean;
  onSelectLesson: (nodeId: string) => void;
  onActivateLesson: (node: PathNode) => void;
};

export function HomeProgressDial({
  width,
  fraction,
  percent,
  progressDescription,
  lessons,
  typography,
  reducedMotion,
  onSelectLesson,
  onActivateLesson,
}: DialProps) {
  const [preview, setPreview] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const dragStartX = useRef(0);
  const { isReducedMotion, accessibleTiming } = useAccessibleAnimation();
  const skipMotion = reducedMotion ?? isReducedMotion;
  const clampedFraction = Math.max(0, Math.min(1, fraction));
  const animatedFraction = useSharedValue(skipMotion ? clampedFraction : 0);

  useEffect(() => {
    animatedFraction.value = skipMotion
      ? clampedFraction
      : (accessibleTiming(clampedFraction, { duration: 520 }) as number);
    return () => cancelAnimation(animatedFraction);
  }, [clampedFraction, skipMotion, accessibleTiming, animatedFraction]);

  const animatedArcProps = useAnimatedProps(() => ({
    strokeDashoffset: Math.max(0, TOTAL_ARC_LENGTH - measureEllipseArc(animatedFraction.value)),
  }));

  const height = Math.round(Math.min(118, width * 0.30));
  const lastLesson = lessons.length - 1;
  const currentPoint = pointAt(clampedFraction);
  const handlePoint = preview === null ? currentPoint : pointAt(preview);
  const lessonIndex = Math.round((preview ?? clampedFraction) * lastLesson);
  const lesson = lessons[lessonIndex];
  const staticDashOffset = Math.max(0, TOTAL_ARC_LENGTH - measureEllipseArc(clampedFraction));

  const responder = useMemo(() => {
    function positionFromDrag(dx: number) {
      return fractionAt(dragStartX.current + (dx / width) * VIEW_WIDTH);
    }

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStartX.current = pointAt(fraction).x;
      },
      onPanResponderMove: (_, movement) => {
        if (Math.abs(movement.dx) >= 5) setPreview(positionFromDrag(movement.dx));
      },
      onPanResponderRelease: (_, movement) => {
        setPreview(null);
        if (Math.abs(movement.dx) < 5) return;
        const selected = lessons[Math.round(positionFromDrag(movement.dx) * lastLesson)];
        if (selected) onSelectLesson(selected.id);
      },
      onPanResponderTerminate: () => setPreview(null),
    });
  }, [width, fraction, lessons, lastLesson, onSelectLesson]);

  const previewLesson = (index: number) => {
    setPreview(lastLesson > 0 ? Math.max(0, Math.min(lastLesson, index)) / lastLesson : 0);
  };

  const showLesson = () => {
    setPreview(null);
    if (lesson) onActivateLesson(lesson);
  };

  const onKeyDown = (event: { key: string; preventDefault: () => void }) => {
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        previewLesson(lessonIndex - 1);
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        previewLesson(lessonIndex + 1);
        break;
      case 'Home':
        previewLesson(0);
        break;
      case 'End':
        previewLesson(lastLesson);
        break;
      case 'Enter':
      case ' ':
        showLesson();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <View>
      <View style={{ height }}>
        <View
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            preserveAspectRatio="none"
          >
            <Path
              testID="gauge-track-arc"
              d={TRACK}
              stroke={HOME_COLORS.dialTrack}
              strokeWidth={8}
              strokeDasharray="1 15"
              strokeLinecap="round"
              fill="none"
            />
            {clampedFraction > 0 && (
              <AnimatedPath
                testID="gauge-progress-arc"
                d={TRACK}
                animatedProps={animatedArcProps}
                stroke={HOME_COLORS.white}
                strokeWidth={11}
                strokeDasharray={`${TOTAL_ARC_LENGTH} ${TOTAL_ARC_LENGTH}`}
                strokeDashoffset={staticDashOffset}
                strokeLinecap="round"
                fill="none"
              />
            )}
          </Svg>
        </View>
        {lesson && (
          <View
            {...responder.panHandlers}
            {...(Platform.OS === 'web' ? { onKeyDown } : {})}
            accessible
            focusable
            accessibilityRole="adjustable"
            accessibilityLabel="Browse lessons"
            accessibilityHint="Adjust to a lesson, then activate to open its preview"
            aria-valuemin={1}
            aria-valuemax={lessons.length}
            aria-valuenow={lessonIndex + 1}
            aria-valuetext={lesson.topic}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
            onAccessibilityTap={showLesson}
            onAccessibilityAction={({ nativeEvent: { actionName } }) => {
              if (actionName === 'increment') previewLesson(lessonIndex + 1);
              if (actionName === 'decrement') previewLesson(lessonIndex - 1);
              if (actionName === 'activate') showLesson();
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              setPreview(null);
            }}
            testID="lesson-dial"
            style={[
              styles.handle,
              webDial,
              {
                left: (handlePoint.x / VIEW_WIDTH) * width - HANDLE / 2,
                top: (handlePoint.y / VIEW_HEIGHT) * height - HANDLE / 2,
              },
            ]}
          >
            <View testID="gauge-tip-dot" style={[styles.knob, focused && styles.knobFocused]}>
              <View style={styles.knobCenter} />
            </View>
          </View>
        )}
      </View>
      <View style={styles.dialCaption}>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Learning progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={progressDescription}
          style={styles.percentPill}
        >
          <Text style={[styles.percent, typography.label]}>
            {percent}% complete
          </Text>
        </View>
        {preview !== null && lesson && (
          <Text numberOfLines={2} style={[styles.preview, typography.label]}>{lesson.topic}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  handle: {
    position: 'absolute',
    width: HANDLE,
    height: HANDLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  knob: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: HOME_COLORS.ink,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  knobFocused: { borderColor: HOME_COLORS.cream },
  knobCenter: { width: 9, height: 9, borderRadius: 5, backgroundColor: HOME_COLORS.cream },
  dialCaption: { alignItems: 'center', paddingHorizontal: 18, marginTop: -12 },
  percentPill: {
    backgroundColor: HOME_COLORS.deepTeal,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  percent: { color: HOME_COLORS.cream, fontSize: 16 },
  preview: { color: HOME_COLORS.ink, fontSize: 14, textAlign: 'center', paddingTop: 4 },
});
