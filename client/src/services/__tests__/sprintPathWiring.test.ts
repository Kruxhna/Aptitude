const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();

jest.mock('axios', () => ({
  create: () => ({
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
    patch: (...args: any[]) => mockPatch(...args),
  }),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: {} },
}));

jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });

import { api } from '../../api';

describe('api.getSprint nodeId query wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('ordinary two-argument call omits nodeId from GET /sprint params', async () => {
    mockGet.mockResolvedValueOnce({
      data: { sprintId: 'sprint_1', type: 'standard', mode: 'test', questionCount: 10, questions: [] },
    });

    await api.getSprint('standard', 'test');

    expect(mockGet).toHaveBeenCalledWith('/sprint', {
      params: { type: 'standard', mode: 'test' },
    });
  });

  test('path sprint call includes nodeId in GET /sprint params', async () => {
    mockGet.mockResolvedValueOnce({
      data: { sprintId: 'sprint_2', type: 'standard', mode: 'test', questionCount: 5, questions: [] },
    });

    await api.getSprint('standard', 'test', 'node-2-branch-spatial');

    expect(mockGet).toHaveBeenCalledWith('/sprint', {
      params: { type: 'standard', mode: 'test', nodeId: 'node-2-branch-spatial' },
    });
  });

  test('offline fallback sprint marks isOfflineFallback as true', async () => {
    mockGet.mockRejectedValueOnce(new Error('Network Error'));

    const session = await api.getSprint('standard', 'test', 'node-3');

    expect(session.sprintId.startsWith('offline_sprint_')).toBe(true);
    expect(session.isOfflineFallback).toBe(true);
  });

  test('api.updateUserProfile sends only the profile patch to the protected endpoint', async () => {
    mockPatch.mockResolvedValueOnce({
      data: {
        displayName: 'Arjun',
        timezone: 'Asia/Kolkata',
        dailyGoal: 30,
        dailyXPTarget: 75,
        socialOptOut: { friendLeaderboard: true },
      },
    });

    const result = await api.updateUserProfile({ displayName: 'Arjun', dailyGoal: 30 });

    expect(mockPatch).toHaveBeenCalledWith('/users/profile', { displayName: 'Arjun', dailyGoal: 30 });
    expect(result.displayName).toBe('Arjun');
  });
});
