/**
 * audioAssets.test.ts
 * Guards the bundled SFX inventory against zero-byte stubs, oversized files,
 * and invalid MP3 headers.
 */

import fs from 'node:fs';
import path from 'node:path';

const AUDIO_DIR = path.resolve(__dirname, '../../../assets/audio');

const CANONICAL_FILES = [
  'button-tap.mp3',
  'descending-wrong.mp3',
  'level-up.mp3',
  'mascot-jump.mp3',
  'pop-correct.mp3',
  'sprint-end.mp3',
  'sprint-start.mp3',
  'streak-chime.mp3',
  'timer-tick.mp3',
  'xp-earn.mp3',
] as const;

const MIN_BYTES = 1024;
const MAX_BYTES = 100 * 1024;

function hasValidMp3Header(bytes: Buffer): boolean {
  if (bytes.length < 4) return false;

  const isId3v2 =
    bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;

  if (isId3v2) {
    // Ensure an MPEG audio frame follows the ID3v2 tag.
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);
    const frameOffset = 10 + tagSize;
    if (frameOffset + 1 >= bytes.length) return false;
    return bytes[frameOffset] === 0xff && (bytes[frameOffset + 1] & 0xe0) === 0xe0;
  }

  return bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
}

describe('audio asset integrity', () => {
  test('audio directory contains exactly the canonical MP3 inventory', () => {
    expect(fs.existsSync(AUDIO_DIR)).toBe(true);
    const mp3Files = fs
      .readdirSync(AUDIO_DIR)
      .filter((name) => name.toLowerCase().endsWith('.mp3'))
      .sort();
    expect(mp3Files).toEqual([...CANONICAL_FILES].sort());
  });

  test.each(CANONICAL_FILES)('%s exists, fits the size budget, and is a valid MP3', (filename) => {
    const filePath = path.join(AUDIO_DIR, filename);
    expect(fs.existsSync(filePath)).toBe(true);

    const stat = fs.statSync(filePath);
    expect(stat.isFile()).toBe(true);
    expect(stat.size).toBeGreaterThan(MIN_BYTES);
    expect(stat.size).toBeLessThan(MAX_BYTES);

    const bytes = fs.readFileSync(filePath);
    expect(hasValidMp3Header(bytes)).toBe(true);
  });

  test('no zero-byte or unlisted MP3 files exist in the audio directory', () => {
    const entries = fs.readdirSync(AUDIO_DIR, { withFileTypes: true });
    const mp3Entries = entries.filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')
    );
    const unlistedZeroByte = mp3Entries.filter(
      (entry) =>
        !CANONICAL_FILES.includes(entry.name as (typeof CANONICAL_FILES)[number]) &&
        fs.statSync(path.join(AUDIO_DIR, entry.name)).size === 0
    );
    const anyZeroByte = mp3Entries.filter(
      (entry) => fs.statSync(path.join(AUDIO_DIR, entry.name)).size === 0
    );
    expect(unlistedZeroByte).toEqual([]);
    expect(anyZeroByte).toEqual([]);
  });
});
