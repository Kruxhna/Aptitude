jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { clearTokens, getTokens, saveTokens } from '../authStorage';
import { toApiError } from '../../api';

const store = SecureStore as jest.Mocked<typeof SecureStore>;

describe('auth token storage', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as any).OS = 'ios';
  });

  afterAll(() => {
    (Platform as any).OS = originalOS;
    delete (globalThis as any).window;
  });

  it('stores access and refresh tokens in SecureStore on native', async () => {
    await saveTokens('access-token', 'refresh-token');
    expect(store.setItemAsync).toHaveBeenNthCalledWith(1, 'gate_access_token', 'access-token');
    expect(store.setItemAsync).toHaveBeenNthCalledWith(2, 'gate_refresh_token', 'refresh-token');
  });

  it('reads and clears both credentials on native', async () => {
    store.getItemAsync.mockResolvedValueOnce('access-token').mockResolvedValueOnce('refresh-token');
    await expect(getTokens()).resolves.toEqual({ accessToken: 'access-token', refreshToken: 'refresh-token' });
    await clearTokens();
    expect(store.deleteItemAsync).toHaveBeenCalledWith('gate_access_token');
    expect(store.deleteItemAsync).toHaveBeenCalledWith('gate_refresh_token');
  });

  it('uses localStorage on web without invoking expo-secure-store', async () => {
    (Platform as any).OS = 'web';
    const data = new Map<string, string>();
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => { data.set(k, v); },
        removeItem: (k: string) => { data.delete(k); },
      },
    };

    await saveTokens('web-access', 'web-refresh');
    await expect(getTokens()).resolves.toEqual({ accessToken: 'web-access', refreshToken: 'web-refresh' });
    await clearTokens();
    await expect(getTokens()).resolves.toEqual({ accessToken: null, refreshToken: null });
    expect(store.setItemAsync).not.toHaveBeenCalled();
    expect(store.getItemAsync).not.toHaveBeenCalled();
    expect(store.deleteItemAsync).not.toHaveBeenCalled();
  });
});

describe('toApiError', () => {
  it('surfaces first Zod detail message on 400 validation errors', () => {
    const err = toApiError(
      {
        response: {
          status: 400,
          data: {
            error: 'Validation failed',
            details: [{ path: 'password', message: 'Password must be at least 8 characters' }],
          },
        },
      },
      'Fallback'
    );
    expect(err.status).toBe(400);
    expect(err.message).toBe('Password must be at least 8 characters');
  });

  it('surfaces conflict error message and code on 409', () => {
    const err = toApiError(
      {
        response: {
          status: 409,
          data: {
            error: 'An account with this email already exists',
            code: 'EMAIL_ALREADY_EXISTS',
          },
        },
      },
      'Fallback'
    );
    expect(err.status).toBe(409);
    expect(err.code).toBe('EMAIL_ALREADY_EXISTS');
    expect(err.message).toBe('An account with this email already exists');
  });

  it('reports unreachable server on network errors', () => {
    const err = toApiError(new TypeError('Failed to fetch'), 'Fallback');
    expect(err.code).toBe('NETWORK_ERROR');
    expect(err.message).toContain('Cannot reach the server');
  });
});
