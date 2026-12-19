export type MascotEmotion =
  | 'IDLE_HOVER'       // Standard floating bob
  | 'EXCITED_JUMP'     // Correct answers, level-up milestones, streaks
  | 'SAD_HEADSHAKE'    // Incorrect answers / mistakes
  | 'WORRIED_SWEAT'    // Critical timer threshold (< 20% time)
  | 'SLEEPING_ZZZ';    // Inactive > 48 hours

export type CostumeId =
  | 'DEFAULT'
  | 'GOLDEN_CROWN'
  | 'NERD_GLASSES'
  | 'SUPERHERO_CAPE'
  | 'WIZARD_HAT'
  | 'SPACE_HELMET';

/**
 * Legacy costume IDs persisted in older client caches mapped to canonical IDs.
 */
export const COSTUME_ID_ALIASES: Record<string, CostumeId> = {
  ASTRONAUT_HELMET: 'SPACE_HELMET',
  GRAD_CAP: 'GOLDEN_CROWN',
};

export function normalizeCostumeId(costumeId?: string | null): CostumeId {
  if (!costumeId) return 'DEFAULT';
  return (COSTUME_ID_ALIASES[costumeId] || costumeId) as CostumeId;
}

export interface CostumeCatalogItem {
  id: CostumeId;
  name: string;
  description: string;
  priceGems: number;
  icon: string;
  category: 'HEAD' | 'FACE' | 'BACK';
  slot?: 'HEAD' | 'FACE' | 'BACK';
  isUnlocked: boolean;
  isEquipped: boolean;
}

export interface MascotState {
  emotion: MascotEmotion;
  activeCostume: CostumeId;
  unlockedCostumes: CostumeId[];
  lastActiveAt?: string | null;
}
