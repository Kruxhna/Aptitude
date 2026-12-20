/**
 * package-plumbing.test.ts
 * Ensures required Expo/mobile dependencies resolve and core services load cleanly.
 */

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../assets/audio/pop-correct.mp3', () => 1, { virtual: true });
jest.mock('../../../assets/audio/descending-wrong.mp3', () => 2, { virtual: true });
jest.mock('../../../assets/audio/streak-chime.mp3', () => 3, { virtual: true });
jest.mock('../../../assets/audio/level-up.mp3', () => 4, { virtual: true });
jest.mock('../../../assets/audio/sprint-start.mp3', () => 5, { virtual: true });
jest.mock('../../../assets/audio/sprint-end.mp3', () => 6, { virtual: true });
jest.mock('../../../assets/audio/timer-tick.mp3', () => 7, { virtual: true });
jest.mock('../../../assets/audio/button-tap.mp3', () => 8, { virtual: true });
jest.mock('../../../assets/audio/xp-earn.mp3', () => 9, { virtual: true });
jest.mock('../../../assets/audio/mascot-jump.mp3', () => 10, { virtual: true });

describe('client package plumbing', () => {
  test('resolves expo-sqlite, expo-notifications, and socket.io-client', () => {
    expect(() => require.resolve('expo-sqlite')).not.toThrow();
    expect(() => require.resolve('expo-notifications')).not.toThrow();
    expect(() => require.resolve('socket.io-client')).not.toThrow();
  });

  test('imports questionCache, localNotifications, useBattleStore, and audio service', () => {
    const questionCache = require('../questionCache');
    const localNotifications = require('../localNotifications');
    const { useBattleStore } = require('../../stores/useBattleStore');
    const { audioService } = require('../audio');

    expect(typeof questionCache.cacheQuestions).toBe('function');
    expect(typeof questionCache.getCachedQuestions).toBe('function');
    expect(typeof localNotifications.scheduleDailyStreakPreservationNotification).toBe('function');
    expect(typeof useBattleStore.getState).toBe('function');
    expect(typeof audioService.loadSounds).toBe('function');
  });
});
