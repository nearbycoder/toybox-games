import { AudioEngine, type SoundDef } from '@core/audio';

// Sounds: five made with ElevenLabs (coins, magnet, tumble, reveal, music),
// three reused from the other games (ui_tap, balloon, star), and the busy
// little ones (pops, clacks, zaps, chimes) synthesized here, so the most
// frequent sounds cost nothing to download.

const u = (n: string) => `./${n}.mp3`;

export const SOUNDS: Record<string, SoundDef> = {
  ui_tap: { url: u('ui_tap'), gain: 0.8 },
  coins: { url: u('coins'), gain: 0.9 },
  magnet: { url: u('magnet'), gain: 0.85 },
  tumble: { url: u('tumble'), gain: 0.75 },
  reveal: { url: u('reveal'), gain: 1.0 },
  balloon: { url: u('balloon'), gain: 0.8 },
  star: { url: u('star'), gain: 0.8 },
  // 8 bars at 96 BPM, cut with a 0.4 s crossfade seam; 576 + 529 samples of MP3 priming.
  music_loop: { url: u('music_loop'), gain: 0.32, loop: { samples: 882000, priming: 1105, rate: 44100 } },
};

export const FIRST = ['ui_tap', 'coins'];
export const LATER = Object.keys(SOUNDS).filter((n) => !FIRST.includes(n));

interface Inner {
  buffers: Map<string, AudioBuffer>;
  sfxBus: GainNode;
}

type Synth = (ctx: OfflineAudioContext) => void;

/** Shape helpers for the synth. */
function env(ctx: BaseAudioContext, at: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0008, at + attack + decay);
  return g;
}

function noise(ctx: BaseAudioContext, dur: number): AudioBufferSourceNode {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = b.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  const s = ctx.createBufferSource();
  s.buffer = b;
  return s;
}

const SYNTHS: Record<string, [number, Synth]> = {
  // A round plastic "plip": a fast pitch drop plus a tiny click.
  pop: [
    0.12,
    (ctx) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(1250, 0);
      o.frequency.exponentialRampToValueAtTime(420, 0.045);
      const g = env(ctx, 0, 0.55, 0.002, 0.08);
      o.connect(g).connect(ctx.destination);
      o.start(0);
      o.stop(0.12);
      const n = noise(ctx, 0.02);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200;
      bp.Q.value = 1.2;
      const ng = env(ctx, 0, 0.35, 0.001, 0.012);
      n.connect(bp).connect(ng).connect(ctx.destination);
      n.start(0);
    },
  ],
  // A brick dropping into a bin: short woody tick.
  clack: [
    0.08,
    (ctx) => {
      const n = noise(ctx, 0.05);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 6;
      const g = env(ctx, 0, 0.9, 0.001, 0.035);
      n.connect(bp).connect(g).connect(ctx.destination);
      n.start(0);
      const o = ctx.createOscillator();
      o.frequency.value = 820;
      const og = env(ctx, 0, 0.18, 0.001, 0.03);
      o.connect(og).connect(ctx.destination);
      o.start(0);
      o.stop(0.08);
    },
  ],
  // Helper robot zap: a tiny downward "pew".
  zap: [
    0.11,
    (ctx) => {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(2100, 0);
      o.frequency.exponentialRampToValueAtTime(520, 0.08);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const g = env(ctx, 0, 0.12, 0.002, 0.09);
      o.connect(lp).connect(g).connect(ctx.destination);
      o.start(0);
      o.stop(0.11);
    },
  ],
  // Buying an upgrade: a bright three-note arpeggio.
  chime: [
    0.7,
    (ctx) => {
      [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        const t = i * 0.06;
        const g = env(ctx, t, 0.22, 0.004, 0.45);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.5);
      });
    },
  ],
  // Tapping the treasure through a gap: a glassy tink.
  tink: [
    0.5,
    (ctx) => {
      [2350, 3520, 5100].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        const g = env(ctx, 0, [0.22, 0.12, 0.05][i], 0.002, 0.4);
        o.connect(g).connect(ctx.destination);
        o.start(0);
        o.stop(0.45);
      });
    },
  ],
  // The magnet is charged: a soft rising two-note.
  ready: [
    0.45,
    (ctx) => {
      [660, 990].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const t = i * 0.09;
        const g = env(ctx, t, 0.28, 0.01, 0.3);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.35);
      });
    },
  ],
  // An eggshell cracking (the ending).
  crack: [
    0.35,
    (ctx) => {
      for (let i = 0; i < 5; i++) {
        const n = noise(ctx, 0.04);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1500 + i * 400;
        const t = i * 0.05 + (i % 2) * 0.012;
        const g = env(ctx, t, 0.7 - i * 0.1, 0.001, 0.03);
        n.connect(hp).connect(g).connect(ctx.destination);
        n.start(t);
      }
    },
  ],
};

export class GameAudio extends AudioEngine {
  private synthDone = false;

  /** Render the synth sounds once (cheap; done after the first gesture). */
  async synth() {
    if (this.synthDone) return;
    this.synthDone = true;
    const OAC = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    if (!OAC) return;
    const inner = this as unknown as Inner;
    await Promise.all(
      Object.entries(SYNTHS).map(async ([name, [dur, fn]]) => {
        try {
          const ctx = new OAC(1, Math.ceil(44100 * dur), 44100);
          fn(ctx);
          const buf = await ctx.startRendering();
          inner.buffers.set(name, buf);
          this.register({ [name]: { url: '', gain: 1 } });
        } catch {
          console.warn('[audio] synth failed', name);
        }
      }),
    );
  }

  /** A pop, pitched by how deep in a chain it is and nudged at random. */
  pop(gen: number, gain = 1) {
    const rate = Math.min(2.2, 0.92 + gen * 0.11) * (0.94 + Math.random() * 0.12);
    this.play('pop', { rate, gain: 0.7 * gain, minGapMs: 18 });
  }
}
