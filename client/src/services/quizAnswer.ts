export type QuizAnswer = number | 'SKIPPED' | null;
export interface QuizResponseRecord {
  questionId: string;
  answer: QuizAnswer;
  timeMs: number;
}

export function parseNumericInput(text: string): number | undefined {
  if (!text.trim()) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}
