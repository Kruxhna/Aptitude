import { create } from 'zustand';
import { Question } from '../api';

export type BattleStatus =
  | 'IDLE'
  | 'SEARCHING'
  | 'MATCHED'
  | 'IN_BATTLE'
  | 'GAME_OVER'
  | 'OPPONENT_DISCONNECTED';

export interface BattleOpponent {
  userId?: string;
  displayName: string;
  elo: number;
  costume?: string;
  connected?: boolean;
}

export interface BattleState {
  status: BattleStatus;
  battleId: string | null;
  opponent: BattleOpponent | null;
  questions: Question[];
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  selectedAnswer: string | number | null;
  myScore: number;
  opponentScore: number;
  myProgress: number;
  opponentProgress: number;
  queuedElo: number | null;
  searchRadius: number;
  isWinner: boolean | null;
  isDraw: boolean;
  eloDelta: number;
  newElo: number | null;
  gemsEarned: number;
  forfeitCountdown: number | null;
  lastError: string | null;

  // Actions
  setSearching: (opts?: { initialElo?: number; searchRadius?: number }) => void;
  setQueueStatus: (initialElo?: number | null, searchRadius?: number) => void;
  setMatched: (
    battleId: string,
    opponent: BattleOpponent,
    questions: Question[],
    startedAt?: number
  ) => void;
  submitBattleAnswer: (answer: string | number) => void;
  updateLiveScores: (
    myScore: number,
    opponentScore: number,
    myProgress: number,
    opponentProgress: number
  ) => void;
  advanceQuestion: (startedAt?: number) => void;
  setOpponentDisconnected: (timeoutSec: number) => void;
  setOpponentReconnected: () => void;
  applyBattleStateSnapshot: (snapshot: {
    battleId: string;
    currentQuestionIndex: number;
    currentQuestionStartedAt?: number;
    myScore: number;
    opponentScore: number;
    myProgress: number;
    opponentProgress: number;
    opponent: BattleOpponent;
    questions: Question[];
  }) => void;
  setGameOver: (result: {
    isWinner: boolean;
    isDraw: boolean;
    eloDelta: number;
    newElo?: number | null;
    gemsEarned: number;
  }) => void;
  setError: (message: string | null) => void;
  resetBattle: () => void;
}

const INITIAL_STATE = {
  status: 'IDLE' as BattleStatus,
  battleId: null,
  opponent: null,
  questions: [] as Question[],
  currentQuestionIndex: 0,
  questionStartedAt: null,
  selectedAnswer: null,
  myScore: 0,
  opponentScore: 0,
  myProgress: 0,
  opponentProgress: 0,
  queuedElo: null,
  searchRadius: 100,
  isWinner: null,
  isDraw: false,
  eloDelta: 0,
  newElo: null,
  gemsEarned: 0,
  forfeitCountdown: null,
  lastError: null,
};

export const useBattleStore = create<BattleState>((set, get) => ({
  ...INITIAL_STATE,

  setSearching: (opts) =>
    set({
      status: 'SEARCHING',
      queuedElo: opts?.initialElo ?? get().queuedElo,
      searchRadius: opts?.searchRadius ?? 100,
      lastError: null,
    }),

  setQueueStatus: (initialElo, searchRadius) =>
    set((state) => ({
      status: 'SEARCHING',
      queuedElo: initialElo ?? state.queuedElo,
      searchRadius: searchRadius ?? state.searchRadius,
      lastError: null,
    })),

  setMatched: (battleId, opponent, questions, startedAt) =>
    set({
      status: 'MATCHED',
      battleId,
      opponent,
      questions,
      currentQuestionIndex: 0,
      questionStartedAt: startedAt ?? Date.now(),
      selectedAnswer: null,
      myScore: 0,
      opponentScore: 0,
      myProgress: 0,
      opponentProgress: 0,
      isWinner: null,
      isDraw: false,
      eloDelta: 0,
      newElo: null,
      gemsEarned: 0,
      forfeitCountdown: null,
      lastError: null,
    }),

  submitBattleAnswer: (answer) => set({ selectedAnswer: answer }),

  updateLiveScores: (myScore, opponentScore, myProgress, opponentProgress) =>
    set({ myScore, opponentScore, myProgress, opponentProgress }),

  advanceQuestion: (startedAt) => {
    const nextIdx = get().currentQuestionIndex + 1;
    set({
      status: get().status === 'OPPONENT_DISCONNECTED' ? 'OPPONENT_DISCONNECTED' : 'IN_BATTLE',
      currentQuestionIndex: nextIdx,
      questionStartedAt: startedAt ?? Date.now(),
      selectedAnswer: null,
    });
  },

  setOpponentDisconnected: (timeoutSec) =>
    set({ status: 'OPPONENT_DISCONNECTED', forfeitCountdown: timeoutSec }),

  setOpponentReconnected: () =>
    set((state) => ({
      status: state.status === 'OPPONENT_DISCONNECTED' ? 'IN_BATTLE' : state.status,
      forfeitCountdown: null,
    })),

  applyBattleStateSnapshot: (snapshot) =>
    set({
      status: snapshot.opponent?.connected === false ? 'OPPONENT_DISCONNECTED' : 'IN_BATTLE',
      battleId: snapshot.battleId,
      currentQuestionIndex: snapshot.currentQuestionIndex,
      questionStartedAt: snapshot.currentQuestionStartedAt ?? Date.now(),
      myScore: snapshot.myScore,
      opponentScore: snapshot.opponentScore,
      myProgress: snapshot.myProgress,
      opponentProgress: snapshot.opponentProgress,
      opponent: snapshot.opponent,
      questions: snapshot.questions,
      selectedAnswer: null,
      lastError: null,
    }),

  setGameOver: ({ isWinner, isDraw, eloDelta, newElo = null, gemsEarned }) =>
    set({
      status: 'GAME_OVER',
      isWinner,
      isDraw,
      eloDelta,
      newElo,
      gemsEarned,
      forfeitCountdown: null,
    }),

  setError: (message) => set({ lastError: message }),

  resetBattle: () => set(INITIAL_STATE),
}));
