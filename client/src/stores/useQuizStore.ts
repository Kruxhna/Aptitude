import { create } from 'zustand';
import {
  Question,
  SprintSession,
  SprintMode,
  SprintCheckResponse,
  SprintSubmissionResponse,
} from '../api';
import type { QuizAnswer, QuizResponseRecord } from '../services/quizAnswer';

export type FeedbackStatus = 'idle' | 'recorded' | 'checking' | 'verified' | 'error';

export interface VerifiedFeedbackState extends SprintCheckResponse {
  questionId: string;
}

export type { QuizAnswer, QuizResponseRecord };

export interface QuizState {
  session: SprintSession | null;
  sprintType: string;
  sprintMode: SprintMode;
  currentIndex: number;
  selectedAnswer: QuizAnswer | 'TIMEOUT' | null;
  isAnswered: boolean;
  isLastAnswerCorrect: boolean | null;
  feedbackStatus: FeedbackStatus;
  verifiedFeedback: VerifiedFeedbackState | null;
  sessionStreak: number;
  hintsRemaining: number;
  eliminatedOptions: number[];
  activeHintText: string | null;
  responses: QuizResponseRecord[];
  showFeedback: boolean;
  showConfetti: boolean;
  isSubmitting: boolean;
  isOfflineSession: boolean;
  isPendingSync: boolean;
  submissionResult: SprintSubmissionResponse | null;

  // Actions
  initSession: (session: SprintSession, sprintType?: string, mode?: SprintMode) => void;
  commitResponse: (record: QuizResponseRecord) => readonly QuizResponseRecord[];
  submitOptionAnswer: (
    answer: QuizAnswer,
    timeSpentMs: number
  ) => { isCorrect: boolean; streakCount: number; isMilestone: boolean; responses: readonly QuizResponseRecord[] };
  timeOutQuestion: (timerDurationMs: number) => readonly QuizResponseRecord[];
  useHint: () => { hintText: string | null; eliminated: number[] };
  applyServerHint: (hint: string, eliminated?: number[], hintsRemaining?: number | null) => void;
  skipQuestion: (timeSpentMs: number) => readonly QuizResponseRecord[];
  advanceToNextQuestion: () => { isFinished: boolean; nextIndex: number; responses: readonly QuizResponseRecord[] };
  setShowFeedback: (show: boolean) => void;
  setVerifiedFeedback: (questionId: string, feedback: SprintCheckResponse) => void;
  setFeedbackError: (questionId: string) => void;
  setFeedbackChecking: (questionId: string) => void;
  setShowConfetti: (show: boolean) => void;
  setSubmitting: (submitting: boolean) => void;
  setSubmissionResult: (result: SprintSubmissionResponse | null) => void;
  markPendingSync: (isPending: boolean) => void;
  resetQuiz: () => void;
}

const DEFAULT_QUIZ_STATE = {
  session: null,
  sprintType: 'standard',
  sprintMode: 'test' as SprintMode,
  currentIndex: 0,
  selectedAnswer: null,
  isAnswered: false,
  isLastAnswerCorrect: null,
  feedbackStatus: 'idle' as FeedbackStatus,
  verifiedFeedback: null as VerifiedFeedbackState | null,
  sessionStreak: 0,
  hintsRemaining: 2,
  eliminatedOptions: [],
  activeHintText: null,
  responses: [],
  showFeedback: false,
  showConfetti: false,
  isSubmitting: false,
  isOfflineSession: false,
  isPendingSync: false,
  submissionResult: null,
};

export const useQuizStore = create<QuizState>((set, get) => ({
  ...DEFAULT_QUIZ_STATE,

  initSession: (session: SprintSession, sprintType = 'standard', mode: SprintMode = 'test') => {
    set({
      session,
      sprintType,
      sprintMode: mode,
      currentIndex: 0,
      selectedAnswer: null,
      isAnswered: false,
      isLastAnswerCorrect: null,
      feedbackStatus: 'idle',
      verifiedFeedback: null,
      sessionStreak: 0,
      hintsRemaining: mode === 'learn' ? 5 : 2,
      eliminatedOptions: [],
      activeHintText: null,
      responses: [],
      showFeedback: false,
      showConfetti: false,
      isSubmitting: false,
      isOfflineSession: false,
      isPendingSync: false,
      submissionResult: null,
    });
  },

  commitResponse: (record: QuizResponseRecord) => {
    const { session, currentIndex, selectedAnswer, showFeedback, responses } = get();
    if (!session || selectedAnswer !== null || showFeedback) {
      return Object.freeze([...responses]);
    }

    const currentQuestion: Question | undefined = session.questions[currentIndex];
    const currentId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    if (!currentQuestion || record.questionId !== currentId) {
      return Object.freeze([...responses]);
    }
    if (responses.some((r) => r.questionId === currentId)) {
      return Object.freeze([...responses]);
    }

    const nextResponses = Object.freeze([
      ...responses,
      {
        questionId: currentId,
        answer: record.answer,
        timeMs: Math.max(100, record.timeMs),
      },
    ]);
    set({ responses: nextResponses as QuizResponseRecord[] });
    return nextResponses;
  },

  submitOptionAnswer: (answer: QuizAnswer, timeSpentMs: number) => {
    const { session, sprintMode, currentIndex, sessionStreak, responses } = get();
    if (!session) {
      return { isCorrect: false, streakCount: sessionStreak, isMilestone: false, responses: Object.freeze([...responses]) };
    }

    const currentQuestion: Question | undefined = session.questions[currentIndex];
    const questionId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    const prevLength = responses.length;
    const nextResponses = get().commitResponse({
      questionId,
      answer,
      timeMs: timeSpentMs,
    });

    if (nextResponses.length === prevLength) {
      return { isCorrect: false, streakCount: sessionStreak, isMilestone: false, responses: nextResponses };
    }

    // Never guess correctness, XP, streak, or confetti locally before server confirmation.
    set({
      selectedAnswer: answer,
      isAnswered: true,
      isLastAnswerCorrect: null,
      feedbackStatus: sprintMode === 'learn' ? 'checking' : 'recorded',
      verifiedFeedback: null,
      showFeedback: true,
      showConfetti: false,
    });

    return { isCorrect: false, streakCount: sessionStreak, isMilestone: false, responses: nextResponses };
  },

  timeOutQuestion: (timerDurationMs: number) => {
    const { session, currentIndex, responses } = get();
    if (!session) return Object.freeze([...responses]);

    const currentQuestion: Question | undefined = session.questions[currentIndex];
    const questionId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    const prevLength = responses.length;
    const nextResponses = get().commitResponse({
      questionId,
      answer: null,
      timeMs: timerDurationMs,
    });

    if (nextResponses.length === prevLength) {
      return nextResponses;
    }

    set({
      selectedAnswer: 'TIMEOUT',
      isAnswered: true,
      isLastAnswerCorrect: null,
      feedbackStatus: 'recorded',
      verifiedFeedback: null,
      sessionStreak: 0,
      showFeedback: true,
    });

    return nextResponses;
  },

  useHint: () => {
    const { hintsRemaining, selectedAnswer, showFeedback, session, currentIndex } = get();
    if (hintsRemaining <= 0 || selectedAnswer !== null || showFeedback || !session) {
      return { hintText: null, eliminated: [] };
    }

    const currentQuestion: Question | undefined = session.questions[currentIndex];
    if (!currentQuestion) return { hintText: null, eliminated: [] };

    const allOptions = currentQuestion.options || [];
    const correct = currentQuestion.correctAnswer;
    let newlyEliminated: number[] = [];

    // Local elimination is only safe for offline fallback questions carrying correctAnswer.
    if (allOptions.length >= 3 && typeof correct === 'number') {
      const wrongIndexes = allOptions
        .map((_, idx) => idx)
        .filter((idx) => idx !== correct);
      const shuffled = [...wrongIndexes].sort(() => Math.random() - 0.5);
      newlyEliminated = shuffled.slice(0, 2);
    }

    const hintClue =
      currentQuestion.strategyTip ||
      currentQuestion.hintLevels?.level1 ||
      'Eliminate distractors that contradict the core premise.';

    set({
      hintsRemaining: hintsRemaining - 1,
      eliminatedOptions: newlyEliminated,
      activeHintText: hintClue,
    });

    return { hintText: hintClue, eliminated: newlyEliminated };
  },

  applyServerHint: (hint: string, eliminated: number[] = [], hintsRemaining = null) => {
    set((state) => ({
      activeHintText: hint,
      eliminatedOptions: eliminated.length > 0 ? eliminated : state.eliminatedOptions,
      hintsRemaining: typeof hintsRemaining === 'number' ? hintsRemaining : state.hintsRemaining,
    }));
  },

  skipQuestion: (timeSpentMs: number) => {
    const { session, currentIndex, responses } = get();
    if (!session) return Object.freeze([...responses]);

    const currentQuestion: Question | undefined = session.questions[currentIndex];
    const questionId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    return get().commitResponse({
      questionId,
      answer: 'SKIPPED',
      timeMs: timeSpentMs,
    });
  },

  advanceToNextQuestion: () => {
    const { session, currentIndex, responses } = get();
    const total = session?.questions.length ?? 0;
    const isFinished = !session || currentIndex + 1 >= total;
    const snapshot = Object.freeze([...responses]);

    set({
      showFeedback: false,
      selectedAnswer: null,
      isAnswered: false,
      isLastAnswerCorrect: null,
      feedbackStatus: 'idle',
      verifiedFeedback: null,
      eliminatedOptions: [],
      activeHintText: null,
      currentIndex: isFinished ? currentIndex : currentIndex + 1,
    });

    return {
      isFinished,
      nextIndex: isFinished ? currentIndex : currentIndex + 1,
      responses: snapshot,
    };
  },

  setShowFeedback: (show: boolean) => set({ showFeedback: show }),
  setVerifiedFeedback: (questionId: string, feedback: SprintCheckResponse) => {
    const { session, currentIndex } = get();
    const currentQuestion = session?.questions[currentIndex];
    const currentId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    if (!session || questionId !== currentId) return;
    set({
      isLastAnswerCorrect: feedback.correct,
      feedbackStatus: 'verified',
      verifiedFeedback: { ...feedback, questionId },
    });
  },
  setFeedbackError: (questionId: string) => {
    const { session, currentIndex } = get();
    const currentQuestion = session?.questions[currentIndex];
    const currentId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    if (!session || questionId !== currentId) return;
    set({ feedbackStatus: 'error' });
  },
  setFeedbackChecking: (questionId: string) => {
    const { session, currentIndex } = get();
    const currentQuestion = session?.questions[currentIndex];
    const currentId = currentQuestion?._id || currentQuestion?.id || `q_${currentIndex}`;
    if (!session || questionId !== currentId) return;
    set({ feedbackStatus: 'checking' });
  },
  setShowConfetti: (show: boolean) => set({ showConfetti: show }),
  setSubmitting: (submitting: boolean) => set({ isSubmitting: submitting }),
  setSubmissionResult: (result: SprintSubmissionResponse | null) =>
    set({ submissionResult: result }),
  markPendingSync: (isPending: boolean) => set({ isPendingSync: isPending }),
  resetQuiz: () => set(DEFAULT_QUIZ_STATE),
}));
