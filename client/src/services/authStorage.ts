import { Platform } from 'react-native';

const ACCESS = 'gate_access_token';
const OWNER = 'gate_session_owner';
export const getSessionOwner = () => getItem(OWNER);
export const setSessionOwner = (userId?: string) => userId ? setItem(OWNER, userId) : deleteItem(OWNER);
const REFRESH = 'gate_refresh_token';

const memoryStore = new Map<string, string>();
const secureStore = () => require('expo-secure-store') as typeof import('expo-secure-store');

export async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch {
      // Restricted browser storage falls back to in-memory map.
    }
    return memoryStore.get(key) ?? null;
  }
  return secureStore().getItemAsync(key);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch {
      // Restricted browser storage falls back to in-memory map.
    }
    memoryStore.set(key, value);
    return;
  }
  await secureStore().setItemAsync(key, value);
}

export async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors when clearing.
    }
    memoryStore.delete(key);
    return;
  }
  await secureStore().deleteItemAsync(key);
}

export async function getTokens() {
  const [accessToken, refreshToken] = await Promise.all([getItem(ACCESS), getItem(REFRESH)]);
  return { accessToken, refreshToken };
}

export async function saveTokens(accessToken: string, refreshToken: string) {
  await Promise.all([setItem(ACCESS, accessToken), setItem(REFRESH, refreshToken)]);
}

export async function clearTokens() {
  await Promise.all([deleteItem(ACCESS), deleteItem(REFRESH), deleteItem(OWNER)]);
}
