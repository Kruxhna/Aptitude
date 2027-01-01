const mockStorageMap = new Map<string, string>();
const mockSubmitSprint = jest.fn();
const mockCompletePathNode = jest.fn();
const mockFetchPathTree = jest.fn().mockResolvedValue(undefined);
const mockOptimisticCompleteNode = jest.fn();
const mockOptimisticAddXp = jest.fn();
const mockOptimisticIncrementStreak = jest.fn();
const mockSetPendingSync = jest.fn();
const mockSetUserFromResponse = jest.fn();
const mockNetInfoFetch = jest.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true });
const mockAppStateListener = jest.fn();
const mockAppStateRemove = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn((key: string) => Promise.resolve(mockStorageMap.get(key) ?? null)),
  setItem: jest.fn((key: string, val: string) => {
    mockStorageMap.set(key, val);
    return Promise.resolve();
  }),
  removeItem: jest.fn((key: string) => {
    mockStorageMap.delete(key);
    return Promise.resolve();
  }),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    fetch: (...args: any[]) => mockNetInfoFetch(...args),
    addEventListener: jest.fn(() => jest.fn()),
  },
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'web', select: (options: any) => options.web ?? options.default },
  AppState: { addEventListener: (...args: any[]) => { mockAppStateListener(...args); return { remove: mockAppStateRemove }; } },
}));

jest.mock('../../api', () => ({
  api: {
    submitSprint: (...args: any[]) => mockSubmitSprint(...args),
    completePathNode: (...args: any[]) => mockCompletePathNode(...args),
  },
}));

jest.mock('../../stores/useUserStore', () => ({
  useUserStore: {
    getState: () => ({
      userId: 'user_default',
      optimisticAddXp: mockOptimisticAddXp,
      optimisticIncrementStreak: mockOptimisticIncrementStreak,
      setPendingSync: mockSetPendingSync,
      setUserFromResponse: mockSetUserFromResponse,
    }),
  },
}));

jest.mock('../../stores/usePathStore', () => ({
  usePathStore: {
    getState: () => ({
      optimisticCompleteNode: mockOptimisticCompleteNode,
      fetchPathTree: mockFetchPathTree,
    }),
  },
}));

import { enqueueOfflineSprint, flushOfflineQueue, getOfflineQueue, initSyncQueueListener } from '../syncQueue';

describe('syncQueue path refresh and single completion write', () => {
  beforeEach(() => {
    mockStorageMap.clear();
    jest.clearAllMocks();
    mockNetInfoFetch.mockResolvedValue({ isConnected: true, isInternetReachable: true });
    mockFetchPathTree.mockResolvedValue(undefined);
  });

  test('enqueueOfflineSprint sets pending sync and preserves last saved path count without optimisticCompleteNode', async () => {
    await enqueueOfflineSprint({
      sprintId: 'sprint_user_123',
      type: 'standard',
      nodeId: 'node-2-branch-spatial',
      responses: [{ questionId: 'q1', answer: 1, timeMs: 3000 }],
      totalQuestions: 5,
      totalCorrect: 5,
      optimisticXp: 75,
    });

    expect(mockSetPendingSync).toHaveBeenCalledWith(true);
    expect(mockOptimisticCompleteNode).not.toHaveBeenCalled();

    const queue = await getOfflineQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].sprintId).toBe('sprint_user_123');
    expect(queue[0].nodeId).toBe('node-2-branch-spatial');
  });

  test('foreground activation retries pending offline submissions', async () => {
    const unsubscribe = initSyncQueueListener();
    const handler = mockAppStateListener.mock.calls[0][1];
    handler('active');
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockNetInfoFetch).toHaveBeenCalled();
    unsubscribe();
    expect(mockAppStateRemove).toHaveBeenCalledTimes(1);
  });

  test('flushOfflineQueue replays server sprintId without calling completePathNode and refreshes path once per batch', async () => {
    await enqueueOfflineSprint({
      sprintId: 'sprint_user_101',
      type: 'standard',
      nodeId: 'node-3',
      responses: [{ questionId: 'q1', answer: 0, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });
    await enqueueOfflineSprint({
      sprintId: 'sprint_user_102',
      type: 'standard',
      nodeId: 'node-4',
      responses: [{ questionId: 'q2', answer: 2, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });

    mockSubmitSprint
      .mockResolvedValueOnce({ accuracy: 1, xpTotal: 200, streak: { current: 4 }, eloAfter: {} })
      .mockResolvedValueOnce({ accuracy: 1, xpTotal: 215, streak: { current: 4 }, eloAfter: {} });

    const res = await flushOfflineQueue();

    expect(res).toEqual({ syncedCount: 2, failedCount: 0 });
    expect(mockSubmitSprint).toHaveBeenCalledTimes(2);
    expect(mockSubmitSprint.mock.calls[0][0].sprintId).toBe('sprint_user_101');
    expect(mockSubmitSprint.mock.calls[1][0].sprintId).toBe('sprint_user_102');
    // Single completion write via session-bound sprint submit — never duplicate via completePathNode
    expect(mockCompletePathNode).not.toHaveBeenCalled();
    // Refreshed once after accepted batch
    expect(mockFetchPathTree).toHaveBeenCalledTimes(1);
    expect(mockFetchPathTree).toHaveBeenCalledWith(true);
  });

  test('flushOfflineQueue does not refresh path when no submissions were accepted', async () => {
    await enqueueOfflineSprint({
      sprintId: 'sprint_user_201',
      type: 'standard',
      nodeId: 'node-3',
      responses: [{ questionId: 'q1', answer: 0, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });

    mockSubmitSprint.mockRejectedValueOnce(new Error('503 Service Unavailable'));

    const res = await flushOfflineQueue();

    expect(res).toEqual({ syncedCount: 0, failedCount: 1 });
    expect(mockFetchPathTree).not.toHaveBeenCalled();
    expect(mockSetPendingSync).toHaveBeenLastCalledWith(true);
  });

  test('flushOfflineQueue retains non-retryable 409/410 attempts as rejected/expired instead of silently dropping', async () => {
    await enqueueOfflineSprint({
      sprintId: 'sprint_user_expired',
      type: 'standard',
      nodeId: 'node-3',
      responses: [{ questionId: 'q1', answer: 0, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });

    mockSubmitSprint.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'Conflict with prior receipt' } },
      message: 'Sprint session expired or already submitted',
    });

    const res = await flushOfflineQueue();

    expect(res).toEqual({ syncedCount: 0, failedCount: 1 });
    const retained = await getOfflineQueue();
    expect(retained).toHaveLength(1);
    expect(retained[0].status).toBe('rejected');
    expect(mockSetPendingSync).toHaveBeenLastCalledWith(false);
    expect(mockFetchPathTree).not.toHaveBeenCalled();
  });

  test('suppresses local fallback offline_sprint_* sessions from queueing or replaying', async () => {
    await enqueueOfflineSprint({
      sprintId: 'offline_sprint_777',
      type: 'standard',
      nodeId: 'node-3',
      responses: [{ questionId: 'q1', answer: 0, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });

    expect(await getOfflineQueue()).toEqual([]);
    expect(mockSetPendingSync).not.toHaveBeenCalledWith(true);

    // Even if an older offline_sprint_* item was already stored, flush ignores it
    mockStorageMap.set(
      '@gate_aptitude_offline_sprint_queue_v1',
      JSON.stringify([
        {
          queueId: 'legacy_q',
          sprintId: 'offline_sprint_888',
          type: 'standard',
          responses: [],
          totalQuestions: 1,
          totalCorrect: 1,
          optimisticXp: 15,
          timestamp: 1,
          retryCount: 0,
        },
      ])
    );

    const res = await flushOfflineQueue();
    expect(res).toEqual({ syncedCount: 0, failedCount: 0 });
    expect(mockSubmitSprint).not.toHaveBeenCalled();
    expect(await getOfflineQueue()).toEqual([]);
  });

  test('handles partial batch failure by keeping transient error item queued and refreshing path once', async () => {
    await enqueueOfflineSprint({
      sprintId: 'sprint_ok_1',
      type: 'standard',
      nodeId: 'node-3',
      responses: [{ questionId: 'q1', answer: 0, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });
    await enqueueOfflineSprint({
      sprintId: 'sprint_fail_503',
      type: 'standard',
      nodeId: 'node-4',
      responses: [{ questionId: 'q2', answer: 1, timeMs: 4000 }],
      totalQuestions: 1,
      totalCorrect: 1,
      optimisticXp: 15,
    });

    mockSubmitSprint
      .mockResolvedValueOnce({ accuracy: 1, xpTotal: 250, streak: { current: 4 }, eloAfter: {} })
      .mockRejectedValueOnce({ response: { status: 503 }, message: 'Service Unavailable' });

    const res = await flushOfflineQueue();

    expect(res).toEqual({ syncedCount: 1, failedCount: 1 });
    const remaining = await getOfflineQueue();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].sprintId).toBe('sprint_fail_503');
    expect(remaining[0].retryCount).toBe(1);
    expect(mockSetPendingSync).toHaveBeenLastCalledWith(true);
    expect(mockFetchPathTree).toHaveBeenCalledTimes(1);
  });

  test('a pending retry belongs to its author: B never replays A; A retains 400/410 and reconciles 0 XP', async () => {
    const userState = { userId: 'user_A' };
    const userStore = require('../../stores/useUserStore').useUserStore;
    const origGetState = userStore.getState;
    userStore.getState = () => ({
      ...origGetState(),
      userId: userState.userId,
    });

    try {
      await enqueueOfflineSprint({
        sprintId: 'sprint_author_A',
        userId: 'user_A',
        type: 'standard',
        responses: [{ questionId: 'q1', answer: 2, timeMs: 3000 }],
        totalQuestions: 1,
        totalCorrect: 1,
        optimisticXp: 15,
      } as any);

      // B signs in: must NEVER submit A's pending sprint
      userState.userId = 'user_B';
      await flushOfflineQueue();
      expect(mockSubmitSprint).not.toHaveBeenCalled();

      // A returns and gets 0 XP confirmed receipt -> must still reconcile user store
      userState.userId = 'user_A';
      mockSubmitSprint.mockResolvedValueOnce({
        sprintId: 'sprint_author_A',
        accuracy: 0,
        xpEarned: 0,
        xpTotal: 0,
        streak: { current: 1, freezesAvailable: 1 },
        eloAfter: { quantitative: 990 },
      });
      await flushOfflineQueue();
      expect(mockSubmitSprint).toHaveBeenCalledTimes(1);
      expect(mockSubmitSprint.mock.calls[0][1]).toBe('sprint_author_A');
      expect(mockSetUserFromResponse).toHaveBeenCalledWith({
        xpTotal: 0,
        streak: { current: 1, freezesAvailable: 1 },
        elo: { quantitative: 990 },
      });

      // Permanent rejection (400 / 410) must be retained with status/reason, NOT silently dropped
      await enqueueOfflineSprint({
        sprintId: 'sprint_rejected_410',
        userId: 'user_A',
        type: 'standard',
        responses: [{ questionId: 'q1', answer: 0, timeMs: 3000 }],
        totalQuestions: 1,
        totalCorrect: 0,
        optimisticXp: 0,
      } as any);
      mockSubmitSprint.mockRejectedValueOnce({
        response: { status: 410, data: { code: 'SPRINT_EXPIRED', error: 'Sprint session expired' } },
      });
      await flushOfflineQueue();
      const retained = await getOfflineQueue('user_A' as any);
      expect(retained.some((item: any) => item.sprintId === 'sprint_rejected_410' && item.status === 'expired')).toBe(true);
    } finally {
      userStore.getState = origGetState;
    }
  });
});
