const ACCESS = 'gate_access_token';
const REFRESH = 'gate_refresh_token';

const secureStore = () => require('expo-secure-store') as typeof import('expo-secure-store');

export async function getTokens() {
  const store = await secureStore();
  const [accessToken, refreshToken] = await Promise.all([
    store.getItemAsync(ACCESS),
    store.getItemAsync(REFRESH),
  ]);
  return { accessToken, refreshToken };
}

export async function saveTokens(accessToken: string, refreshToken: string) {
  const store = await secureStore();
  await Promise.all([
    store.setItemAsync(ACCESS, accessToken),
    store.setItemAsync(REFRESH, refreshToken),
  ]);
}

export async function clearTokens() {
  const store = await secureStore();
  await Promise.all([store.deleteItemAsync(ACCESS), store.deleteItemAsync(REFRESH)]);
}
