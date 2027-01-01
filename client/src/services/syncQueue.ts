import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { api } from '../api';
import { useUserStore } from '../stores/useUserStore';
import { usePathStore } from '../stores/usePathStore';
import { loadDraft, onDraftChange, saveDraft, SprintDraft } from './sprintDraft';

const inFlight = new Map<string, Promise<SprintDraft | null>>();
const RETRY_DELAYS = [2000, 5000, 15000, 60000];
const current = (userId: string) => useUserStore.getState().userId === userId;

async function sync(userId: string, manual: boolean): Promise<SprintDraft | null> {
  if (!current(userId)) return null;
  const draft = await loadDraft(userId);
  if (!current(userId)) return null;
  useUserStore.getState().setPendingSync(draft?.status === 'pending');
  if (!draft || draft.status !== 'pending') return draft;
  if (!manual && (draft.paused || (draft.nextRetryAt ?? 0) > Date.now())) return draft;
  const network = await NetInfo.fetch().catch(() => undefined);
  if (!current(userId)) return null;
  const { sprintId } = draft.session;
  let next: SprintDraft;
  if (network && (network.isConnected === false || network.isInternetReachable === false)) {
    next = { ...draft, nextRetryAt: undefined, reason: 'Offline. Answers are on this device. Retry when online.' };
  } else {
    try {
      const receipt = await api.submitSprint({ sprintId, responses: draft.responses }, userId);
      if (receipt?.sprintId !== sprintId) throw new Error('Missing receipt');
      next = { ...draft, status: 'saved', reason: undefined, nextRetryAt: undefined };
      if (current(userId)) {
        useUserStore.getState().setUserFromResponse({
          xpTotal: receipt.xpTotal, streak: receipt.streak, elo: receipt.eloAfter,
          gems: receipt.totalGems ?? receipt.gems,
        });
        if (draft.session.nodeId) void usePathStore.getState().fetchPathTree(true).catch(() => {});
      }
    } catch (error: any) {
      const status = error?.response?.status ?? error?.status ?? 0;
      if (status === 401) {
        next = { ...draft, paused: true, reason: 'Sign in to this account again to retry.' };
      } else if (status === 410) {
        next = { ...draft, status: 'expired', reason: 'Session expired. Discard to start over.' };
      } else if (status && status !== 429 && status < 500) {
        next = { ...draft, status: 'rejected',
          reason: 'The server rejected these answers (' + status + '). Discard to start over.' };
      } else {
        const attempts = manual ? 1 : (draft.attempts ?? 0) + 1;
        const delay = RETRY_DELAYS[attempts - 1];
        next = { ...draft, attempts, paused: !delay, nextRetryAt: delay ? Date.now() + delay : undefined,
          reason: delay ? 'Waiting for confirmation. Your answers are saved on this device.'
            : 'Automatic retries stopped. Check your connection and retry.' };
      }
    }
  }
  const latest = await loadDraft(userId);
  if (latest?.session.sprintId !== sprintId || latest.status !== 'pending') return latest;
  await saveDraft(userId, next);
  if (current(userId)) useUserStore.getState().setPendingSync(next.status === 'pending');
  return next;
}

export function flushOfflineQueue(userId: string, manual = false): Promise<SprintDraft | null> {
  const running = inFlight.get(userId);
  if (running) return running;
  const pending = sync(userId, manual).finally(() => inFlight.delete(userId));
  inFlight.set(userId, pending);
  return pending;
}

export function initSyncQueueListener(userId: string): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let live = true;
  const schedule = (draft: SprintDraft | null) => {
    clearTimeout(timer);
    if (live && draft?.status === 'pending' && draft.nextRetryAt && !draft.paused) {
      timer = setTimeout(retry, Math.max(0, draft.nextRetryAt - Date.now()));
    }
  };
  const retry = () => {
    if (live && current(userId)) void flushOfflineQueue(userId).then(schedule).catch(() => {});
  };
  const changes = onDraftChange((owner, draft) => { if (owner === userId) schedule(draft); });
  const network = NetInfo.addEventListener(state => { if (state.isConnected && state.isInternetReachable !== false) retry(); });
  const app = AppState.addEventListener('change', state => { if (state === 'active') retry(); });
  retry();
  return () => { live = false; clearTimeout(timer); changes(); network(); app.remove(); };
}
