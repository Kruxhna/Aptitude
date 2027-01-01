import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { SkillBadge } from './SkillBadge';
import { ThemedText } from './themed-text';
import { Question, resolveAssetUrl } from '../api';
import { useTheme } from '../hooks/use-theme';
import { prefetchQuestionImages } from '../services/imagePrefetch';
import { parseNumericInput } from '../services/quizAnswer';
import { SpringPressable } from './SpringPressable';

interface QuestionCardProps {
  question: Question;
  nextQuestion?: Question;
  onAnswer: (answer: number) => void;
  selectedAnswer?: string | number | null;
  eliminatedOptions?: number[];
  activeHint?: string | null;
  disabled?: boolean;
}

export function QuestionCard({
  question, nextQuestion, onAnswer, selectedAnswer, eliminatedOptions = [], activeHint, disabled,
}: QuestionCardProps) {
  const [input, setInput] = useState('');
  const theme = useTheme();
  const locked = disabled || selectedAnswer != null;
  const numerical = question.type === 'numerical';
  const imageChoices = !!question.imageOptions?.length;
  const choices = (imageChoices ? question.imageOptions : question.options) ?? [];
  const numericValue = parseNumericInput(input);
  const promptImage = resolveAssetUrl(question.imagePath);

  useEffect(() => { setInput(''); }, [question._id, question.id]);
  useEffect(() => { void prefetchQuestionImages(nextQuestion); }, [nextQuestion]);

  const select = (index: number) => {
    if (!locked && !eliminatedOptions.includes(index)) onAnswer(index);
  };
  useEffect(() => {
    if (Platform.OS !== 'web' || numerical || locked) return;
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          target?.isContentEditable || target?.closest?.('input, textarea, [role="dialog"], [aria-modal="true"]') ||
          !/^[1-4]$/.test(event.key)) return;
      const index = Number(event.key) - 1;
      if (index < choices.length) {
        event.preventDefault();
        select(index);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  const submitNumber = () => {
    if (!locked && numericValue !== undefined) {
      Keyboard.dismiss();
      onAnswer(numericValue);
    }
  };
  const card = { backgroundColor: theme.card, borderColor: theme.cardBorder };

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <SkillBadge skill={question.skill} />
        {question.topic ? <ThemedText type="smallBold">{question.topic}</ThemedText> : null}
      </View>
      <ThemedText type="subtitle">{question.prompt || question.text}</ThemedText>
      {promptImage && <Image source={{ uri: promptImage }} style={styles.image} contentFit="contain" />}
      {activeHint ? <View style={[styles.box, card]}>
        <ThemedText weight="800">Hint</ThemedText>
        <ThemedText>{activeHint}</ThemedText>
      </View> : null}
      {numerical ? <>
        <TextInput
          style={[styles.box, { ...card, color: theme.text, fontSize: 18 }]}
          value={typeof selectedAnswer === 'number' ? String(selectedAnswer) : input}
          onChangeText={setInput}
          keyboardType="numeric"
          placeholder="Type your answer..."
          placeholderTextColor={theme.textMuted}
          editable={!locked}
          onSubmitEditing={submitNumber}
          accessibilityLabel="Numerical answer input"
          accessibilityHint="Enter a number and press Check to submit"
        />
        {!locked && <SpringPressable style={[styles.box, card]} onPress={submitNumber}
          disabled={numericValue === undefined} accessibilityLabel="Check answer">
          <ThemedText weight="800">Check</ThemedText>
        </SpringPressable>}
      </> : <View style={[styles.content, imageChoices && styles.grid]} accessibilityRole="radiogroup">
        {choices.map((choice, index) => {
          const letter = String.fromCharCode(65 + index);
          const label = imageChoices ? 'Option ' + letter : 'Option ' + letter + ': ' + choice;
          const checked = selectedAnswer === index;
          const eliminated = eliminatedOptions.includes(index);
          const activate = () => select(index);
          return (
            <SpringPressable key={index} disabled={locked || eliminated}
              accessible accessibilityRole="radio"
              accessibilityLabel={label + (eliminated ? ', eliminated' : '')}
              accessibilityState={{ checked, disabled: !!locked || eliminated }}
              onPress={activate} onAccessibilityTap={activate}
              style={[styles.box, styles.choice, card, imageChoices && styles.tile,
                checked && { borderColor: theme.primary, backgroundColor: theme.backgroundElement }]}>
              <ThemedText weight="800">{checked ? '● ' : ''}{letter}</ThemedText>
              {imageChoices
                ? <Image source={{ uri: resolveAssetUrl(choice) }} style={styles.tileImage} contentFit="contain" />
                : <ThemedText style={[styles.label, eliminated && styles.eliminated]}>{choice}</ThemedText>}
              {eliminated && <ThemedText type="small">Eliminated</ThemedText>}
            </SpringPressable>
          );
        })}
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  box: { borderWidth: 2, borderRadius: 16, padding: 14 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { flex: 1 },
  eliminated: { textDecorationLine: 'line-through' },
  image: { width: '100%', height: 180 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { flexDirection: 'column', width: '47%' },
  tileImage: { width: '100%', height: 100 },
});
