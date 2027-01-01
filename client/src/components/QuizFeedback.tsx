import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Question, SprintCheck } from '../api';
import { ThemedText } from './themed-text';
import { SpringPressable } from './SpringPressable';
import { useTheme } from '../hooks/use-theme';

interface QuizFeedbackProps {
  question: Question;
  check?: SprintCheck;
  checking: boolean;
  failed: boolean;
  onRetry: () => void;
  onContinue: () => void;
}

export function QuizFeedback({ question, check, checking, failed, onRetry, onContinue }: QuizFeedbackProps) {
  const theme = useTheme();
  const answer = check?.correctAnswer;
  const label = question.type !== 'numerical' && typeof answer === 'number'
    ? question.options?.[answer] ?? 'Option ' + String.fromCharCode(65 + answer)
    : answer;
  const title = checking ? 'Checking answer…' : failed ? 'Could not check your answer.'
    : check ? check.correct ? 'Correct' : 'Incorrect' : 'Answer recorded';
  return (
    <View style={[styles.panel, { backgroundColor: theme.card,
      borderColor: check ? (check.correct ? theme.duoGreen : theme.duoRed) : theme.cardBorder }]}>
      <ThemedText accessibilityLiveRegion="polite" weight="800">{title}</ThemedText>
      {check && <>
        {!check.correct && <ThemedText weight="700">Correct answer: {label}</ThemedText>}
        {!!check.wrongAnswerExplanation && <ThemedText>{check.wrongAnswerExplanation}</ThemedText>}
        <ThemedText>{check.explanation}</ThemedText>
      </>}
      {!checking && <SpringPressable accessibilityRole="button"
        style={[styles.action, { backgroundColor: theme.text }]} onPress={failed ? onRetry : onContinue}>
        <ThemedText weight="800" style={{ color: theme.background }}>{failed ? 'Retry check' : 'Continue'}</ThemedText>
      </SpringPressable>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12, borderWidth: 2, borderRadius: 18, padding: 16 },
  action: { minHeight: 48, borderRadius: 14, padding: 12 },
});
