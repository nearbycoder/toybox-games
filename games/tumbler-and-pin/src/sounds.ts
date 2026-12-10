import type { SoundDef } from './audio';

// Clips loaded from files. unlock, bell and music_loop are new (ElevenLabs,
// processed with ffmpeg: trimmed, faded, mono 96 kbps); the music loop's tail
// is crossfaded into its head so it loops without a seam. ui_tap, star, hint,
// invalid and solved are reused from the other games in this repo.
// Everything else (pin clicks, springs, scrapes, ticks) is synthesized in synth.ts.
const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.35 },
  star: { url: u('star'), gain: 0.7 },
  hint: { url: u('hint'), gain: 0.6 },
  invalid: { url: u('invalid'), gain: 0.45 },
  solved: { url: u('solved'), gain: 0.9 },
  unlock: { url: u('unlock'), gain: 0.95 },
  bell: { url: u('bell'), gain: 0.8 },
  // 1,257,908 samples once gapless-decoded; 576 encoder + 529 decoder delay.
  music_loop: { url: u('music_loop'), gain: 0.3, loop: { samples: 1257908, priming: 1105, rate: 44100 } },
};

export const SFX_FIRST = ['ui_tap', 'bell'];
export const SFX_LATER = ['star', 'hint', 'invalid', 'solved', 'unlock', 'music_loop'];
