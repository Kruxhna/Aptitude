import React, { useEffect } from 'react';
import { TextInput, View, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { useFeedback } from '../services/FeedbackProvider';
import { useAccessibility } from '../services/AccessibilityProvider';
import { useTheme } from '../hooks/use-theme';

interface TimerBarProps {
  durationMs?: number;
  durationSeconds?: number;
  /** Absolute epoch ms deadline; prevents re-renders, hints, or backgrounding from resetting the clock. */
  deadlineMs?: number | null;
  onTimeUp?: () => void;
  onTimeOut?: () => void;
  onCriticalThreshold?: () => void;
  isPaused?: boolean;
  isActive?: boolean;
  /** If true, play a tick sound each second in the final 5s. Default: true. */
  tickAudioEnabled?: boolean;
}

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

/** Numeric countdown derived from the shared timer progress on the UI thread. */
export function TimerCountdown({ durationSeconds, progress }: { durationSeconds: number; progress: SharedValue<number> }) {
  const remaining = useDerivedValue(() => Math.max(0, Math.ceil(durationSeconds * progress.value)));
  const animatedProps = useAnimatedProps(() => ({ text: String(remaining.value) }));

  return (
    <AnimatedTextInput
      // Reanimated animates TextInput's native `text` prop, which RN omits from
      // the public TextInputProps type because it is normally uncontrolled.
      animatedProps={animatedProps as any}
      editable={false}
      caretHidden
      accessible
      accessibilityLabel={`${durationSeconds} second sprint timer`}
      accessibilityRole="timer"
      style={styles.countdown}
    />
  );
}

export function TimerBar({
  durationMs,
  durationSeconds,
  deadlineMs,
  onTimeUp,
  onTimeOut,
  onCriticalThreshold,
  isPaused = false,
  isActive = true,
  tickAudioEnabled = true,
}: TimerBarProps) {
  const progress = useSharedValue(1);
  const pulseOpacity = useSharedValue(1);
  const { feedback } = useFeedback();
  const theme = useTheme();

  let isReducedMotion = false;
  try {
    const acc = useAccessibility();
    isReducedMotion = acc.isReducedMotionActive;
  } catch {
    // TimerBar can also be used outside the accessibility provider.
  }

  const totalMs = durationMs || (durationSeconds ? durationSeconds * 1000 : 30000);
  const totalSeconds = Math.max(1, Math.ceil(totalMs / 1000));
  const timeUpCallback = onTimeUp || onTimeOut;

  useEffect(() => {
    const remainingMs =
      typeof deadlineMs === 'number'
        ? Math.max(0, deadlineMs - Date.now())
        : totalMs;
    const startRatio = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
    progress.value = startRatio;
    pulseOpacity.value = 1;
    if (!isPaused && isActive) {
      if (remainingMs <= 0) {
        if (timeUpCallback) timeUpCallback();
        return;
      }
      progress.value = withTiming(0, { duration: remainingMs, easing: Easing.linear }, (finished) => {
        if (finished && timeUpCallback) runOnJS(timeUpCallback)();
      });
    }
  }, [totalMs, deadlineMs, isPaused, isActive, timeUpCallback, progress, pulseOpacity]);

  // Threshold detection and second boundaries run from the animated clock, so
  // there is no JS interval or per-frame React state update during play.
  useAnimatedReaction(
    () => Math.ceil(totalSeconds * progress.value),
    (secondsLeft, previousSecondsLeft) => {
      if (previousSecondsLeft === null || secondsLeft >= previousSecondsLeft) return;
      const criticalAt = Math.ceil(totalSeconds * 0.2);
      if (previousSecondsLeft > criticalAt && secondsLeft <= criticalAt) {
        if (onCriticalThreshold) runOnJS(onCriticalThreshold)();
        if (!isReducedMotion) {
          pulseOpacity.value = withRepeat(
            withSequence(withTiming(0.4, { duration: 250 }), withTiming(1, { duration: 250 })),
            -1,
            true
          );
        }
      }
      const warningAt = Math.min(5, totalSeconds);
      if (previousSecondsLeft > warningAt && secondsLeft <= warningAt) {
        runOnJS(feedback.haptics.warningNotification)();
        if (tickAudioEnabled) runOnJS(feedback.audio.timerTick)();
      } else if (secondsLeft < previousSecondsLeft && secondsLeft <= 5 && tickAudioEnabled) {
        runOnJS(feedback.audio.timerTick)();
      }
    },
    [totalSeconds, onCriticalThreshold, isReducedMotion, tickAudioEnabled, feedback, pulseOpacity]
  );

  const animatedStyle = useAnimatedStyle(() => {
    const bgColor = interpolateColor(
      progress.value,
      [0, 0.2, 0.5, 1],
      [theme.duoRed, theme.duoRed, theme.duoGold, theme.duoGreen]
    );

    return {
      width: `${progress.value * 100}%`,
      backgroundColor: bgColor,
      opacity: progress.value < 0.2 && !isReducedMotion ? pulseOpacity.value : 1,
    };
  });

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.track,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: theme.cardBorder,
          },
        ]}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Time remaining in sprint"
        accessibilityValue={{ min: 0, max: 100 }}
      >
        <Animated.View style={[styles.fill, animatedStyle]} />
      </View>
      <TimerCountdown durationSeconds={totalSeconds} progress={progress} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' },
  track: {
    flex: 1,
    height: 10,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    marginVertical: 8,
  },
  fill: { height: '100%', borderRadius: 8 },
  countdown: { width: 28, padding: 0, color: '#666', textAlign: 'right', fontVariant: ['tabular-nums'] },
});
