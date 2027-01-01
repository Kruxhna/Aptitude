export type QuizAnswer = number | 'SKIPPED' | null;

export interface QuizResponseRecord {
  questionId: string;
  answer: QuizAnswer;
  timeMs: number;
}

/** Parses numerical input strictly; rejects blank strings, NaN, and infinities. */
export function parseNumericInput(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Maps keyboard shortcut keys "1".."4" to zero-based option indexes. */
export function mapShortcutKeyToIndex(key: string, optionCount: number): number | null {
  if (!/^[1-4]$/.test(key)) return null;
  const index = Number(key) - 1;
  return index >= 0 && index < optionCount ? index : null;
}
