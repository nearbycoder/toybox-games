import type { SoundDef } from '@core/audio';

// Flat files next to index.html. The loudness ladder is baked into the files:
// ui_tap quietest at -24 dB RMS, deliver loudest at -16. Gains here only trim the mix: the run loops (roll,
// fan) sit under the water sounds, and the music under everything.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.8 },
  part_snap: { url: u('part_snap'), gain: 1.0 },
  part_pop: { url: u('part_pop'), gain: 0.85 },
  invalid: { url: u('invalid'), gain: 0.85 },
  go_launch: { url: u('go_launch'), gain: 1.0 },
  roll: { url: u('roll'), gain: 0.6 },
  slosh: { url: u('slosh'), gain: 0.9 },
  splash: { url: u('splash'), gain: 1.0 },
  land: { url: u('land'), gain: 0.9 },
  deliver: { url: u('deliver'), gain: 1.0 },
  star: { url: u('star'), gain: 0.9 },
  fish_blub: { url: u('fish_blub'), gain: 0.9 },
  hint: { url: u('hint'), gain: 0.9 },
  fan: { url: u('fan'), gain: 0.55 },
  balloon: { url: u('balloon'), gain: 0.9 },
  bonk: { url: u('bonk'), gain: 1.0 },
  // A spring boing on landings, a comic sting on every failed run (the splash
  // stays for the fish), and an ambience bed for the two outdoor worlds.
  spring: { url: u('spring'), gain: 0.9 },
  fail_sting: { url: u('fail_sting'), gain: 0.8 },
  amb_backyard: { url: u('amb_backyard'), gain: 0.55, loop: { samples: 217325, priming: 1105, rate: 44100 } },
  amb_boardwalk: { url: u('amb_boardwalk'), gain: 0.5, loop: { samples: 217325, priming: 1105, rate: 44100 } },
  // Stereo loops, 28 bars each, cut to whole bars with an 80 ms equal-power
  // seam; quieter bars lifted up to 4 dB so the loop has no energy dip. Priming
  // is 576 encoder + 529 decoder delay. Lows cut and presence added so they
  // carry on phone speakers. Backyard and the menus use
  // the first; Playroom and Boardwalk the second.
  music_loop: { url: u('music_loop'), gain: 0.4, loop: { samples: 2695902, priming: 1105, rate: 44100 } },
  music_loop2: { url: u('music_loop2'), gain: 0.38, loop: { samples: 2654151, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'part_snap', 'part_pop', 'invalid', 'go_launch'];
export const SFX_LATER = Object.keys(SOUNDS).filter((n) => !SFX_FIRST.includes(n));
