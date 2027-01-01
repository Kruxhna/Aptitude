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

  test('a failed Deep fetch does not substitute a local quiz', async () => {
    mockGet.mockRejectedValueOnce(new Error('Network Error'));
    await expect(api.getSprint('deep', 'test')).rejects.toThrow();
  });

  test('first submission sends sprint ID as idempotency key', async () => {
    mockPost.mockResolvedValueOnce({ data: {} });
    const payload = { sprintId: 's1', responses: [{ questionId: 'q1', answer: 0, timeMs: 3 }] };
    await api.submitSprint(payload, 'A');
    expect(mockPost).toHaveBeenCalledWith('/sprint/submit', payload, expect.objectContaining({
      headers: { 'Idempotency-Key': 's1' },
    }));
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
