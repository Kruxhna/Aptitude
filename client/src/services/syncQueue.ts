import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { AppState, AppStateStatus } from 'react-native';
import { api, SprintSubmissionResponse } from '../api';
import { useUserStore } from '../stores/useUserStore';
import { usePathStore } from '../stores/usePathStore';

const OFFLINE_QUEUE_KEY_PREFIX = '@gate_aptitude_offline_sprint_queue_v2:';
export const LEGACY_OFFLINE_QUEUE_KEY = '@gate_aptitude_offline_sprint_queue_v1';
const MAX_RETRIES = 5;

export type QueuedSprintStatus = 'pending' | 'rejected' | 'expired';

export interface OfflineSprintSubmission {
  queueId: string;
  userId?: string;
  sprintId: string;
  type: string;
  nodeId?: string;
  responses: Array<{
    questionId: string;
    answer: any;
    timeMs: number;
  }>;
  totalQuestions: number;
  totalCorrect: number;
  optimisticXp: number;
  timestamp: number;
  retryCount: number;
  status?: QueuedSprintStatus;
  reason?: string;
  nextRetryAt?: number;
}

let isSyncing = false;

function resolveActiveUserId(explicitUserId?: string | null): string | null {
  return explicitUserId ?? useUserStore.getState().userId ?? null;
}

function queueKeyFor(userId: string): string {
  return `${OFFLINE_QUEUE_KEY_PREFIX}${userId}`;
}

export async function isNetworkOnline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected && (state.isInternetReachable ?? true));
  } catch {
    return true;
  }
}

export async function getOfflineQueue(userId?: string | null): Promise<OfflineSprintSubmission[]> {
  const targetUserId = resolveActiveUserId(userId);
  if (!targetUserId) return [];
  try {
    const json = await AsyncStorage.getItem(queueKeyFor(targetUserId));
    if (!json) return [];
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[SyncQueue] Failed to load offline queue:', err);
    return [];
  }
}

async function saveOfflineQueue(userId: string, queue: OfflineSprintSubmission[]): Promise<void> {
  await AsyncStorage.setItem(queueKeyFor(userId), JSON.stringify(queue));
}

export async function enqueueOfflineSprint(
  payload: Omit<OfflineSprintSubmission, 'queueId' | 'timestamp' | 'retryCount'>
): Promise<OfflineSprintSubmission> {
  const ownerId = resolveActiveUserId(payload.userId);
  const item: OfflineSprintSubmission = {
    ...payload,
    userId: ownerId ?? undefined,
    queueId: payload.sprintId,
    timestamp: Date.now(),
    retryCount: 0,
    status: payload.status || 'pending',
    nextRetryAt: 0,
  };

  if (!ownerId) {
    console.warn(`[SyncQueue] Refusing to queue sprint ${item.sprintId} without a learner identity.`);
    return item;
  }

  if (item.sprintId.startsWith('offline_sprint_')) {
    console.warn(`[SyncQueue] Ignoring local fallback session ${item.sprintId} for server sync.`);
    return item;
  }

  const queue = await getOfflineQueue(ownerId);
  const existingIdx = queue.findIndex((entry) => entry.sprintId === item.sprintId);
  if (existingIdx >= 0) {
    queue[existingIdx] = item;
  } else {
    queue.push(item);
  }
  await saveOfflineQueue(ownerId, queue);

  // Never award fake optimistic XP/streak before server receipt confirmation.
  useUserStore.getState().setPendingSync(true);
  return item;
}

export async function removeQueuedItem(queueId: string, userId?: string | null): Promise<void> {
  const ownerId = resolveActiveUserId(userId);
  if (!ownerId) return;
  const queue = await getOfflineQueue(ownerId);
  const filtered = queue.filter((item) => item.queueId !== queueId && item.sprintId !== queueId);
  await saveOfflineQueue(ownerId, filtered);
  const hasPending = filtered.some((i) => (i.status || 'pending') === 'pending');
  useUserStore.getState().setPendingSync(hasPending);
}

export async function flushOfflineQueue(): Promise<{ syncedCount: number; failedCount: number }> {
  if (isSyncing) return { syncedCount: 0, failedCount: 0 };

  const activeUserId = resolveActiveUserId();
  if (!activeUserId) return { syncedCount: 0, failedCount: 0 };

  const online = await isNetworkOnline();
  if (!online) return { syncedCount: 0, failedCount: 0 };

  const queue = await getOfflineQueue(activeUserId);
  if (queue.length === 0) {
    useUserStore.getState().setPendingSync(false);
    return { syncedCount: 0, failedCount: 0 };
  }

  isSyncing = true;
  let syncedCount = 0;
  let failedCount = 0;
  const remainingQueue: OfflineSprintSubmission[] = [];
  const now = Date.now();

  try {
    for (const item of queue) {
      if (item.sprintId.startsWith('offline_sprint_')) continue;
      if (item.userId && item.userId !== activeUserId) {
        remainingQueue.push(item);
        continue;
      }

      const itemStatus = item.status || 'pending';
      if (itemStatus !== 'pending') {
        remainingQueue.push(item);
        continue;
      }

      if (item.nextRetryAt && now < item.nextRetryAt) {
        remainingQueue.push(item);
        continue;
      }

      try {
        // Always send sprintId as Idempotency-Key across first attempt and retries.
        const response: SprintSubmissionResponse = await api.submitSprint(
          {
            sprintId: item.sprintId,
            responses: item.responses,
          },
          item.sprintId
        );

        if (response) {
          syncedCount++;
          const userStore = useUserStore.getState();
          if (typeof response.xpTotal === 'number') {
            userStore.setUserFromResponse({
              xpTotal: response.xpTotal,
              streak: response.streak,
              elo: response.eloAfter,
            });
          }
        }
      } catch (err: any) {
        failedCount++;
        const status = err?.response?.status ?? err?.status;
        const code = err?.response?.data?.code ?? err?.code;
        const reason =
          err?.response?.data?.error || err?.message || 'Submission could not be saved.';

        if (status === 401) {
          // Pause retries until the learner signs back in; do not mutate retryCount or drop.
          remainingQueue.push(item);
          continue;
        }

        if (status === 410 || code === 'SPRINT_EXPIRED') {
          remainingQueue.push({
            ...item,
            status: 'expired',
            reason,
          });
          continue;
        }

        const isPermanentClientError =
          typeof status === 'number' && [400, 403, 404, 409, 422].includes(status);
        if (isPermanentClientError) {
          remainingQueue.push({
            ...item,
            status: 'rejected',
            reason,
          });
          continue;
        }

        const nextRetryCount = (item.retryCount || 0) + 1;
        if (nextRetryCount >= MAX_RETRIES) {
          remainingQueue.push({
            ...item,
            retryCount: nextRetryCount,
            status: 'rejected',
            reason: `Retry limit reached: ${reason}`,
          });
        } else {
          const backoffMs = Math.min(60_000, 1000 * Math.pow(2, nextRetryCount));
          remainingQueue.push({
            ...item,
            retryCount: nextRetryCount,
            status: 'pending',
            reason,
            nextRetryAt: Date.now() + backoffMs,
          });
        }
      }
    }

    await saveOfflineQueue(activeUserId, remainingQueue);
    const stillPending = remainingQueue.some((i) => (i.status || 'pending') === 'pending');
    useUserStore.getState().setPendingSync(stillPending);

    if (syncedCount > 0) {
      await usePathStore.getState().fetchPathTree(true).catch((err) =>
        console.warn('[SyncQueue] Path tree refresh after sync failed:', err?.message || err)
      );
    }

    return { syncedCount, failedCount };
  } finally {
    isSyncing = false;
  }
}

export function initSyncQueueListener(): () => void {
  const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
    const isOnline = Boolean(state.isConnected && (state.isInternetReachable ?? true));
    if (isOnline) {
      flushOfflineQueue().catch(() => {});
    }
  });

  const appStateSubscription = AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state === 'active') {
      flushOfflineQueue().catch(() => {});
    }
  });

  flushOfflineQueue().catch(() => {});

  return () => {
    unsubscribe();
    appStateSubscription.remove();
  };
}
