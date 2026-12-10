import type { SoundDef } from '@core/audio';

// servo, grip and music_loop: made for this game with ElevenLabs.
// The rest are reused from the other Toybox games (same licence).
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.3 },
  select: { url: u('select'), gain: 0.9 },
  snap: { url: u('part_snap'), gain: 0.55 },
  pop: { url: u('part_pop'), gain: 0.5 },
  invalid: { url: u('invalid'), gain: 0.9 },
  bonk: { url: u('bonk'), gain: 0.75 },
  hint: { url: u('hint'), gain: 0.55 },
  place: { url: u('place'), gain: 0.95 },
  solved: { url: u('solved'), gain: 0.75 },
  star: { url: u('star'), gain: 0.6 },
  servo: { url: u('servo'), gain: 0.7 },
  grip: { url: u('grip'), gain: 0.45 },
  // 12 bars at 100 bpm, cut on the bar line.
  music_loop: { url: u('music_loop'), gain: 0.32, loop: { samples: 1270080, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'select', 'snap', 'pop', 'invalid', 'servo', 'grip', 'place'];
export const SFX_LATER = ['bonk', 'hint', 'solved', 'star', 'music_loop'];
