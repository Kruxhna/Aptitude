/**
 * audio.test.ts
 * Unit tests for the AudioService singleton (expo-audio).
 */

const mockSeekTo = jest.fn().mockResolvedValue(undefined);
const mockPlay = jest.fn();
const mockRemove = jest.fn();
const mockPlayers: Array<{ volume: number; seekTo: jest.Mock; play: jest.Mock; remove: jest.Mock }> = [];
const mockCreateAudioPlayer = jest.fn((..._args: any[]) => {
  const player = {
    volume: 1,
    seekTo: mockSeekTo,
    play: mockPlay,
    remove: mockRemove,
  };
  mockPlayers.push(player);
  return player;
});
const mockSetAudioModeAsync = jest.fn().mockResolvedValue(undefined);

jest.mock('expo-audio', () => ({
  createAudioPlayer: (...args: any[]) => mockCreateAudioPlayer(...args),
  setAudioModeAsync: (...args: any[]) => mockSetAudioModeAsync(...args),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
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

import { audioService } from '../audio';

beforeEach(async () => {
  await audioService.unloadAll();
  mockPlayers.length = 0;
  jest.clearAllMocks();
  audioService.setEnabled(true);
  audioService.setVolume(100);
});

describe('AudioService', () => {
  describe('loadSounds()', () => {
    test('calls setAudioModeAsync to configure session', async () => {
      await audioService.loadSounds();
      expect(mockSetAudioModeAsync).toHaveBeenCalledTimes(1);
    });

    test('creates player instances for all 10 tracks', async () => {
      await audioService.loadSounds();
      expect(mockCreateAudioPlayer).toHaveBeenCalledTimes(10);
    });
  });

  describe('volume mapping', () => {
    test('masterVolumeFraction maps 100% → 1.0', () => {
      audioService.setVolume(100);
      expect(audioService.masterVolumeFraction).toBeCloseTo(1.0);
    });

    test('masterVolumeFraction maps 0% → 0.0', () => {
      audioService.setVolume(0);
      expect(audioService.masterVolumeFraction).toBeCloseTo(0.0);
    });

    test('masterVolumeFraction maps 70% → 0.7', () => {
      audioService.setVolume(70);
      expect(audioService.masterVolumeFraction).toBeCloseTo(0.7);
    });

    test('setVolume clamps above 100 to 1.0', () => {
      audioService.setVolume(200);
      expect(audioService.masterVolumeFraction).toBeCloseTo(1.0);
    });

    test('setVolume clamps below 0 to 0.0', () => {
      audioService.setVolume(-50);
      expect(audioService.masterVolumeFraction).toBeCloseTo(0.0);
    });
  });

  describe('enable/disable', () => {
    test('playSound does NOT play when disabled', async () => {
      await audioService.loadSounds();
      audioService.setEnabled(false);
      audioService.correct();
      await new Promise((r) => setTimeout(r, 30));
      expect(mockPlay).not.toHaveBeenCalled();
    });

    test('playSound plays when enabled', async () => {
      await audioService.loadSounds();
      audioService.setEnabled(true);
      audioService.correct();
      await new Promise((r) => setTimeout(r, 30));
      expect(mockSeekTo).toHaveBeenCalledWith(0);
      expect(mockPlay).toHaveBeenCalledTimes(1);
    });
  });

  describe('volume propagation', () => {
    test('setVolume applies the scaled volume to all 10 loaded players', async () => {
      await audioService.loadSounds();
      audioService.setVolume(50);

      expect(mockPlayers).toHaveLength(10);
      const applied = mockPlayers.map((p) => Number(p.volume.toFixed(2)));
      expect(applied).toEqual(
        expect.arrayContaining([0.1, 0.15, 0.25, 0.3, 0.35, 0.4, 0.45])
      );
    });

    test('playing a cue multiplies its base volume by master volume', async () => {
      await audioService.loadSounds();
      audioService.setVolume(50);
      jest.clearAllMocks();

      audioService.correct();
      await new Promise((r) => setTimeout(r, 30));

      expect(mockPlayers[0].volume).toBeCloseTo(0.3);
      expect(mockSeekTo).toHaveBeenCalledWith(0);
      expect(mockPlay).toHaveBeenCalledTimes(1);
    });
  });

  describe('rapid repeated playback', () => {
    test('rewinds and plays cleanly on every rapid trigger', async () => {
      await audioService.loadSounds();
      jest.clearAllMocks();
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      for (let i = 0; i < 5; i++) {
        audioService.buttonTap();
      }
      audioService.timerTick();
      await new Promise((r) => setTimeout(r, 30));

      expect(mockSeekTo).toHaveBeenCalledTimes(6);
      expect(mockPlay).toHaveBeenCalledTimes(6);
      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    test('muted service skips playback', async () => {
      await audioService.loadSounds();
      jest.clearAllMocks();

      audioService.setEnabled(false);
      audioService.buttonTap();
      audioService.timerTick();
      await new Promise((r) => setTimeout(r, 30));

      expect(mockSeekTo).not.toHaveBeenCalled();
      expect(mockPlay).not.toHaveBeenCalled();
    });
  });

  describe('named methods', () => {
    beforeEach(async () => {
      await audioService.loadSounds();
    });

    const namedMethods = [
      'correct', 'wrong', 'streakChime', 'levelUp',
      'sprintStart', 'sprintEnd', 'buttonTap', 'xpEarn',
      'mascotJump', 'timerTick',
    ] as const;

    test.each(namedMethods.map((m) => [m]))('%s() rewinds and plays', async (method) => {
      jest.clearAllMocks();
      (audioService[method] as () => void)();
      await new Promise((r) => setTimeout(r, 30));
      expect(mockSeekTo).toHaveBeenCalledWith(0);
      expect(mockPlay).toHaveBeenCalled();
    });
  });

  describe('unloadAll()', () => {
    test('calls remove for each loaded player', async () => {
      await audioService.loadSounds();
      await audioService.unloadAll();
      expect(mockRemove).toHaveBeenCalledTimes(10);
    });
  });
});
