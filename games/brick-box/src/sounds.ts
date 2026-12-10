import type { SoundDef } from '@core/audio';

// Clips are levelled in assets/audio/brick-box/build.mjs; gains trim the mix.
const u = (n: string) => `./${n}.mp3`;
const s = (gain: number, name?: string): SoundDef => ({ url: u(name ?? ''), gain });

const defs: Record<string, number> = {
  tap: 0.45,
  select: 0.55,
  take: 0.7,
  place: 0.85,
  remove: 0.6,
  tick: 0.7,
  flip: 0.7,
  click: 0.7,
  lever: 0.8,
  jiggle: 0.7,
  locked: 0.75,
  winch: 0.7,
  gears: 0.7,
  jam: 0.75,
  slide: 0.8,
  clunk: 0.75,
  creak: 0.6,
  roll: 0.8,
  ramptick: 0.6,
  plink: 0.8,
  thud: 0.6,
  unlatch: 0.9,
  door: 0.85,
  drawer: 0.85,
  open: 0.55,
  hint: 0.6,
  invalid: 0.55,
  whoosh: 0.45,
  reveal: 0.9,
  win: 0.9,
};

export const SOUNDS: Record<string, SoundDef> = {};
for (const [name, gain] of Object.entries(defs)) SOUNDS[name] = s(gain, name);
// 11 bars at 96 bpm, crossfaded into its own start (see build.mjs).
SOUNDS.music = { url: u('music'), gain: 0.32, loop: { samples: 1213271, priming: 1105, rate: 44100 } };

/** Needed in the first seconds; the rest load right after. */
export const SFX_FIRST = ['tap', 'select', 'take', 'place', 'remove', 'tick', 'whoosh', 'locked', 'invalid'];
export const SFX_LATER = Object.keys(SOUNDS).filter((n) => !SFX_FIRST.includes(n));
