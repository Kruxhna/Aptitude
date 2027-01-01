import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SprintSession } from '../api';
import type { QuizResponseRecord } from './quizAnswer';

export type SprintDraftStatus = 'active' | 'pending' | 'saved' | 'rejected' | 'expired';

export interface SprintDraft {
  sprintId: string;
  sprintType: string;
  nodeId?: string | null;
  session: SprintSession;
  responses: QuizResponseRecord[];
  currentIndex: number;
  deadlineMs?: number | null;
  expiresAt?: string | null;
  status: SprintDraftStatus;
  reason?: string | null;
  updatedAt: number;
}

const DRAFT_KEY_PREFIX = '@gate_aptitude_draft_v1:';

function draftKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export async function saveDraft(userId: string, draft: SprintDraft): Promise<void> {
  if (!userId) throw new Error('Cannot save draft without a learner identity');
  await AsyncStorage.setItem(
    draftKey(userId),
    JSON.stringify({ ...draft, updatedAt: Date.now() })
  );
}

export async function loadDraft(userId: string): Promise<SprintDraft | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.sprintId === 'string' ? (parsed as SprintDraft) : null;
  } catch {
    return null;
  }
}

export async function clearDraft(userId: string): Promise<void> {
  if (!userId) return;
  await AsyncStorage.removeItem(draftKey(userId));
}
