import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { SprintyMascot } from '../SprintyMascot';
import { useAccessibility } from '../../services/AccessibilityProvider';
import { useHomeTypography } from '../home/useHomeTypography';
import { svgHiddenProps } from '../svgHiddenProps';
import { OnboardingButton } from './OnboardingShell';
import {
  ONBOARDING_COLORS,
  getSkillBadge,
  type OnboardingSkillKey,
} from './onboardingTheme';

export interface DiagnosticResultsViewProps {
  results: {
    totalCorrect?: number;
    totalQuestions?: number;
    initialElo?: Record<string, number>;
    skillBreakdown?: Record<string, { correct?: boolean; prompt?: string }>;
  };
  onContinue: () => void;
}

const SKILLS: Array<OnboardingSkillKey | 'mixed'> = [
  'verbal',
  'quantitative',
  'logical',
  'spatial',
  'mixed',
];

function SkillTileIcon({ skill, color }: { skill: OnboardingSkillKey | 'mixed'; color: string }) {
  const iconSkill = skill === 'mixed' ? 'quantitative' : skill;
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" {...svgHiddenProps}>
      {iconSkill === 'verbal' && (
        <Path
          d="M5 5h14v10H9l-4 4V5Z"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {iconSkill === 'quantitative' && (
        <>
          <Rect x={4} y={13} width={4} height={7} rx={1} fill={color} />
          <Rect x={10} y={9} width={4} height={11} rx={1} fill={color} />
          <Rect x={16} y={5} width={4} height={15} rx={1} fill={color} />
        </>
      )}
      {iconSkill === 'logical' && (
        <Path
          d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.5 10.9c.7.5 1 1.2 1 2.1h5c0-.9.3-1.6 1-2.1A6 6 0 0 0 12 3Z"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {iconSkill === 'spatial' && (
        <>
          <Path
            d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <Path d="M12 12v9m0-9 8-4.5M12 12 4 7.5" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        </>
      )}
    </Svg>
  );
}

export function DiagnosticResultsView({ results, onContinue }: DiagnosticResultsViewProps) {
  const { colors: themeColors, isDark, fontFamily } = useAccessibility();
  const typography = useHomeTypography(fontFamily);

  const totalCorrect = Number(results.totalCorrect ?? 0);
  const totalQuestions = Number(results.totalQuestions ?? 5);

  const textPrimary = isDark ? themeColors.textDark : ONBOARDING_COLORS.textPrimary;
  const textSecondary = isDark ? themeColors.textMuted : ONBOARDING_COLORS.textSecondary;
  const tileBg = isDark ? themeColors.backgroundSoft : ONBOARDING_COLORS.cardBg;
  const tileBorder = isDark ? themeColors.border : ONBOARDING_COLORS.borderSubtle;

  return (
    <View style={styles.root}>
      <View style={styles.heroWrap}>
        <View
          pointerEvents="none"
          style={styles.confettiWrap}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg width={180} height={110} viewBox="0 0 180 110" fill="none" {...svgHiddenProps}>
            <Path d="M26 28l4 8m-6-2 8-4" stroke="#F59E0B" strokeWidth={2.5} strokeLinecap="round" />
            <Path d="M150 22l4 8m-6-2 8-4" stroke="#0EB5A3" strokeWidth={2.5} strokeLinecap="round" />
            <Path d="M18 74l6 2" stroke="#9333EA" strokeWidth={2.5} strokeLinecap="round" />
            <Path d="M156 68l7 3" stroke="#EF4444" strokeWidth={2.5} strokeLinecap="round" />
            <Path d="M40 16h1" stroke="#3B82F6" strokeWidth={4} strokeLinecap="round" />
            <Path d="M136 14h1" stroke="#10B981" strokeWidth={4} strokeLinecap="round" />
            <Path d="M148 88h1" stroke="#F59E0B" strokeWidth={4} strokeLinecap="round" />
            <Path d="M32 90h1" stroke="#EC4899" strokeWidth={4} strokeLinecap="round" />
          </Svg>
        </View>
        <SprintyMascot size="lg" overrideEmotion="EXCITED_JUMP" />
      </View>

      <Text style={[styles.title, typography.heading, { color: textPrimary }]}>
        Diagnostic Complete! 🎯
      </Text>
      <Text style={[styles.subtitle, typography.body, { color: textSecondary }]}>
        {totalCorrect}/{totalQuestions} correct
      </Text>

      <View style={styles.grid}>
        {SKILLS.map((skill) => {
          const badge =
            skill === 'mixed'
              ? { label: 'Mixed', bg: '#E0F2FE', fg: '#0284C7' }
              : getSkillBadge(skill);
          const elo =
            skill === 'mixed'
              ? null
              : Math.round(Number(results.initialElo?.[skill] ?? 1200));
          const breakdown = results.skillBreakdown?.[skill];
          if (skill === 'mixed' && !breakdown) return null;
          const isCorrect = breakdown?.correct === true;
          const hasResult = typeof breakdown?.correct === 'boolean';

          return (
            <View
              key={skill}
              testID={`diagnostic-card-${skill}`}
              style={[styles.skillCard, { backgroundColor: tileBg, borderColor: tileBorder }]}
            >
              <View style={[styles.iconTile, { backgroundColor: badge.bg }]}>
                <SkillTileIcon skill={skill} color={badge.fg} />
              </View>
              <Text style={[styles.skillLabel, typography.body, { color: textSecondary }]}>
                {badge.label}
              </Text>
              <Text style={[styles.eloValue, typography.heading, { color: textPrimary }]}>
                {elo !== null ? elo : isCorrect ? 'Pass' : 'Review'}
              </Text>
              {hasResult ? (
                <Text
                  style={[
                    styles.statusText,
                    typography.label,
                    {
                      color: isCorrect
                        ? ONBOARDING_COLORS.statusCorrect
                        : ONBOARDING_COLORS.statusWrong,
                    },
                  ]}
                >
                  {isCorrect ? 'Correct ✓' : '✕ Incorrect'}
                </Text>
              ) : (
                <Text style={[styles.statusText, typography.body, { color: textSecondary }]}>
                  Baseline set
                </Text>
              )}
            </View>
          );
        })}
      </View>

      <OnboardingButton label="Continue" variant="teal" onPress={onContinue} testID="results-continue" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    alignItems: 'center',
  },
  heroWrap: {
    height: 128,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  confettiWrap: {
    position: 'absolute',
    width: 180,
    height: 110,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 22,
    textAlign: 'center',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 22,
  },
  grid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
    marginBottom: 24,
  },
  skillCard: {
    width: '48%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  iconTile: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  skillLabel: {
    fontSize: 13,
    marginBottom: 2,
  },
  eloValue: {
    fontSize: 22,
    marginBottom: 6,
  },
  statusText: {
    fontSize: 12,
  },
});
