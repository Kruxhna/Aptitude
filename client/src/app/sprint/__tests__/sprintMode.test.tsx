import React from 'react';
import { AppState } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { api } from '../../../api';
import { useQuizStore } from '../../../stores/useQuizStore';
import ActiveSprint from '../[type]';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ type: 'quick' }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ fetch: async () => ({ isConnected: true }) }));
jest.mock('../../../api', () => ({
  api: { checkSprint: jest.fn(), getSprint: jest.fn(), submitSprint: jest.fn() },
  resolveAssetUrl: () => undefined,
}));
jest.mock('../../../stores/useUserStore', () => {
  const user = { userId: 'a', inventory: [], setPendingSync: jest.fn() };
  return { useUserStore: Object.assign((selector: any) => selector(user), { getState: () => user }) };
});
jest.mock('../../../services/AccessibilityProvider', () => ({ useAccessibility: () => ({}) }));
jest.mock('../../../hooks/use-theme', () => ({ useTheme: () => ({}) }));
jest.mock('../../../components/SkillBadge', () => ({ SkillBadge: () => null }));
jest.mock('../../../components/SpringPressable', () => ({ SpringPressable: require('react-native').Pressable }));
jest.mock('expo-image', () => ({ Image: 'Image' }));

async function start(mode: 'learn' | 'test') {
  (api.getSprint as jest.Mock).mockResolvedValue({
    mode, sprintId: 's1', type: 'quick', questionCount: 2, timerEnabled: mode === 'test',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    questions: ['q1','q2'].map(id => ({
      id, _id: id, type: 'mcq', text: 'Choose ' + id, skill: 'logical',
      options: ['2', '105'], parTimeSeconds: 30,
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

test('unverified stays neutral: Learn has no timer and waits for verified feedback', async () => {
  let resolveCheck!: (data: object) => void;
  (api.checkSprint as jest.Mock).mockReturnValue(new Promise(resolve => { resolveCheck = resolve; }));
  await start('learn');
  await act(() => jest.advanceTimersByTime(90000));
  expect(screen.queryByRole('timer')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Option A: 2'));
  expect(screen.queryByText('Excellent!')).toBeNull();
  expect(screen.queryByText('Incorrect')).toBeNull();
  expect(api.checkSprint).toHaveBeenCalledWith({ sprintId: 's1', questionId: 'q1', answer: 0 });
  await act(async () => resolveCheck({ correct: false, correctAnswer: 1, explanation: 'Subtract first.' }));
  expect(screen.getByText('Incorrect')).toBeTruthy();
  expect(screen.getByText('Subtract first.')).toBeTruthy();
  expect(screen.queryByText(/XP/)).toBeNull();
});

test('unverified stays neutral: Ranked deadline survives background, timeMs counts only foreground', async () => {
  const listener = jest.spyOn(AppState, 'addEventListener');
  await start('test');
  const background = (state: string) => listener.mock.calls.forEach(([event, fn]) => {
    if (event === 'change') (fn as any)(state);
  });
  await act(() => { background('background'); jest.advanceTimersByTime(20000); background('active'); });
  expect(screen.getByRole('timer').props.accessibilityLabel).toBe('10 seconds remaining');
  await act(() => jest.advanceTimersByTime(2000));
  await fireEvent.press(screen.getByLabelText('Option A: 2'));
  expect(screen.getByText('Answer recorded')).toBeTruthy();
  expect(screen.queryByText('Excellent!')).toBeNull();
  expect(api.checkSprint).not.toHaveBeenCalled();
  expect(useQuizStore.getState().responses[0].timeMs).toBe(2000);
});
