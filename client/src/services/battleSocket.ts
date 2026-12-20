import { io, Socket } from 'socket.io-client';
import { BASE_HOST_URL, type Question } from '../api';
import { getTokens } from './authStorage';
import { useBattleStore, type BattleOpponent } from '../stores/useBattleStore';
import { useUserStore } from '../stores/useUserStore';

let activeSocket: Socket | null = null;
let myRoleIsP1: boolean | null = null;

function resolveMyUserId(): string | null {
  return useUserStore.getState().userId;
}

function attachBattleListeners(socket: Socket) {
  socket.off('battle:queued');
  socket.off('battle:dequeued');
  socket.off('battle:matched');
  socket.off('battle:score_update');
  socket.off('battle:state');
  socket.off('battle:player_disconnected');
  socket.off('battle:player_reconnected');
  socket.off('battle:game_over');
  socket.off('battle:error');

  socket.on('battle:queued', (data: { initialElo?: number; searchRadius?: number }) => {
    useBattleStore.getState().setQueueStatus(data?.initialElo ?? null, data?.searchRadius ?? 100);
  });

  socket.on('battle:dequeued', () => {
    useBattleStore.getState().resetBattle();
  });

  socket.on(
    'battle:matched',
    (data: {
      battleId: string;
      opponent: { p1: BattleOpponent; p2: BattleOpponent };
      questions: Question[];
      startedAt?: number;
    }) => {
      const myUserId = resolveMyUserId();
      const isP1 = Boolean(myUserId && data.opponent?.p1?.userId === myUserId);
      myRoleIsP1 = myUserId ? isP1 : null;
      const other = isP1 ? data.opponent.p2 : data.opponent.p1;
      useBattleStore
        .getState()
        .setMatched(data.battleId, other, data.questions || [], data.startedAt);
    }
  );

  socket.on(
    'battle:score_update',
    (data: { p1Score: number; p2Score: number; p1Progress: number; p2Progress: number }) => {
      const store = useBattleStore.getState();
      const isP1 = myRoleIsP1 !== false;
      const prevMyProgress = store.myProgress;
      const nextMyProgress = isP1 ? data.p1Progress : data.p2Progress;
      store.updateLiveScores(
        isP1 ? data.p1Score : data.p2Score,
        isP1 ? data.p2Score : data.p1Score,
        nextMyProgress,
        isP1 ? data.p2Progress : data.p1Progress
      );
      if (nextMyProgress > prevMyProgress && nextMyProgress < store.questions.length) {
        store.advanceQuestion(Date.now());
      }
    }
  );

  socket.on('battle:state', (snapshot: any) => {
    useBattleStore.getState().applyBattleStateSnapshot(snapshot);
  });

  socket.on('battle:player_disconnected', (data: { forfeitTimeoutSeconds?: number }) => {
    useBattleStore.getState().setOpponentDisconnected(data?.forfeitTimeoutSeconds ?? 15);
  });

  socket.on('battle:player_reconnected', () => {
    useBattleStore.getState().setOpponentReconnected();
  });

  socket.on(
    'battle:game_over',
    (data: {
      isDraw: boolean;
      winnerId: string | null;
      p1: { userId: string; eloDelta: number; newElo: number; gemsEarned: number };
      p2: { userId: string; eloDelta: number; newElo: number; gemsEarned: number };
    }) => {
      const myUserId = resolveMyUserId();
      const mine = myUserId && data.p2.userId === myUserId ? data.p2 : data.p1;
      const isWinner = !data.isDraw && Boolean(myUserId && data.winnerId === myUserId);
      useBattleStore.getState().setGameOver({
        isWinner,
        isDraw: data.isDraw,
        eloDelta: mine.eloDelta,
        newElo: mine.newElo,
        gemsEarned: mine.gemsEarned,
      });
      if (mine.gemsEarned > 0) {
        useUserStore.getState().optimisticAddGems(mine.gemsEarned);
      }
    }
  );

  socket.on('battle:error', (err: { code?: string; message?: string }) => {
    useBattleStore.getState().setError(err?.message || 'Battle error occurred');
  });
}

export async function connectBattleSocket(): Promise<Socket> {
  if (activeSocket?.connected) {
    return activeSocket;
  }
  const { accessToken } = await getTokens();
  if (!accessToken) {
    throw new Error('Sign in before connecting to battles');
  }
  if (activeSocket) {
    activeSocket.removeAllListeners();
    activeSocket.disconnect();
  }
  const socket = io(BASE_HOST_URL, {
    transports: ['websocket'],
    auth: { token: accessToken },
    reconnection: true,
    reconnectionAttempts: 5,
  });
  attachBattleListeners(socket);
  socket.on('connect_error', (err) => {
    useBattleStore.getState().setError(err?.message || 'Could not connect to Battle Arena');
  });
  activeSocket = socket;
  return socket;
}

export async function joinBattleQueue(): Promise<void> {
  useBattleStore.getState().setSearching();
  try {
    const socket = await connectBattleSocket();
    socket.emit('battle:join_queue');
  } catch (err: any) {
    useBattleStore.getState().resetBattle();
    useBattleStore.getState().setError(err?.message || 'Could not join battle queue');
  }
}

export function leaveBattleQueue(): void {
  activeSocket?.emit('battle:leave_queue');
}

export function submitBattleAnswerEvent(
  battleId: string,
  questionIndex: number,
  answer: string | number
): void {
  activeSocket?.emit('battle:submit_answer', { battleId, questionIndex, answer });
}

export async function rejoinBattle(battleId: string): Promise<void> {
  try {
    const socket = await connectBattleSocket();
    socket.emit('battle:rejoin', { battleId });
  } catch (err: any) {
    useBattleStore.getState().setError(err?.message || 'Could not reconnect to battle');
  }
}

export function disconnectBattleSocket(): void {
  if (activeSocket) {
    activeSocket.removeAllListeners();
    activeSocket.disconnect();
    activeSocket = null;
    myRoleIsP1 = null;
  }
}
