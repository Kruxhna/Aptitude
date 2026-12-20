export interface BadgeDefinition {
  id: string;
  title: string;
  description: string;
  icon: string;
  gemReward: number;
  target?: number;
}

export const ACHIEVEMENT_BADGES: BadgeDefinition[] = [
  {
    id: 'NIGHT_OWL',
    title: 'Night Owl',
    description: 'Complete a sprint between 11 PM and 2 AM in your local timezone.',
    icon: '🦉',
    gemReward: 20,
  },
  {
    id: 'SPEED_DEMON',
    title: 'Speed Demon',
    description: 'Score 100% accuracy with swift responses on every question.',
    icon: '⚡',
    gemReward: 25,
  },
  {
    id: 'STREAK_7',
    title: '7-Day Champion',
    description: 'Maintain a 7-day active practice streak.',
    icon: '🔥',
    gemReward: 50,
    target: 7,
  },
  {
    id: 'STREAK_30',
    title: 'Monthly Legend',
    description: 'Maintain a 30-day active practice streak.',
    icon: '👑',
    gemReward: 150,
    target: 30,
  },
  {
    id: 'FLAWLESS_QUANT',
    title: 'Quantitative Prodigy',
    description: 'Achieve 100% accuracy on a Quantitative sprint.',
    icon: '📐',
    gemReward: 30,
  },
  {
    id: 'GLADIATOR_10',
    title: 'Arena Gladiator',
    description: 'Win 10 live 1v1 aptitude battles.',
    icon: '⚔️',
    gemReward: 100,
    target: 10,
  },
];

export interface AchievementView extends BadgeDefinition {
  earned: boolean;
  unlockedAt: string | null;
  progressCurrent: number;
  progressTarget: number;
  progressPercent: number;
  progressLabel: string;
}

export function buildAchievementViews(params: {
  unlocked: Array<{ id: string; unlockedAt?: string }>;
  currentStreak: number;
  battleWins: number;
}): AchievementView[] {
  const unlockedMap = new Map(params.unlocked.map((a) => [a.id, a]));

  return ACHIEVEMENT_BADGES.map((badge) => {
    const match = unlockedMap.get(badge.id);
    const earned = Boolean(match);
    let progressCurrent = earned ? 1 : 0;
    let progressTarget = 1;

    if (badge.id === 'STREAK_7' || badge.id === 'STREAK_30') {
      progressTarget = badge.target ?? 7;
      progressCurrent = earned ? progressTarget : Math.min(progressTarget, Math.max(0, params.currentStreak));
    } else if (badge.id === 'GLADIATOR_10') {
      progressTarget = badge.target ?? 10;
      progressCurrent = earned ? progressTarget : Math.min(progressTarget, Math.max(0, params.battleWins));
    }

    const progressPercent = Math.round((progressCurrent / progressTarget) * 100);
    const progressLabel =
      progressTarget > 1
        ? `${progressCurrent} / ${progressTarget}`
        : earned
          ? 'Completed'
          : '0 / 1';

    return {
      ...badge,
      earned,
      unlockedAt: match?.unlockedAt ?? null,
      progressCurrent,
      progressTarget,
      progressPercent,
      progressLabel,
    };
  });
}
