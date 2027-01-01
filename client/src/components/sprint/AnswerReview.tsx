import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { api, resolveAssetUrl, type SprintResult } from '../../api';
import { colors, duo } from '../../theme';

const MISTAKE_TAGS = ['concept gap', 'calculation', 'misread', 'ran out of time'] as const;

export function formatAnswerChoice(
  value: SprintResult['userAnswer'] | SprintResult['correctAnswer'],
  item: Pick<SprintResult, 'type' | 'options' | 'imageOptions'>
): string {
  if (value === null || value === undefined) return 'Timed out';
  if (value === 'SKIPPED') return 'Skipped';
  const numIdx =
    typeof value === 'number' && Number.isInteger(value)
      ? value
      : typeof value === 'string' && /^\s*\d+\s*$/.test(value)
      ? Number(value.trim())
      : NaN;
  if (item.type === 'mcq' && Array.isArray(item.options) && Number.isInteger(numIdx) && numIdx >= 0 && numIdx < item.options.length) {
    return `${String.fromCharCode(65 + numIdx)} · ${item.options[numIdx]}`;
  }
  if (item.type === 'spatial' && Array.isArray(item.imageOptions) && Number.isInteger(numIdx) && numIdx >= 0 && numIdx < item.imageOptions.length) {
    return String.fromCharCode(65 + numIdx);
  }
  return String(value);
}

export interface AnswerReviewProps {
  item: SprintResult;
  sprintId?: string | null;
  initialSaved?: boolean;
  initialReported?: boolean;
  initialReason?: string | null;
  onRetryMissed?: () => void;
  footer?: React.ReactNode;
}

export function AnswerReview({
  item,
  sprintId,
  initialSaved = false,
  initialReported = false,
  initialReason = null,
  onRetryMissed,
  footer,
}: AnswerReviewProps) {
  const [saved, setSaved] = useState(initialSaved);
  const [reported, setReported] = useState(initialReported);
  const [reason, setReason] = useState<string | null>(initialReason);
  const [saveError, setSaveError] = useState<string | null>(null);
  const promptImg = resolveAssetUrl(item.imagePath);
  const seconds = Math.round(((item.activeMs ?? item.timeMs) || 0) / 1000);
  const statusLabel = item.correct
    ? '✓ Correct'
    : item.userAnswer === 'SKIPPED'
    ? '↷ Skipped'
    : item.userAnswer === null || item.userAnswer === undefined
    ? '⏱ Timed out'
    : '✗ Incorrect';

  const patchReview = (
    patch: { saved?: boolean; reported?: boolean; reason?: string | null },
    rollback: () => void
  ) => {
    if (!sprintId) return;
    setSaveError(null);
    api.updateReviewItem(sprintId, item.questionId, patch).catch(() => {
      rollback();
      setSaveError('Could not save change. Check your connection and try again.');
    });
  };

  return (
    <View
      style={[
        styles.card,
        { borderLeftWidth: 4, borderLeftColor: item.correct ? colors.duoGreen : colors.duoRed },
      ]}
    >
      <View style={styles.header}>
        <Text
          style={[
            styles.status,
            { color: item.correct ? colors.duoGreenDark : colors.duoRedDark },
          ]}
        >
          {statusLabel} ({seconds}s)
        </Text>
        <Text style={styles.skill}>{String(item.skill || '').toUpperCase()}</Text>
      </View>

      {item.prompt ? <Text style={styles.prompt}>{item.prompt}</Text> : null}

      {promptImg ? (
        <Image source={{ uri: promptImg }} style={styles.promptImage} contentFit="contain" />
      ) : null}

      {item.type === 'spatial' && Array.isArray(item.imageOptions) && item.imageOptions.length > 0 ? (
        <View style={styles.imageGrid}>
          {item.imageOptions.map((img, idx) => {
            const uri = resolveAssetUrl(img);
            const isCorrect = idx === Number(item.correctAnswer);
            const isPicked = item.userAnswer === idx;
            return (
              <View
                key={idx}
                style={[
                  styles.imageTile,
                  isCorrect && { borderColor: colors.duoGreen },
                  isPicked && !isCorrect && { borderColor: colors.duoRed },
                ]}
              >
                <Text style={styles.tileLetter}>{String.fromCharCode(65 + idx)}</Text>
                {uri ? <Image source={{ uri }} style={styles.optionImage} contentFit="contain" /> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <Text style={styles.detail}>
        <Text style={styles.labelBold}>Your answer: </Text>
        {formatAnswerChoice(item.userAnswer, item)}
      </Text>

      {!item.correct ? (
        <Text style={styles.detail}>
          <Text style={styles.labelBold}>Correct: </Text>
          {formatAnswerChoice(item.correctAnswer, item)}
        </Text>
      ) : null}

      {item.explanation ? (
        <View style={styles.explanationBox}>
          <Text style={styles.explanationTitle}>Explanation:</Text>
          <Text style={styles.explanationText}>{item.explanation}</Text>
        </View>
      ) : null}

      {sprintId ? (
        <View style={styles.actionsBlock}>
          <View style={styles.actionRow}>
            {!item.correct && onRetryMissed ? (
              <Pressable
                style={styles.actionChip}
                accessibilityRole="button"
                accessibilityLabel="Retry missed"
                onPress={onRetryMissed}
              >
                <Text style={styles.actionChipText}>Retry missed</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={[styles.actionChip, saved && styles.actionChipActive]}
              accessibilityRole="button"
              accessibilityLabel="Save for later"
              onPress={() => {
                const prev = saved;
                const next = !prev;
                setSaved(next);
                patchReview({ saved: next }, () => setSaved(prev));
              }}
            >
              <Text style={styles.actionChipText}>{saved ? 'Saved' : 'Save for later'}</Text>
            </Pressable>
            <Pressable
              style={[styles.actionChip, reported && styles.actionChipWarn]}
              accessibilityRole="button"
              accessibilityLabel="Report question"
              onPress={() => {
                const prev = reported;
                const next = !prev;
                setReported(next);
                patchReview({ reported: next }, () => setReported(prev));
              }}
            >
              <Text style={styles.actionChipText}>{reported ? 'Reported' : 'Report question'}</Text>
            </Pressable>
          </View>
          <View style={styles.tagRow}>
            {MISTAKE_TAGS.map((tag) => {
              const active = reason === tag;
              return (
                <Pressable
                  key={tag}
                  style={[styles.tagChip, active && styles.tagChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    const prev = reason;
                    const next = active ? null : tag;
                    setReason(next);
                    patchReview({ reason: next }, () => setReason(prev));
                  }}
                >
                  <Text style={styles.tagText}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
          {saveError ? <Text style={styles.saveError}>{saveError}</Text> : null}
        </View>
      ) : null}

      {footer}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: duo.radiusCard,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    padding: 16,
    marginBottom: 12,
    gap: 6,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  status: { fontSize: 14, fontWeight: '700' },
  skill: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  prompt: { fontSize: 15, fontWeight: '600', color: colors.text, lineHeight: 21 },
  promptImage: { width: '100%', height: 140, marginVertical: 4 },
  imageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4 },
  imageTile: {
    width: '48%',
    aspectRatio: 1,
    borderWidth: 2,
    borderColor: colors.cardBorder,
    borderRadius: 12,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLetter: { position: 'absolute', top: 4, left: 6, fontSize: 11, fontWeight: '800', color: colors.textMuted },
  optionImage: { width: '82%', height: '82%' },
  detail: { color: colors.text, fontSize: 14 },
  labelBold: { fontWeight: '700', color: colors.textMuted },
  explanationBox: { backgroundColor: colors.backgroundSoft, borderRadius: duo.radiusProgress, padding: 10, marginTop: 4 },
  explanationTitle: { color: colors.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 2 },
  explanationText: { color: colors.text, fontSize: duo.fontCaption, lineHeight: 18 },
  actionsBlock: { gap: 8, marginTop: 6 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: '#FFFFFF',
  },
  actionChipActive: { backgroundColor: '#E9FAF7', borderColor: '#0EB5A3' },
  actionChipWarn: { backgroundColor: '#FEE2E2', borderColor: '#EF4444' },
  actionChipText: { fontSize: 12, fontWeight: '700', color: colors.text },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tagChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.backgroundSoft,
  },
  tagChipActive: { backgroundColor: '#FFE5B4' },
  tagText: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  saveError: { fontSize: 12, color: colors.duoRedDark, fontWeight: '600' },
});
