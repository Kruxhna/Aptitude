import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, PathNode, PathTreeResponse, NodeState } from '../api';

export interface PathStats {
  totalNodes: number;
  completedCount: number;
  progressPercent: number;
  currentNodeId: string | null;
  currentTopic: string;
}

export interface PathState {
  activeUserId: string | null;
  nodes: PathNode[];
  stats: PathStats | null;
  lastFetchedAt: number | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setActiveUser: (userId: string | null) => void;
  fetchPathTree: (forceRefresh?: boolean) => Promise<void>;
  setPathTreeData: (data: PathTreeResponse) => void;
  optimisticCompleteNode: (nodeId: string, accuracy?: number) => void;
  resetPath: () => void;
}

const PATH_TREE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let pathRequestSeq = 0;
let inFlightPathPromise: Promise<void> | null = null;

export const usePathStore = create<PathState>()(
  persist(
    (set, get) => ({
      activeUserId: null,
      nodes: [],
      stats: null,
      lastFetchedAt: null,
      isLoading: false,
      error: null,

      setActiveUser: (userId: string | null) => {
        if (get().activeUserId && get().activeUserId !== userId) {
          get().resetPath();
        }
        set({ activeUserId: userId });
      },

      fetchPathTree: async (forceRefresh = false) => {
        const { lastFetchedAt } = get();
        const now = Date.now();

        // Use cache if fresh (including a confirmed empty snapshot)
        if (!forceRefresh && lastFetchedAt !== null && now - lastFetchedAt < PATH_TREE_TTL_MS) {
          return;
        }

        if (!forceRefresh && inFlightPathPromise) {
          return inFlightPathPromise;
        }

        const mySeq = ++pathRequestSeq;
        const requestPromise = (async () => {
          try {
            set({ isLoading: true, error: null });
            const response = await api.getPathTree();
            if (mySeq !== pathRequestSeq) return;
            if (response && Array.isArray(response.nodes)) {
              get().setPathTreeData(response);
            } else {
              set({ isLoading: false });
            }
          } catch (err: any) {
            if (mySeq !== pathRequestSeq) return;
            console.warn('[usePathStore] fetchPathTree offline fallback:', err);
            set({
              isLoading: false,
              error: err?.message || 'Failed to load path tree',
            });
          } finally {
            if (mySeq === pathRequestSeq) {
              inFlightPathPromise = null;
            }
          }
        })();

        inFlightPathPromise = requestPromise;
        return requestPromise;
      },

      setPathTreeData: (data: PathTreeResponse) => {
        set({
          nodes: data.nodes || [],
          stats: data.stats || null,
          lastFetchedAt: Date.now(),
          isLoading: false,
          error: null,
        });
      },

      optimisticCompleteNode: (nodeId: string, accuracy = 1.0) => {
        const { nodes } = get();
        if (!nodes || nodes.length === 0) return;

        const nextState: NodeState = accuracy >= 0.9 ? 'PERFECT' : 'COMPLETED';
        let foundIndex = -1;

        const updatedNodes = nodes.map((node, idx) => {
          if (node.id === nodeId) {
            foundIndex = idx;
            return {
              ...node,
              state: nextState,
              accuracy,
              completedAt: new Date().toISOString(),
            };
          }
          return node;
        });

        // Unlock next sequential trunk node if currently locked
        if (foundIndex !== -1 && foundIndex + 1 < updatedNodes.length) {
          const nextNode = updatedNodes[foundIndex + 1];
          if (nextNode.state === 'LOCKED') {
            updatedNodes[foundIndex + 1] = {
              ...nextNode,
              state: 'CURRENT',
            };
          }
        }

        const completedCount = updatedNodes.filter(
          (n) => n.state === 'COMPLETED' || n.state === 'PERFECT' || n.state === 'REVIEW'
        ).length;
        const progressPercent = Math.round((completedCount / updatedNodes.length) * 100);
        const currentActive = updatedNodes.find((n) => n.state === 'CURRENT') || updatedNodes[0];

        set({
          nodes: updatedNodes,
          stats: {
            totalNodes: updatedNodes.length,
            completedCount,
            progressPercent,
            currentNodeId: currentActive?.id || '',
            currentTopic: currentActive?.topic || 'GATE Aptitude',
          },
        });
      },

      resetPath: () => {
        pathRequestSeq += 1;
        inFlightPathPromise = null;
        set({
          activeUserId: null,
          nodes: [],
          stats: null,
          lastFetchedAt: null,
          isLoading: false,
          error: null,
        });
      },
    }),
    {
      name: '@gate_aptitude_path_store_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        activeUserId: state.activeUserId,
        nodes: state.nodes,
        stats: state.stats,
        lastFetchedAt: state.lastFetchedAt,
      }),
    }
  )
);
