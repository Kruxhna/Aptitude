export type OnboardingStepNumber = 1 | 2 | 3 | 4 | 5;

export const ONBOARDING_STEPS: ReadonlyArray<{ step: OnboardingStepNumber; label: string }> = [
  { step: 1, label: 'Account Setup' },
  { step: 2, label: 'Placement Test' },
  { step: 3, label: 'Diagnostic Results' },
  { step: 4, label: 'Daily Goal' },
  { step: 5, label: 'Meet Sprinty' },
];

export const ONBOARDING_COLORS = {
  canvasBg: '#FAF9F5',
  cardBg: '#FFFFFF',
  surfaceTint: '#F8FAFC',
  letterBadgeBg: '#F1F5F9',
  borderSubtle: '#E2E8F0',
  textPrimary: '#0F172A',
  textBody: '#1E293B',
  textLabel: '#334155',
  textSecondary: '#64748B',
  ctaAuthBlue: '#1D7AFC',
  ctaAuthBluePressed: '#1565D8',
  ctaTeal: '#0EB5A3',
  ctaTealPressed: '#0B9687',
  selectedTealBg: '#E9FAF7',
  selectedTealBorder: '#0EB5A3',
  progressAmber: '#F59E0B',
  progressTrack: '#E5E7EB',
  statusCorrect: '#10B981',
  statusWrong: '#EF4444',
  errorBg: '#FEF2F2',
  errorBorder: '#FECACA',
  errorText: '#B42318',
  dotInactive: '#CBD5E1',
  sprintyGlowTop: '#E6F9F5',
  goalQuickBg: '#FEF3C7',
  goalQuickIcon: '#D97706',
  goalStandardBg: '#DBEAFE',
  goalStandardIcon: '#2563EB',
  goalDeepBg: '#FFEDD5',
  goalDeepIcon: '#EA580C',
} as const;

export const SKILL_BADGES = {
  verbal: { label: 'Verbal', fg: '#9333EA', bg: '#F3E8FF' },
  quantitative: { label: 'Quantitative', fg: '#7C3AED', bg: '#EDE9FE' },
  logical: { label: 'Logical', fg: '#EF4444', bg: '#FEE2E2' },
  spatial: { label: 'Spatial', fg: '#10B981', bg: '#D1FAE5' },
} as const;

export type OnboardingSkillKey = keyof typeof SKILL_BADGES;

export function getSkillBadge(skill?: string | null) {
  const key = String(skill || 'quantitative').toLowerCase() as OnboardingSkillKey;
  return SKILL_BADGES[key] || SKILL_BADGES.quantitative;
}
