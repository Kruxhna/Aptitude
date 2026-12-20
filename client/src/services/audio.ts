/**
 * audio.ts
 * Central audio playback service for GATE Aptitude Trainer.
 *
 * Architecture:
 *   - Singleton AudioService class
 *   - All sounds pre-loaded at app startup via loadSounds()
 *   - Each named method plays with its optimal volume
 *   - Gracefully logs and skips any asset that fails to load (no crash)
 *   - Volume is scaled: userVolume (0–100) × perSoundVolume (0.0–1.0)
 *   - Safe try-catch wrappers around all native and web operations
 *
 * Usage:
 *   import { audioService } from '../services/audio';
 *   await audioService.loadSounds();    // once, in root layout
 *   audioService.correct();             // fire-and-forget
 *   audioService.setVolume(80);         // adjust master volume
 *   audioService.setEnabled(false);     // mute all
 *   audioService.unloadAll();           // cleanup on unmount
 */

// Load expo-audio lazily so static web rendering never evaluates it at module load.
// expo-audio replaces expo-av (removed in Expo SDK 55+).
type ExpoAudioModule = typeof import('expo-audio');
type AudioPlayerInstance = import('expo-audio').AudioPlayer;
let audioModule: ExpoAudioModule | null = null;
let audioModuleResolved = false;

function getAudioModule(): ExpoAudioModule | null {
  if (audioModuleResolved) return audioModule;
  audioModuleResolved = true;
  try {
    const mod = require('expo-audio');
    audioModule =
      typeof mod?.createAudioPlayer === 'function'
        ? mod
        : typeof mod?.default?.createAudioPlayer === 'function'
          ? mod.default
          : null;
  } catch {
    // expo-audio not available — all sounds become safe no-ops
    audioModule = null;
  }
  return audioModule;
}

// ─── Sound file registry ─────────────────────────────────────────────────────
// Keys map to files in /client/assets/audio/<key>.mp3. Every asset is required
// statically so Metro bundles all 10 MP3s on native and web.

const SOUND_REGISTRY: Record<string, any> = {
  'pop-correct':      require('../../assets/audio/pop-correct.mp3'),
  'descending-wrong': require('../../assets/audio/descending-wrong.mp3'),
  'streak-chime':     require('../../assets/audio/streak-chime.mp3'),
  'level-up':         require('../../assets/audio/level-up.mp3'),
  'sprint-start':     require('../../assets/audio/sprint-start.mp3'),
  'sprint-end':       require('../../assets/audio/sprint-end.mp3'),
  'timer-tick':       require('../../assets/audio/timer-tick.mp3'),
  'button-tap':       require('../../assets/audio/button-tap.mp3'),
  'xp-earn':          require('../../assets/audio/xp-earn.mp3'),
  'mascot-jump':      require('../../assets/audio/mascot-jump.mp3'),
};

// Per-cue balance (0.0–1.0), multiplied by the user's master volume.
const SOUND_VOLUMES: Record<string, number> = {
  'pop-correct': 0.6,
  'descending-wrong': 0.7,
  'streak-chime': 0.8,
  'level-up': 0.9,
  'sprint-start': 0.5,
  'sprint-end': 0.5,
  'timer-tick': 0.2,
  'button-tap': 0.3,
  'xp-earn': 0.6,
  'mascot-jump': 0.5,
};
const DEFAULT_SOUND_VOLUME = 0.5;

// ─── AudioService ─────────────────────────────────────────────────────────────

class AudioService {
  private sounds: Map<string, AudioPlayerInstance> = new Map();
  private soundVolumes: Map<string, number> = new Map();
  private _enabled = true;
  private _masterVolume = 70; // 0–100

  /** Master enable/disable toggle. When false, all play() calls are no-ops. */
  setEnabled(enabled: boolean): void {
    this._enabled = enabled;
  }

  /** Set master volume (0–100). Applied multiplicatively with per-sound volume. */
  setVolume(volume: number): void {
    this._masterVolume = Math.max(0, Math.min(100, volume));
    // Propagate the new master volume to every loaded player instance.
    for (const [name, player] of this.sounds.entries()) {
      try {
        player.volume = this.resolveVolume(name);
      } catch {
        // Ignore released player objects
      }
    }
  }

  get masterVolumeFraction(): number {
    return this._masterVolume / 100;
  }

  private resolveVolume(name: string, perSoundVolume?: number): number {
    const base =
      perSoundVolume ??
      this.soundVolumes.get(name) ??
      SOUND_VOLUMES[name] ??
      DEFAULT_SOUND_VOLUME;
    return Math.max(0, Math.min(1, base * this.masterVolumeFraction));
  }

  /**
   * Preload all sounds from SOUND_REGISTRY.
   * Runs asynchronously after preferences resolve so it never blocks startup.
   * Assets that fail to load are logged and skipped.
   */
  async loadSounds(): Promise<void> {
    const audio = getAudioModule();
    if (!audio) return; // expo-audio unavailable

    try {
      // Configure audio session for low-latency playback mixed with system audio
      await audio.setAudioModeAsync({
        allowsRecording: false,
        shouldPlayInBackground: false,
        playsInSilentMode: false,
        interruptionMode: 'duckOthers',
        shouldRouteThroughEarpiece: false,
      });
    } catch (err) {
      console.warn('[AudioService] setAudioModeAsync failed:', err);
    }

    const entries = Object.entries(SOUND_REGISTRY);
    await Promise.all(
      entries.map(async ([name, source]) => {
        try {
          const player = audio.createAudioPlayer(source, { keepAudioSessionActive: true });
          player.volume = this.resolveVolume(name);
          this.sounds.set(name, player);
        } catch (err) {
          // Gracefully skip a corrupt or unavailable asset
          console.warn(`[AudioService] Could not load sound "${name}":`, err);
        }
      })
    );
  }

  /** Play a registered sound by name with an optional per-sound volume (0.0–1.0). */
  async playSound(name: string, perSoundVolume?: number): Promise<void> {
    if (!this._enabled) return;
    const player = this.sounds.get(name);
    if (!player) return; // Not loaded or skipped during load

    const baseVolume = perSoundVolume ?? SOUND_VOLUMES[name] ?? DEFAULT_SOUND_VOLUME;
    this.soundVolumes.set(name, baseVolume);

    try {
      player.volume = this.resolveVolume(name, baseVolume);
      // expo-audio does not rewind on finish; seekTo(0) restarts rapid cues cleanly.
      await player.seekTo(0);
      player.play();
    } catch (err) {
      console.warn(`[AudioService] Failed to play "${name}":`, err);
    }
  }

  // ── Named playback methods ────────────────────────────────────────────────
  // Volumes are tuned for balance: correct/wrong louder, UI taps quieter.

  /** Subtle pop — correct answer. */
  correct(): void { this.playSound('pop-correct', 0.6).catch(() => {}); }

  /** Descending tone — wrong answer. */
  wrong(): void { this.playSound('descending-wrong', 0.7).catch(() => {}); }

  /** Satisfying chime — streak continued or milestone. */
  streakChime(): void { this.playSound('streak-chime', 0.8).catch(() => {}); }

  /** Celebratory fanfare — level up or achievement. */
  levelUp(): void { this.playSound('level-up', 0.9).catch(() => {}); }

  /** Quick whoosh — sprint begins. */
  sprintStart(): void { this.playSound('sprint-start', 0.5).catch(() => {}); }

  /** Gentle completion sound — sprint results shown. */
  sprintEnd(): void { this.playSound('sprint-end', 0.5).catch(() => {}); }

  /** Light tap — UI button interaction. */
  buttonTap(): void { this.playSound('button-tap', 0.3).catch(() => {}); }

  /** Coin-like sound — XP counter increments. */
  xpEarn(): void { this.playSound('xp-earn', 0.6).catch(() => {}); }

  /** Playful bounce — SPRINTY mascot jumps. */
  mascotJump(): void { this.playSound('mascot-jump', 0.5).catch(() => {}); }

  /** Subtle tick — final 5 seconds countdown. */
  timerTick(): void { this.playSound('timer-tick', 0.2).catch(() => {}); }

  /**
   * Release all sound objects from native memory.
   * Call in root layout cleanup (useEffect return) or on logout.
   */
  async unloadAll(): Promise<void> {
    for (const player of this.sounds.values()) {
      try { player.remove(); } catch { /* ignore */ }
    }
    this.sounds.clear();
  }
}

// ─── Exported singleton ──────────────────────────────────────────────────────

export const audioService = new AudioService();
export default audioService;
