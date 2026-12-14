const mockGetCurrentLeague = jest.fn();
const mockGetLeagueLeaderboard = jest.fn();
const mockGetFriendLeaderboard = jest.fn();

jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../api', () => ({
  api: {
    getCurrentLeague: (...args: any[]) => mockGetCurrentLeague(...args),
    getLeagueLeaderboard: (...args: any[]) => mockGetLeagueLeaderboard(...args),
    getFriendLeaderboard: (...args: any[]) => mockGetFriendLeaderboard(...args),
  },
}));

import { useLeaderboardStore } from '../useLeaderboardStore';

describe('useLeaderboardStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLeaderboardStore.getState().resetLeaderboard();
    mockGetCurrentLeague.mockResolvedValue({
      currentLeague: 'Silver',
      weeklyXP: 82,
      nextTier: 'Gold',
      progressPercent: 31,
      threshold: { min: 51, max: 150 },
      rank: 2,
      recentHistory: [],
    });
  });

  test('loads current league info and weekly tier standings', async () => {
    mockGetLeagueLeaderboard.mockResolvedValueOnce({
      league: 'Silver',
      leaderboard: [
        { rank: 1, userId: 'u1', displayName: 'Priya', weeklyXP: 120, currentLeague: 'Silver' },
        { rank: 2, userId: 'u2', displayName: 'Alex', weeklyXP: 82, currentLeague: 'Silver', isYou: true },
      ],
    });

    await useLeaderboardStore.getState().fetchLeaderboard();

    const state = useLeaderboardStore.getState();
    expect(mockGetLeagueLeaderboard).toHaveBeenCalledWith('Silver');
    expect(state.selectedLeague).toBe('Silver');
    expect(state.currentLeagueInfo?.nextTier).toBe('Gold');
    expect(state.userRank).toBe(2);
    expect(state.leaderboard).toEqual([
      expect.objectContaining({ userId: 'u1', xp: 120, rank: 1, isYou: false }),
      expect.objectContaining({ userId: 'u2', xp: 82, rank: 2, isYou: true }),
    ]);
  });

  test('switches to friends tab and handles opted-out response', async () => {
    mockGetFriendLeaderboard.mockResolvedValueOnce({
      leaderboard: [],
      optedOut: true,
      message: 'Opted out in Settings',
    });

    await useLeaderboardStore.getState().setActiveTab('friends');

    const state = useLeaderboardStore.getState();
    expect(mockGetFriendLeaderboard).toHaveBeenCalledTimes(1);
    expect(state.activeTab).toBe('friends');
    expect(state.optedOut).toBe(true);
    expect(state.optedOutMessage).toBe('Opted out in Settings');
    expect(state.leaderboard).toEqual([]);
  });

  test('switching league tier clears friends view and loads requested tier', async () => {
    mockGetLeagueLeaderboard.mockResolvedValueOnce({
      league: 'Titan',
      leaderboard: [
        { rank: 1, userId: 'u9', displayName: 'Karan', weeklyXP: 940, currentLeague: 'Titan' },
      ],
    });

    await useLeaderboardStore.getState().setSelectedLeague('Titan');

    const state = useLeaderboardStore.getState();
    expect(state.activeTab).toBe('weekly');
    expect(state.selectedLeague).toBe('Titan');
    expect(mockGetLeagueLeaderboard).toHaveBeenCalledWith('Titan');
    expect(state.leaderboard[0]).toMatchObject({ displayName: 'Karan', xp: 940 });
  });

  test('ignores stale concurrent response when tab switches mid-flight', async () => {
    let resolveSlowLeague!: (value: any) => void;
    mockGetLeagueLeaderboard.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSlowLeague = resolve;
      })
    );
    mockGetFriendLeaderboard.mockResolvedValueOnce({
      leaderboard: [
        { rank: 1, userId: 'f1', displayName: 'Riya', weeklyXP: 65, currentLeague: 'Silver', isYou: true },
      ],
    });

    const slowWeekly = useLeaderboardStore.getState().fetchLeaderboard(true);
    await new Promise((r) => setTimeout(r, 0));
    const fastFriends = useLeaderboardStore.getState().setActiveTab('friends');
    await fastFriends;

    resolveSlowLeague({
      league: 'Bronze',
      leaderboard: [{ rank: 1, userId: 'old', displayName: 'Stale', weeklyXP: 10, currentLeague: 'Bronze' }],
    });
    await slowWeekly;

    const state = useLeaderboardStore.getState();
    expect(state.activeTab).toBe('friends');
    expect(state.leaderboard).toHaveLength(1);
    expect(state.leaderboard[0].displayName).toBe('Riya');
  });

  test('preserves cached entries and records error when fetch rejects', async () => {
    useLeaderboardStore.getState().setLeaderboardData({
      league: 'Bronze',
      leaderboard: [{ rank: 1, userId: 'cached', displayName: 'Cached User', weeklyXP: 45 }],
    });

    mockGetLeagueLeaderboard.mockRejectedValueOnce(new Error('Network down'));
    await useLeaderboardStore.getState().fetchLeaderboard(true);

    const state = useLeaderboardStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.error).toBe('Network down');
    expect(state.leaderboard[0].displayName).toBe('Cached User');
  });
});
