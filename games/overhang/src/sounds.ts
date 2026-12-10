import type { SoundDef } from '@core/audio';

// snap, tumble, splash, win and the music loop were made for Overhang; the rest are
// the collection's own MIT sounds, reused.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.8 },
  pick: { url: u('part_pick'), gain: 0.8 },
  snap: { url: u('snap'), gain: 0.95 },
  tumble: { url: u('tumble'), gain: 0.75 },
  splash: { url: u('splash'), gain: 0.7 },
  bonk: { url: u('bonk'), gain: 0.6 },
  lift: { url: u('part_pop'), gain: 0.7 },
  undo: { url: u('erase'), gain: 0.8 },
  hint: { url: u('hint'), gain: 0.75 },
  win: { url: u('win'), gain: 0.85 },
  star: { url: u('star'), gain: 0.7 },
  set_done: { url: u('set_done'), gain: 0.85 },
  // 28.524 s at 44.1 kHz, 1,105 samples of MP3 priming.
  music_loop: { url: u('music_loop'), gain: 0.3, loop: { samples: 1257908, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'pick', 'snap', 'tumble', 'bonk', 'lift'];
export const SFX_LATER = ['splash', 'undo', 'hint', 'win', 'star', 'set_done', 'music_loop'];
