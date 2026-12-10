import type { SoundDef } from '@core/audio';

// Sound files in public/. The loudness ladder is in the files themselves:
// taps and notes peak near -14 dBFS, placing at -4.6, the solve and set
// jingles at -2. Gains here only trim the mix.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.9 },
  select: { url: u('select'), gain: 0.9 },
  place: { url: u('place'), gain: 0.85 },
  erase: { url: u('erase'), gain: 0.9 },
  note: { url: u('note'), gain: 0.9 },
  look: { url: u('look'), gain: 0.9 },
  line_ok: { url: u('line_ok'), gain: 0.9 },
  error: { url: u('error'), gain: 0.9 },
  hint: { url: u('hint'), gain: 0.9 },
  solved: { url: u('solved'), gain: 0.9 },
  rise: { url: u('rise'), gain: 0.7 },
  set_done: { url: u('set_done'), gain: 0.9 },
  // 16 bars at 96 BPM, 1,764,000 samples; 1,105 samples of MP3 priming.
  music_loop: { url: u('music_loop'), gain: 0.34, loop: { samples: 1764000, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'select', 'place', 'erase', 'note', 'look'];
export const SFX_LATER = ['line_ok', 'error', 'hint', 'solved', 'rise', 'set_done', 'music_loop'];
