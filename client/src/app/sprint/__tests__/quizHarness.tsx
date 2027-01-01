import React from 'react';
import { render } from '@testing-library/react-native';
import { api } from '../../../api';
import { useQuizStore } from '../../../stores/useQuizStore';
import ActiveSprint from '../[type]';

export const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({ type: 'quick' }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ fetch: async () => ({ isConnected: true }) }));
jest.mock('../../../api', () => ({
  api: { checkSprint: jest.fn(), getSprint: jest.fn(), submitSprint: jest.fn() },
  resolveAssetUrl: (path?: string) => path,
}));
jest.mock('../../../stores/useUserStore', () => {
  const user = { userId: 'a', inventory: [], setPendingSync: jest.fn(), setUserFromResponse: jest.fn() };
  return { useUserStore: Object.assign((selector: any) => selector(user), { getState: () => user }) };
});
jest.mock('../../../services/AccessibilityProvider', () => ({ useAccessibility: () => ({}) }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../components/SkillBadge', () => ({ SkillBadge: () => null }));
jest.mock('../../../components/SpringPressable', () => ({ SpringPressable: require('react-native').Pressable }));
jest.mock('expo-image', () => ({ Image: 'Image' }));

export async function start(mode: 'learn' | 'test', fields: object = {}) {
  (api.getSprint as jest.Mock).mockResolvedValue({
    mode, sprintId: 's1', type: 'quick', questionCount: 2, timerEnabled: mode === 'test',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    questions: ['q1','q2'].map(id => ({
      id, _id: id, type: 'mcq', text: 'Choose ' + id, skill: 'logical',
      options: ['2', '105'], parTimeSeconds: 30, ...fields,
    })),
  });
  await render(<ActiveSprint />);
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useQuizStore.getState().resetQuiz();
  await require('@react-native-async-storage/async-storage').clear();
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });
