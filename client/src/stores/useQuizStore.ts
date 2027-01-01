import { create } from 'zustand';
import type { SprintSession } from '../api';
import type { QuizResponseRecord } from '../services/quizAnswer';
export type { QuizResponseRecord } from '../services/quizAnswer';

type Snapshot = readonly QuizResponseRecord[];

export interface QuizState {
  session: SprintSession | null;
  currentIndex: number;
  responses: Snapshot;
  isSubmitting: boolean;
  deadline: number | null;
  elapsedMs: number;
  hintLevel: number;
  eliminatedOptions: number[];
  activeHintText: string | null;
  initSession: (session: SprintSession) => void;
  commitResponse: (record: QuizResponseRecord) => Snapshot;
  advance: (records: Snapshot, finish: (records: Snapshot) => void) => void;
  resetQuiz: () => void;
}

const initial = {
  session: null, currentIndex: 0, elapsedMs: 0, hintLevel: 0, responses: [], isSubmitting: false, eliminatedOptions: [], activeHintText: null, deadline: null,
};

function questionDeadline(session: SprintSession, index: number) {
  return session.mode === 'test' && session.timerEnabled && session.questions[index].type !== 'spatial'
    ? Date.now() + (session.questions[index].parTimeSeconds ?? 30) * 1000
    : null;
}

export const useQuizStore = create<QuizState>((set, get) => ({
  ...initial,
  initSession: session => set({ ...initial, session, deadline: questionDeadline(session, 0) }),
  commitResponse: record => {
    const { session, currentIndex, responses, isSubmitting } = get();
    const question = session?.questions[currentIndex];
    if (isSubmitting || !question || (question._id || question.id) !== record.questionId ||
        responses.length !== currentIndex) return responses;
    const next = Object.freeze([...responses, Object.freeze({ ...record })]);
    set({ responses: next });
    return next;
  },
  advance: (records, finish) => {
    const { session, currentIndex, responses, isSubmitting } = get();
    if (!session || isSubmitting || records !== responses || records.length !== currentIndex + 1) return;
    if (records.length === session.questions.length) {
      set({ isSubmitting: true });
      finish(records);
    } else {
      set({ currentIndex: currentIndex + 1, elapsedMs: 0, hintLevel: 0, eliminatedOptions: [], activeHintText: null,
        deadline: questionDeadline(session, currentIndex + 1) });
    }
  },
  resetQuiz: () => set(initial),
}));
