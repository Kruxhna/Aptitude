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

jest.mock('../../api', () => ({
  api: {
    submitSprint: (...args: any[]) => mockSubmitSprint(...args),
    completePathNode: (...args: any[]) => mockCompletePathNode(...args),
  },
}));

jest.mock('../../stores/useUserStore', () => ({
  useUserStore: {
    getState: () => ({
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

import { enqueueOfflineSprint, flushOfflineQueue, getOfflineQueue } from '../syncQueue';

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
});
