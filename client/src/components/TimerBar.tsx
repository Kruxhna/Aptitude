import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { ThemedText } from './themed-text';
import { useTheme } from '../hooks/use-theme';

interface TimerBarProps {
  deadline?: number;
  durationSeconds: number;
  onTimeOut: () => void;
  isPaused?: boolean;
  isActive?: boolean;
}

// Sprints own the deadline. Battle mounts a fresh bar per question.
export function TimerBar({ deadline, durationSeconds, onTimeOut, isPaused, isActive = true }: TimerBarProps) {
  const theme = useTheme();
  const [battleEnd] = useState(() => Date.now() + durationSeconds * 1000);
  const end = deadline ?? battleEnd;
  const [now, setNow] = useState(Date.now);
  const latest = useRef(onTimeOut);
  latest.current = onTimeOut;

  useEffect(() => {
    if (isPaused || !isActive) return;
    let fired = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      if (fired || AppState.currentState === 'background') return;
      const time = Date.now();
      setNow(time);
      if (time >= end) {
        fired = true;
        latest.current();
      } else {
        timer = setTimeout(tick, ((end - time - 1) % 1000) + 1);
      }
    };
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') tick();
      else clearTimeout(timer);
    });
    tick();
    return () => { clearTimeout(timer); listener.remove(); };
  }, [end, isPaused, isActive]);

  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  const fraction = Math.min(1, seconds / durationSeconds);
  return (
    <View style={styles.row}>
      <View style={[styles.track, { backgroundColor: theme.backgroundElement }]}>
        <View style={{ width: `${fraction * 100}%`, height: '100%',
          backgroundColor: fraction < 0.2 ? theme.duoRed : theme.primary }} />
      </View>
      <ThemedText accessibilityRole="timer" accessibilityLabel={`${seconds} seconds remaining`}
        style={{ fontVariant: ['tabular-nums'] }}>{seconds}s</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { height: 10, flex: 1, borderRadius: 8, overflow: 'hidden' },
});
