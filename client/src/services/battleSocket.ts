import { io, Socket } from 'socket.io-client';
import { BASE_HOST_URL } from '../api';
import { getTokens } from './authStorage';

export async function connectBattleSocket(): Promise<Socket> {
  const { accessToken } = await getTokens();
  if (!accessToken) throw new Error('Sign in before connecting to battles');
  return io(BASE_HOST_URL, { transports: ['websocket'], auth: { token: accessToken } });
}
