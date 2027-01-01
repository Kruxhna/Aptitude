import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { resolveAssetUrl, type SprintResult } from '../../api';
import { colors, duo } from '../../theme';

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
  footer?: React.ReactNode;
}

export function AnswerReview({ item, footer }: AnswerReviewProps) {
  const promptImg = resolveAssetUrl(item.imagePath);
  const seconds = Math.round(((item.activeMs ?? item.timeMs) || 0) / 1000);
  const statusLabel = item.correct
    ? '✓ Correct'
    : item.userAnswer === 'SKIPPED'
    ? '↷ Skipped'
    : item.userAnswer === null || item.userAnswer === undefined
    ? '⏱ Timed out'
    : '✗ Incorrect';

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
});
