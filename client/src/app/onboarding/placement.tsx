import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { api, PlacementQuestion, resolveAssetUrl } from '../../api';
import { SpriteAnimator } from '../../components/SpriteAnimator';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useFeedback } from '../../services/FeedbackProvider';
import { useHomeTypography } from '../../components/home/useHomeTypography';
import { OnboardingButton, OnboardingShell } from '../../components/onboarding/OnboardingShell';
import { DiagnosticResultsView } from '../../components/onboarding/DiagnosticResultsView';
import { prefetchQuestionImages } from '../../services/imagePrefetch';
import {
  ONBOARDING_COLORS,
  getSkillBadge,
} from '../../components/onboarding/onboardingTheme';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

type ExtendedPlacementQuestion = PlacementQuestion & {
  type?: 'mcq' | 'numerical' | 'spatial';
  imagePath?: string | null;
};

export default function PlacementScreen() {
  const router = useRouter();
  const { colors: themeColors, isDark, isReducedMotionActive, fontFamily } = useAccessibility();
  const { feedback } = useFeedback();
  const typography = useHomeTypography(fontFamily);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [questions, setQuestions] = useState<ExtendedPlacementQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<
    Array<{ questionId: string; selectedIndex: number; timeMs: number }>
  >([]);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [numericInput, setNumericInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<any>(null);
  const questionStartTime = useRef(Date.now());
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const progressFraction = useSharedValue(0.2);

  useEffect(() => {
    void prefetchQuestionImages(questions[currentIndex + 1]);
  }, [questions, currentIndex]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [sessionRes, questionsRes] = await Promise.all([
          api.startPlacement(),
          api.getPlacementQuestions(),
        ]);
        if (!active) return;
        setSessionId(sessionRes.sessionId);
        const list = (questionsRes.questions || []) as ExtendedPlacementQuestion[];
        setQuestions(list);
        progressFraction.value = withTiming(list.length > 0 ? 1 / list.length : 1, {
          duration: isReducedMotionActive ? 0 : 350,
          easing: Easing.out(Easing.cubic),
        });
        questionStartTime.current = Date.now();
      } catch (err: any) {
        if (!active) return;
        if (err?.response?.status === 409) {
          router.replace('/onboarding/goals');
          return;
        }
        setLoadError('Could not load placement questions. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      cancelAnimation(progressFraction);
    };
  }, []);

  useEffect(() => {
    if (questions.length > 0 && !results) {
      questionStartTime.current = Date.now();
      const target = (currentIndex + 1) / questions.length;
      progressFraction.value = isReducedMotionActive
        ? target
        : withTiming(target, { duration: 280, easing: Easing.out(Easing.cubic) });
    }
  }, [currentIndex, questions.length, results, isReducedMotionActive]);

  const progressAnimStyle = useAnimatedStyle(() => ({
    width: `${Math.max(0, Math.min(1, progressFraction.value)) * 100}%`,
  }));

  const submitPlacement = useCallback(
    async (finalAnswers: Array<{ questionId: string; selectedIndex: number; timeMs: number }>) => {
      setSubmitting(true);
      try {
        const res = await api.submitPlacement({ sessionId, answers: finalAnswers });
        setResults(res);
      } catch (err) {
        console.error('Placement submit failed:', err);
        router.replace('/onboarding/goals');
      } finally {
        setSubmitting(false);
      }
    },
    [sessionId, router]
  );

  const commitAnswer = useCallback(
    (selectedIndex: number) => {
      const question = questions[currentIndex];
      if (!question || submitting) return;

      const elapsed = Math.max(0, Date.now() - questionStartTime.current);
      const nextAnswers = [
        ...answers,
        { questionId: question.id, selectedIndex, timeMs: elapsed },
      ];
      setAnswers(nextAnswers);
      setNumericInput('');

      const nextIndex = currentIndex + 1;
      if (nextIndex >= questions.length) {
        submitPlacement(nextAnswers);
        return;
      }

      setCurrentIndex(nextIndex);
      setSelectedOption(null);
    },
    [questions, currentIndex, answers, submitting, submitPlacement]
  );

  const handleSelectOption = (optionIndex: number) => {
    if (selectedOption !== null || submitting) return;
    setSelectedOption(optionIndex);
    feedback?.haptics?.lightTap?.();
    feedback?.audio?.buttonTap?.();

    advanceTimerRef.current = setTimeout(() => {
      commitAnswer(optionIndex);
    }, isReducedMotionActive ? 80 : 280);
  };

  const handleNumericSubmit = () => {
    if (submitting) return;
    const parsed = Number(numericInput.trim());
    commitAnswer(Number.isFinite(parsed) ? Math.round(parsed) : -1);
  };

  const textPrimary = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const textBody = isDark ? themeColors.text : ONBOARDING_COLORS.textBody;
  const textSecondary = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;
  const questionBg = isDark ? themeColors.backgroundSoft : ONBOARDING_COLORS.surfaceTint;
  const cardBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;
  const optionBg = isDark ? themeColors.card : ONBOARDING_COLORS.cardBg;
  const badgeBg = isDark ? themeColors.backgroundElement : ONBOARDING_COLORS.letterBadgeBg;

  if (loading || submitting) {
    return (
      <OnboardingShell currentStep={results ? 3 : 2}>
        <View style={styles.centerState}>
          <SpriteAnimator
            source={require('../../../assets/sprites/sprinty_idle_hover_sprite.png')}
            style={styles.stateMascot}
            frameCount={4}
            fps={8}
          />
          <Text style={[styles.stateTitle, typography.label, { color: textPrimary }]}>
            {submitting ? 'Analyzing your skill level...' : 'Preparing your diagnostic test...'}
          </Text>
          <ActivityIndicator size="large" color={ONBOARDING_COLORS.ctaTeal} />
        </View>
      </OnboardingShell>
    );
  }

  if (results) {
    return (
      <OnboardingShell currentStep={3}>
        <DiagnosticResultsView
          results={results}
          onContinue={() => router.replace('/onboarding/goals')}
        />
      </OnboardingShell>
    );
  }

  const question = questions[currentIndex];
  if (loadError || !question) {
    return (
      <OnboardingShell currentStep={2}>
        <View style={styles.centerState}>
          <Text style={[styles.stateTitle, typography.label, { color: textPrimary }]}>
            {loadError || 'No placement questions available right now.'}
          </Text>
          <OnboardingButton
            label="Continue to Daily Goal"
            variant="teal"
            onPress={() => router.replace('/onboarding/goals')}
          />
        </View>
      </OnboardingShell>
    );
  }

  const badge = getSkillBadge(question.skill);
  const imageUri = resolveAssetUrl(question.imagePath);
  const isNumerical = question.type === 'numerical' || !Array.isArray(question.options) || question.options.length === 0;

  return (
    <OnboardingShell currentStep={2}>
      <View style={styles.header}>
        <Text style={[styles.counter, typography.label, { color: textPrimary }]}>
          Question {currentIndex + 1} of {questions.length}
        </Text>
        <View style={[styles.progressTrack, { backgroundColor: isDark ? themeColors.border : ONBOARDING_COLORS.progressTrack }]}>
          <Animated.View style={[styles.progressFill, progressAnimStyle]} />
        </View>
      </View>

      <View
        style={[
          styles.questionCard,
          { backgroundColor: questionBg, borderColor: cardBorder },
        ]}
      >
        <View style={[styles.skillPill, { backgroundColor: badge.bg }]}>
          <Text style={[styles.skillPillText, typography.label, { color: badge.fg }]}>
            {badge.label.toUpperCase()}
          </Text>
        </View>

        <Text style={[styles.prompt, typography.label, { color: textPrimary }]}>
          {question.prompt}
        </Text>

        {imageUri ? (
          <Image
            source={{ uri: imageUri }}
            style={styles.spatialImage}
            contentFit="contain"
            accessibilityLabel="Placement question figure"
          />
        ) : null}
      </View>

      {isNumerical ? (
        <View style={styles.numericWrap}>
          <TextInput
            style={[
              styles.numericInput,
              typography.body,
              { backgroundColor: optionBg, borderColor: cardBorder, color: textPrimary },
            ]}
            keyboardType="numeric"
            placeholder="Enter your numeric answer"
            placeholderTextColor={textSecondary}
            value={numericInput}
            onChangeText={setNumericInput}
            onSubmitEditing={handleNumericSubmit}
          />
          <OnboardingButton
            label="Submit Answer"
            variant="teal"
            disabled={!numericInput.trim()}
            onPress={handleNumericSubmit}
          />
        </View>
      ) : (
        <View style={styles.optionsWrap}>
          {question.options.map((option, idx) => {
            const isSelected = selectedOption === idx;
            return (
              <Pressable
                key={idx}
                testID={`placement-option-${idx}`}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected, disabled: selectedOption !== null }}
                disabled={selectedOption !== null}
                onPress={() => handleSelectOption(idx)}
                style={({ pressed }) => [
                  styles.optionCard,
                  {
                    backgroundColor:
                      isSelected || pressed ? ONBOARDING_COLORS.selectedTealBg : optionBg,
                    borderColor:
                      isSelected || pressed ? ONBOARDING_COLORS.selectedTealBorder : cardBorder,
                  },
                ]}
              >
                <View
                  style={[
                    styles.letterBadge,
                    {
                      backgroundColor: isSelected ? ONBOARDING_COLORS.ctaTeal : badgeBg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.letterText,
                      typography.label,
                      { color: isSelected ? '#FFFFFF' : textSecondary },
                    ]}
                  >
                    {OPTION_LETTERS[idx] || String(idx + 1)}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.optionText,
                    isSelected ? typography.label : typography.body,
                    { color: isSelected ? ONBOARDING_COLORS.textPrimary : textBody },
                  ]}
                >
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </OnboardingShell>
  );
}

const styles = StyleSheet.create({
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 16,
  },
  stateMascot: {
    width: 96,
    height: 96,
  },
  stateTitle: {
    fontSize: 16,
    textAlign: 'center',
  },
  header: {
    marginBottom: 18,
  },
  counter: {
    fontSize: 14,
    marginBottom: 10,
  },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: ONBOARDING_COLORS.progressAmber,
  },
  questionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  skillPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 12,
  },
  skillPillText: {
    fontSize: 11,
    letterSpacing: 0.7,
  },
  prompt: {
    fontSize: 15,
    lineHeight: 22,
  },
  spatialImage: {
    width: '100%',
    height: 160,
    marginTop: 12,
    borderRadius: 10,
  },
  optionsWrap: {
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
  },
  letterBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterText: {
    fontSize: 13,
  },
  optionText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  numericWrap: {
    gap: 12,
  },
  numericInput: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
});
