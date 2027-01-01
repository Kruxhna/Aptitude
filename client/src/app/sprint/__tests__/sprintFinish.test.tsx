import { useQuizStore } from '../../../stores/useQuizStore';
import type { QuizAnswer, QuizResponseRecord } from '../../../services/quizAnswer';
import type { SprintSession } from '../../../api';

const session: SprintSession = {
  sprintId: 's1', type: 'quick', mode: 'test', questionCount: 5,
  timerEnabled: true, expiresAt: '2099-12-31T00:00:00Z',
  questions: Array.from({ length: 5 }, (_, i) => ({
    id: String(i), _id: String(i), skill: 'logical', type: 'mcq', text: 'Choose', options: ['2','3'], parTimeSeconds: 30,
  })),
};

test.each([['SKIPPED', null], [null, 'SKIPPED']] as const)('last skip wins once: %s then %s', (first, second) => {
  const submit = jest.fn();
  const { initSession, commitResponse, advance } = useQuizStore.getState();
  initSession(session);
  for (let i = 0; i < 4; i++) {
    const responses = commitResponse({questionId: String(i), answer: 0, timeMs: 200});
    advance(responses, submit);
  }
  const finish = (answer: QuizAnswer) => {
    const records: readonly QuizResponseRecord[] = commitResponse({questionId: '4', answer, timeMs: 300});
    advance(records, submit);
  };
  finish(first);
  finish(second);
  expect(submit).toHaveBeenCalledTimes(1);
  const sent = { responses: submit.mock.calls[0][0] };
  expect(sent.responses).toHaveLength(5);
  expect(sent.responses[4].answer).toBe(first);
  expect(Object.isFrozen(sent.responses)).toBe(true);
});

test('delayed answers and stale Continue taps cannot advance a different card', () => {
  const { initSession, commitResponse, advance } = useQuizStore.getState();
  initSession(session);
  const responses = commitResponse({ questionId: '0', answer: 1, timeMs: 200 });
  advance(responses, jest.fn());
  commitResponse({ questionId: '0', answer: null, timeMs: 200 });
  advance(responses, jest.fn());
  expect(useQuizStore.getState().currentIndex).toBe(1);
  expect(useQuizStore.getState().responses).toEqual(responses);
});
