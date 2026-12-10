import type { SoundDef } from '@core/audio';

// Flat files next to index.html. music_loop, amb_harbor, horn and lighthouse were
// made for this game; the rest are MIT sounds shared with the other Toybox games.
// Loops: mono, 96 kbps, 44.1 kHz. Priming is 576 encoder + 529 decoder delay.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  tap: { url: u('tap'), gain: 0.7 },
  snap: { url: u('snap'), gain: 1.0 },
  snap_soft: { url: u('snap_soft'), gain: 0.42 },
  empty: { url: u('empty'), gain: 0.7 },
  coins: { url: u('coins'), gain: 0.55 },
  pop: { url: u('pop'), gain: 0.8 },
  hop: { url: u('hop'), gain: 0.55 },
  splash: { url: u('splash'), gain: 0.65 },
  horn: { url: u('horn'), gain: 0.6 },
  bloom: { url: u('bloom'), gain: 0.8 },
  built: { url: u('built'), gain: 0.9 },
  district: { url: u('district'), gain: 0.9 },
  upgrade: { url: u('upgrade'), gain: 0.9 },
  calm: { url: u('calm'), gain: 0.8 },
  lighthouse: { url: u('lighthouse'), gain: 0.95 },
  // A 26.5 s loop: the last 1.5 s are crossfaded into the start (equal power).
  music_loop: { url: u('music_loop'), gain: 0.36, loop: { samples: 1170062, priming: 1105, rate: 44100 } },
  amb_harbor: { url: u('amb_harbor'), gain: 0.5, loop: { samples: 220500, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['tap', 'snap', 'snap_soft', 'empty', 'coins', 'pop'];
export const SFX_LATER = Object.keys(SOUNDS).filter((n) => !SFX_FIRST.includes(n));
