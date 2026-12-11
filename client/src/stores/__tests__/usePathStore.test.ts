const mockGetPathTree = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../api', () => ({
  api: {
    getPathTree: (...args: any[]) => mockGetPathTree(...args),
  },
}));

import { usePathStore } from '../usePathStore';
import type { PathNode } from '../../api';

const SAMPLE_NODE: PathNode = {
  id: 'node-1',
  skill: 'QUANTITATIVE',
  topic: 'Algebra & Ratios',
  questionCount: 5,
  estimatedMinutes: 4,
  state: 'CURRENT',
  isBranch: false,
  position: { x: 0.5, y: 0 },
};

describe('usePathStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePathStore.getState().resetPath();
  });

  test('starts with null lastFetchedAt so first load is distinct from confirmed empty path', () => {
    const state = usePathStore.getState();
    expect(state.nodes).toEqual([]);
    expect(state.stats).toBeNull();
    expect(state.lastFetchedAt).toBeNull();
  });

  test('replaces older cached path when server returns nodes: []', async () => {
    usePathStore.getState().setPathTreeData({
      nodes: [SAMPLE_NODE],
      stats: {
        totalNodes: 1,
        completedCount: 0,
        progressPercent: 0,
        currentNodeId: 'node-1',
        currentTopic: 'Algebra & Ratios',
      },
    });
    expect(usePathStore.getState().nodes).toHaveLength(1);

    mockGetPathTree.mockResolvedValueOnce({
      nodes: [],
      stats: {
        totalNodes: 0,
        completedCount: 0,
        progressPercent: 0,
        currentNodeId: '',
        currentTopic: '',
      },
    });

    await usePathStore.getState().fetchPathTree(true);

    const state = usePathStore.getState();
    expect(state.nodes).toEqual([]);
    expect(state.lastFetchedAt).not.toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBeNull();
  });

  test('preserves lastFetchedAt as null when initial fetch fails', async () => {
    mockGetPathTree.mockRejectedValueOnce(new Error('Network offline'));

    await usePathStore.getState().fetchPathTree();

    const state = usePathStore.getState();
    expect(state.nodes).toEqual([]);
    expect(state.lastFetchedAt).toBeNull();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBe('Network offline');
  });

  test('respects 5-minute TTL for confirmed empty snapshot unless forceRefresh is true', async () => {
    mockGetPathTree.mockResolvedValue({
      nodes: [],
      stats: {
        totalNodes: 0,
        completedCount: 0,
        progressPercent: 0,
        currentNodeId: '',
        currentTopic: '',
      },
    });

    await usePathStore.getState().fetchPathTree();
    expect(mockGetPathTree).toHaveBeenCalledTimes(1);

    await usePathStore.getState().fetchPathTree(false);
    expect(mockGetPathTree).toHaveBeenCalledTimes(1);

    await usePathStore.getState().fetchPathTree(true);
    expect(mockGetPathTree).toHaveBeenCalledTimes(2);
  });

  test('concurrent fetchPathTree(true) is not dropped by an in-flight fetch and ignores stale result', async () => {
    let resolveStale!: (value: any) => void;
    const stalePromise = new Promise((res) => {
      resolveStale = res;
    });

    mockGetPathTree
      .mockReturnValueOnce(stalePromise)
      .mockResolvedValueOnce({
        nodes: [
          { ...SAMPLE_NODE, state: 'COMPLETED' },
          { ...SAMPLE_NODE, id: 'node-2', state: 'CURRENT', topic: 'Fresh Topic' },
        ],
        stats: {
          totalNodes: 2,
          completedCount: 1,
          progressPercent: 50,
          currentNodeId: 'node-2',
          currentTopic: 'Fresh Topic',
        },
      });

    const initialCall = usePathStore.getState().fetchPathTree(false);
    const forcedCall = usePathStore.getState().fetchPathTree(true);

    await forcedCall;
    // Now resolve the slower, pre-sprint initial call with stale data
    resolveStale({
      nodes: [SAMPLE_NODE],
      stats: {
        totalNodes: 2,
        completedCount: 0,
        progressPercent: 0,
        currentNodeId: 'node-1',
        currentTopic: 'Algebra & Ratios',
      },
    });
    await initialCall;

    expect(mockGetPathTree).toHaveBeenCalledTimes(2);
    expect(usePathStore.getState().stats?.completedCount).toBe(1);
    expect(usePathStore.getState().stats?.currentTopic).toBe('Fresh Topic');
  });
});
