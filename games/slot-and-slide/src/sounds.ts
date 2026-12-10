import type { SoundDef } from '@core/audio';

// lock, slide and music_loop are this game's own (see the project's
// assets/audio/slot-and-slide/README.md). The rest are the repo's MIT clips
// from Daily Brick and Fishbowl Express, renamed for their job here.
const u = (n: string) => `./audio/${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.35 },
  select: { url: u('select'), gain: 0.9 },
  slide: { url: u('slide'), gain: 0.32 },
  place: { url: u('place'), gain: 0.85 },
  lock: { url: u('lock'), gain: 1.0 },
  undo: { url: u('undo'), gain: 0.6 },
  bonk: { url: u('bonk'), gain: 0.75 },
  nope: { url: u('nope'), gain: 0.5 },
  hint: { url: u('hint'), gain: 0.6 },
  tick: { url: u('tick'), gain: 0.5 },
  solved: { url: u('solved'), gain: 0.75 },
  set_done: { url: u('set_done'), gain: 0.8 },
  turn: { url: u('turn'), gain: 0.22 },
  // 8 bars at 100 BPM: 846,720 samples; 576 encoder + 529 decoder delay.
  music_loop: { url: u('music_loop'), gain: 0.3, loop: { samples: 846720, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'select', 'slide', 'place', 'bonk'];
export const SFX_LATER = ['lock', 'undo', 'nope', 'hint', 'tick', 'solved', 'set_done', 'turn', 'music_loop'];
