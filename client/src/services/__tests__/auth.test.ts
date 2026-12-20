jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import { clearTokens, getTokens, saveTokens } from '../authStorage';

const store = SecureStore as jest.Mocked<typeof SecureStore>;

describe('auth token storage', () => {
  beforeEach(() => jest.clearAllMocks());

  it('stores access and refresh tokens in SecureStore', async () => {
    await saveTokens('access-token', 'refresh-token');
    expect(store.setItemAsync).toHaveBeenNthCalledWith(1, 'gate_access_token', 'access-token');
    expect(store.setItemAsync).toHaveBeenNthCalledWith(2, 'gate_refresh_token', 'refresh-token');
  });

  it('reads and clears both credentials', async () => {
    store.getItemAsync.mockResolvedValueOnce('access-token').mockResolvedValueOnce('refresh-token');
    await expect(getTokens()).resolves.toEqual({ accessToken: 'access-token', refreshToken: 'refresh-token' });
    await clearTokens();
    expect(store.deleteItemAsync).toHaveBeenCalledWith('gate_access_token');
    expect(store.deleteItemAsync).toHaveBeenCalledWith('gate_refresh_token');
  });
});
