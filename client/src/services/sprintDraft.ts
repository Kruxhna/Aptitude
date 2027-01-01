import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SprintSession } from '../api';
import type { QuizResponseRecord } from './quizAnswer';

export interface SprintDraft {
  session: SprintSession;
  responses: readonly QuizResponseRecord[];
  currentIndex: number;
  deadline: number | null;
  elapsedMs: number;
  hintLevel?: number;
  activeHintText?: string | null;
  eliminatedOptions?: number[];
  status: 'active' | 'pending' | 'saved' | 'rejected' | 'expired';
  reason?: string;
  attempts?: number;
  nextRetryAt?: number;
  paused?: boolean;
}

// One unresolved sprint per learner. Never read or auto-replay the anonymous v1 queue.
const key = (userId: string) => '@aptitude:sprint:v2:' + userId;
type Listener = (owner: string, value: SprintDraft | null) => void;
const listeners = new Set<Listener>();
export function onDraftChange(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// A background checkpoint must not finish after a more recent answer or discard.
let writes = Promise.resolve();
function write(userId: string, draft: SprintDraft | null) {
  writes = writes.catch(() => {}).then(async () => {
    if (draft) await AsyncStorage.setItem(key(userId), JSON.stringify(draft));
    else await AsyncStorage.removeItem(key(userId));
    listeners.forEach(listener => listener(userId, draft));
  });
  return writes;
}

export function saveDraft(userId: string, draft: SprintDraft): Promise<void> {
  return write(userId, draft);
}

export function discardDraft(userId: string) {
  return write(userId, null);
}

export async function loadDraft(userId: string): Promise<SprintDraft | null> {
  await writes.catch(() => {});
  const stored = await AsyncStorage.getItem(key(userId));
  if (!stored) return null;
  const draft = JSON.parse(stored) as SprintDraft;
  if (!draft?.session?.sprintId || !draft.session.questions?.length || !Array.isArray(draft.responses)) {
    throw new Error('Unreadable sprint draft.');
  }
  // A pending request may already have committed. Ask for its receipt even after expiry.
  if (draft.status === 'active' && Date.parse(draft.session.expiresAt) <= Date.now()) {
    return { ...draft, status: 'expired', reason: 'This session expired. Discard it to start a new sprint.' };
  }
  return draft;
}
