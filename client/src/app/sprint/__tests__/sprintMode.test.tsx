import { start, mockReplace } from './quizHarness';
import { AppState } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { api } from '../../../api';
import { useQuizStore } from '../../../stores/useQuizStore';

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

test('last skip persists the complete list before submit and opens only the confirmed receipt', async () => {
  const { loadDraft } = require('../../../services/sprintDraft');
  let stored: any;
  (api.submitSprint as jest.Mock).mockImplementation(async () => {
    stored = await loadDraft('a');
    return { sprintId: 's1', xpTotal: 0 };
  });
  await start('test');
  await fireEvent.press(screen.getByLabelText('Option A: 2'));
  await fireEvent.press(screen.getByText('Continue'));
  await fireEvent.press(screen.getByLabelText('Skip question'));
  expect(stored.status).toBe('pending');
  expect(stored.responses.map((r: any) => r.answer)).toEqual([0, 'SKIPPED']);
  expect(api.submitSprint).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/sprint/results', params: { sprintId: 's1' } });
});

test('a failed write stays on screen and retries the same answer', async () => {
  await start('test');
  require('@react-native-async-storage/async-storage').setItem.mockRejectedValueOnce(new Error('full'));
  await fireEvent.press(screen.getByLabelText('Option A: 2'));
  expect(screen.getByText('Retry save')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Retry save'));
  expect(screen.getByText('Answer recorded')).toBeTruthy();
  expect(useQuizStore.getState().responses).toHaveLength(1);
});
