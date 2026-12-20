# Audio Assets — GATE Aptitude Trainer

This directory contains the 10 bundled UI sound effects used by the app.

## Inventory

| Filename | Trigger | Perceived level / playback volume | Duration | Size |
| --- | --- | --- | --- | --- |
| `button-tap.mp3` | General UI button press | Subtle (-6 dB, 30%) | 72 ms | 2.1 KB |
| `timer-tick.mp3` | Sprint countdown warning tick | Subtle (-6 dB, 20%) | 90 ms | 2.5 KB |
| `pop-correct.mp3` | Correct answer feedback | Standard (0 dB, 60%) | 260 ms | 4.9 KB |
| `descending-wrong.mp3` | Incorrect answer feedback | Standard (-1 dB, 70%) | 341 ms | 6.6 KB |
| `mascot-jump.mp3` | Sprinty mascot hop animation | Standard (-2 dB, 50%) | 240 ms | 4.9 KB |
| `xp-earn.mp3` | XP counter increment / reward | Standard (-1 dB, 60%) | 300 ms | 5.8 KB |
| `streak-chime.mp3` | Streak milestone / combo | Prominent (0 dB, 80%) | 580 ms | 10.2 KB |
| `sprint-start.mp3` | Beginning a timed sprint | Prominent (0 dB, 50%) | 480 ms | 8.6 KB |
| `sprint-end.mp3` | Completing a sprint | Prominent (0 dB, 50%) | 780 ms | 13.1 KB |
| `level-up.mp3` | Level / league promotion | Prominent (0 dB, 90%) | 1200 ms | 19.6 KB |

## Specifications

- **Format:** MPEG-1 Layer 3 (`.mp3`), 44.1 kHz, Mono, 128 kbps CBR (`libmp3lame`)
- **Size budget:** Strictly under 100 KB per file (current range: 2.1–19.6 KB)
- **Levels:** Peak-normalized to `-1.5 dBFS` (plus per-cue relative gain) with a `-1 dBFS` limiter safety ceiling; no clipping
- **Hygiene:** Leading silence trimmed to under 10 ms; 5–15 ms fade-in/fade-out ramps prevent click artifacts

## License

All files are **CC0 / Original Synthesized Royalty-Free SFX**, generated deterministically from
math and seeded noise by `client/scripts/generate-audio-sfx.mjs`. No third-party samples are used.

## Regeneration

Requires Node.js and `ffmpeg` / `ffprobe` (with `libmp3lame`) on `PATH`.

```bash
cd client
npm run generate:audio
# or: node ./scripts/generate-audio-sfx.mjs
```

The script synthesizes temporary 44.1 kHz / 16-bit PCM mono WAVs, applies peak normalization
and per-cue relative gain, encodes through `ffmpeg` (`silenceremove`, `alimiter`,
`-ar 44100 -ac 1 -b:a 128k -codec:a libmp3lame`), deletes temporary WAVs, prints a
size/duration summary, and exits non-zero if any file is under 1 KB, over 100 KB, has an
invalid MP3 header, or falls outside its target duration range.

## Playback & Bundling

- `client/src/services/audio.ts` maps all 10 files with static `require()` calls so Metro
  bundles them on native and web; `expo-av` is loaded lazily and works on iOS, Android, and web.
- Rapid repeated triggers restart playback via `replayAsync()`.
- The master volume/mute preference from Settings (`FeedbackProvider`) scales every cue and
  propagates volume updates to all loaded sound objects.
- `client/src/services/__tests__/audioAssets.test.ts` verifies the inventory, size budget,
  and MP3 headers automatically.
