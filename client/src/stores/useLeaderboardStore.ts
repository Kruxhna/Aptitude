import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  api,
  type CurrentLeagueResponse,
  type FriendLeaderboardResponse,
  type LeaderboardResponse,
  type LeagueLeaderboardResponse,
  type LeagueTier,
} from '../api';

export type LeaderboardTab = 'weekly' | 'friends';

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  rank: number;
  xp: number;
  streak: number;
  league?: string;
  activeCostume?: string;
  isCurrentUser?: boolean;
  isYou?: boolean;
}

export interface LeaderboardState {
  leaderboard: LeaderboardEntry[];
  userRank: number | null;
  currentLeague: string;
  activeTab: LeaderboardTab;
  selectedLeague: LeagueTier;
  currentLeagueInfo: CurrentLeagueResponse | null;
  optedOut: boolean;
  optedOutMessage: string | null;
  lastFetchedAt: number | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setActiveTab: (tab: LeaderboardTab) => Promise<void>;
  setSelectedLeague: (league: LeagueTier) => Promise<void>;
  fetchCurrentLeague: (forceRefresh?: boolean) => Promise<void>;
  fetchLeaderboard: (forceRefresh?: boolean) => Promise<void>;
  setLeaderboardData: (data: LeaderboardResponse | LeagueLeaderboardResponse | FriendLeaderboardResponse) => void;
  resetLeaderboard: () => void;
}

const LEADERBOARD_TTL_MS = 2 * 60 * 1000; // 2 minutes
let leaderboardRequestSeq = 0;

function mapEntries(
  rawList: any[],
  fallbackLeague?: string
): LeaderboardEntry[] {
  return rawList.map((item: any, idx: number) => {
    const isMe = Boolean(item.isYou ?? item.isCurrentUser ?? item.isMe);
    return {
      userId: item.userId || item.id || `user_${idx}`,
      displayName: item.displayName || item.name || 'Anonymous Aspirant',
      rank: item.rank ?? idx + 1,
      xp: item.xp ?? item.weeklyXP ?? item.totalXp ?? 0,
      streak: item.streak?.current ?? item.streak ?? 0,
      league: item.currentLeague || item.league || fallbackLeague || 'Bronze',
      activeCostume: item.mascot?.activeCostume || item.activeCostume || 'DEFAULT',
      isCurrentUser: isMe,
      isYou: isMe,
    };
  });
}

export const useLeaderboardStore = create<LeaderboardState>()(
  persist(
    (set, get) => ({
      leaderboard: [],
      userRank: null,
      currentLeague: 'Bronze',
      activeTab: 'weekly',
      selectedLeague: 'Bronze',
      currentLeagueInfo: null,
      optedOut: false,
      optedOutMessage: null,
      lastFetchedAt: null,
      isLoading: false,
      error: null,

      setActiveTab: async (tab: LeaderboardTab) => {
        if (get().activeTab !== tab) {
          set({ activeTab: tab, error: null });
        }
        await get().fetchLeaderboard(true);
      },

      setSelectedLeague: async (league: LeagueTier) => {
        set({ selectedLeague: league, activeTab: 'weekly', error: null });
        await get().fetchLeaderboard(true);
      },

      fetchCurrentLeague: async (forceRefresh = false) => {
        if (!forceRefresh && get().currentLeagueInfo) return;
        try {
          const info = await api.getCurrentLeague();
          set((state) => ({
            currentLeagueInfo: info,
            currentLeague: info.currentLeague || state.currentLeague,
            selectedLeague: state.lastFetchedAt === null && info.currentLeague ? info.currentLeague : state.selectedLeague,
          }));
        } catch (err: any) {
          console.warn('[useLeaderboardStore] fetchCurrentLeague error:', err);
        }
      },

      fetchLeaderboard: async (forceRefresh = false) => {
        const { lastFetchedAt, leaderboard, activeTab, selectedLeague, currentLeagueInfo } = get();
        const now = Date.now();

        if (!forceRefresh && lastFetchedAt && leaderboard.length > 0 && now - lastFetchedAt < LEADERBOARD_TTL_MS) {
          return;
        }

        const mySeq = ++leaderboardRequestSeq;
        set({ isLoading: true, error: null });

        try {
          let activeLeagueTier = selectedLeague;
          if (!currentLeagueInfo || forceRefresh) {
            const leagueInfo = await api.getCurrentLeague();
            if (mySeq !== leaderboardRequestSeq) return;
            set({
              currentLeagueInfo: leagueInfo,
              currentLeague: leagueInfo.currentLeague || 'Bronze',
            });
            if (!lastFetchedAt && leagueInfo.currentLeague && selectedLeague === 'Bronze') {
              activeLeagueTier = leagueInfo.currentLeague;
              set({ selectedLeague: activeLeagueTier });
            }
          }

          if (activeTab === 'friends') {
            const friendRes = await api.getFriendLeaderboard();
            if (mySeq !== leaderboardRequestSeq) return;
            const entries = mapEntries(friendRes.leaderboard || [], get().currentLeague);
            const userRank = entries.find((e) => e.isYou)?.rank ?? null;
            set({
              leaderboard: entries,
              userRank,
              optedOut: Boolean(friendRes.optedOut),
              optedOutMessage: friendRes.message || null,
              lastFetchedAt: Date.now(),
              isLoading: false,
              error: null,
            });
            return;
          }

          const leagueRes = await api.getLeagueLeaderboard(activeLeagueTier);
          if (mySeq !== leaderboardRequestSeq) return;
          get().setLeaderboardData(leagueRes);
        } catch (err: any) {
          if (mySeq !== leaderboardRequestSeq) return;
          console.warn('[useLeaderboardStore] fetchLeaderboard error (using cache):', err);
          set({
            isLoading: false,
            error: err?.message || 'Failed to refresh leaderboard',
          });
        }
      },

      setLeaderboardData: (data: LeaderboardResponse | LeagueLeaderboardResponse | FriendLeaderboardResponse) => {
        const rawList = ('leaderboard' in data ? data.leaderboard : undefined) || (data as LeaderboardResponse).entries || [];
        const leagueName = ('league' in data ? data.league : undefined) || (data as LeaderboardResponse).currentLeague || get().currentLeague || 'Bronze';
        const entries = mapEntries(rawList, leagueName);
        const currentRank =
          ('userRank' in data ? data.userRank : undefined) ??
          entries.find((e) => e.isYou)?.rank ??
          null;

        set({
          leaderboard: entries,
          userRank: currentRank,
          currentLeague: leagueName,
          optedOut: Boolean('optedOut' in data && data.optedOut),
          optedOutMessage: ('message' in data && data.message) || null,
          lastFetchedAt: Date.now(),
          isLoading: false,
          error: null,
        });
      },

      resetLeaderboard: () => {
        leaderboardRequestSeq += 1;
        set({
          leaderboard: [],
          userRank: null,
          currentLeague: 'Bronze',
          activeTab: 'weekly',
          selectedLeague: 'Bronze',
          currentLeagueInfo: null,
          optedOut: false,
          optedOutMessage: null,
          lastFetchedAt: null,
          isLoading: false,
          error: null,
        });
      },
    }),
    {
      name: '@gate_aptitude_leaderboard_store_v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        leaderboard: state.leaderboard,
        userRank: state.userRank,
        currentLeague: state.currentLeague,
        activeTab: state.activeTab,
        selectedLeague: state.selectedLeague,
        currentLeagueInfo: state.currentLeagueInfo,
        lastFetchedAt: state.lastFetchedAt,
      }),
    }
  )
);
