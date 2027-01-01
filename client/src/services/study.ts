import { apiClient, type Question, type SprintSubmissionResponse } from '../api';

export type Answer = Question & {
  questionId: string; correct: boolean; userAnswer: string | number | null;
  correctAnswer: string | number; explanation: string; wrongAnswerExplanation?: string;
  activeMs: number; itemId: string; revision: number;
};
export type Receipt = Omit<SprintSubmissionResponse, 'results'> & {
  sprintId: string; rated: boolean; completedAt: string; isReview: boolean; results: Answer[];
};
export type Attempt = Pick<Receipt,'mode'|'completedAt'|'xpEarned'|'isReview'> & {
  _id: string; sprintId?: string; verified: boolean; totalCorrect?: number; totalQuestions?: number;
};
export type Page = {items: Attempt[]; nextCursor: string | null};
export const study = {
  history: async (cursor?: string) =>
    (await apiClient.get<Page>('/sprint/history', { params: {cursor} })).data,
  receipt: async (id: string) =>
    (await apiClient.get<Receipt>('/sprint/history/' + encodeURIComponent(id))).data,
};
