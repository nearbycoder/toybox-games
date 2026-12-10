import type { SoundDef } from '@core/audio';

// Gains are set after loudness matching the clips against each other.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.3 },
  part_pick: { url: u('part_pick'), gain: 0.6 },
  part_place: { url: u('part_place'), gain: 0.8 },
  mesh: { url: u('mesh'), gain: 0.6 },
  invalid: { url: u('invalid'), gain: 0.5 },
  belt: { url: u('belt'), gain: 0.7 },
  lever: { url: u('lever'), gain: 0.7 },
  run: { url: u('run'), gain: 0.8 },
  spray: { url: u('spray'), gain: 0.78 },
  bloom: { url: u('bloom'), gain: 1.0 },
  launch: { url: u('launch'), gain: 0.6 },
  pot: { url: u('pot'), gain: 0.8 },
  splash: { url: u('splash'), gain: 0.7 },
  jam: { url: u('jam'), gain: 0.7 },
  gate: { url: u('gate'), gain: 0.7 },
  fail: { url: u('fail'), gain: 0.6 },
  solved: { url: u('solved'), gain: 1.0 },
  star: { url: u('star'), gain: 0.7 },
  hint: { url: u('hint'), gain: 0.6 },
  garden: { url: u('garden'), gain: 0.9 },
  // Quiet loop while the machine runs (3 s, generated loopable).
  machine: { url: u('machine'), gain: 0.55, loop: { samples: 132300, priming: 1105, rate: 44100 } },
  // Loop points measured from the source files. music_loop: 20 bars
  // at 92 bpm (title, Sunny Meadow); music_loop2: 24 bars at 96 bpm (Lily Pond,
  // Orchard, dailies), fetched the first time it's needed.
  music_loop: { url: u('music_loop'), gain: 0.3, loop: { samples: 2300870, priming: 1105, rate: 44100 } },
  music_loop2: { url: u('music_loop2'), gain: 0.3, loop: { samples: 2646000, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'part_pick', 'part_place', 'mesh', 'invalid', 'run'];
export const SFX_LATER = ['belt', 'lever', 'spray', 'bloom', 'launch', 'pot', 'splash', 'jam', 'gate', 'fail', 'solved', 'star', 'hint', 'garden', 'machine', 'music_loop'];
