const mockUpdateUserProfile = jest.fn();
const mockRegisterPushToken = jest.fn();
const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockGetExpoPushTokenAsync = jest.fn();

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: 'proj-1' } } } } }));
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (obj: any) => obj.ios ?? obj.default },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: (...args: any[]) => mockGetPermissionsAsync(...args),
  requestPermissionsAsync: (...args: any[]) => mockRequestPermissionsAsync(...args),
  getExpoPushTokenAsync: (...args: any[]) => mockGetExpoPushTokenAsync(...args),
}));
jest.mock('../../api', () => ({
  api: {
    updateUserProfile: (...args: any[]) => mockUpdateUserProfile(...args),
    registerPushToken: (...args: any[]) => mockRegisterPushToken(...args),
  },
}));

import { requestAndRegisterPushToken } from '../../services/localNotifications';
import { runStartupLifecycle } from '../../services/startupLifecycle';

describe('App lifecycle: timezone sync & graceful push permission', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateUserProfile.mockResolvedValue({ timezone: 'Asia/Kolkata' });
    mockRegisterPushToken.mockResolvedValue({ success: true });
  });

  test('notification denial returns denied status gracefully without throwing or registering', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'undetermined' });
    mockRequestPermissionsAsync.mockResolvedValue({ status: 'denied' });

    const res = await requestAndRegisterPushToken();
    expect(res).toEqual({ status: 'denied', registered: false });
    expect(mockGetExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mockRegisterPushToken).not.toHaveBeenCalled();
  });

  test('granted notification permission fetches Expo push token and registers it with API', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[abc123]' });

    const res = await requestAndRegisterPushToken();
    expect(res).toEqual({ status: 'granted', registered: true, token: 'ExponentPushToken[abc123]' });
    expect(mockRegisterPushToken).toHaveBeenCalledWith('ExponentPushToken[abc123]');
  });

  test('runStartupLifecycle syncs IANA timezone once when changed and swallows push failure', async () => {
    const syncRef = { current: null as string | null };
    const result = await runStartupLifecycle({
      userId: 'u1',
      storedTimezone: 'UTC',
      detectedTimezone: 'Asia/Kolkata',
      syncedForUserRef: syncRef,
      updateProfile: mockUpdateUserProfile,
      registerNotifications: jest.fn().mockRejectedValue(new Error('denied')),
      initCache: jest.fn().mockResolvedValue(undefined),
    });

    expect(result.timezoneSynced).toBe(true);
    expect(mockUpdateUserProfile).toHaveBeenCalledWith({ timezone: 'Asia/Kolkata' });

    // Second call for the same user must not patch again
    await runStartupLifecycle({
      userId: 'u1',
      storedTimezone: 'UTC',
      detectedTimezone: 'Asia/Kolkata',
      syncedForUserRef: syncRef,
      updateProfile: mockUpdateUserProfile,
      registerNotifications: jest.fn().mockResolvedValue({ status: 'denied', registered: false }),
      initCache: jest.fn().mockResolvedValue(undefined),
    });
    expect(mockUpdateUserProfile).toHaveBeenCalledTimes(1);
  });
});
