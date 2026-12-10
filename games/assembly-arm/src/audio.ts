// The shared Web Audio engine plus a few blips synthesized in code
// (run, halt, rewind), rendered once to buffers after the first gesture.
import { AudioEngine } from '@core/audio';

type Inner = { ctx: AudioContext | null; buffers: Map<string, AudioBuffer> };

type Build = (c: OfflineAudioContext, out: AudioNode) => void;

function blip(c: OfflineAudioContext, out: AudioNode, t: number, f0: number, f1: number, dur: number, type: OscillatorType, vol: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SYNTH: Record<string, [number, Build]> = {
  run: [
    0.3,
    (c, out) => {
      blip(c, out, 0, 520, 560, 0.09, 'triangle', 0.5);
      blip(c, out, 0.08, 780, 840, 0.09, 'triangle', 0.5);
      blip(c, out, 0.16, 1040, 1120, 0.12, 'triangle', 0.45);
    },
  ],
  halt: [
    0.26,
    (c, out) => {
      blip(c, out, 0, 760, 700, 0.09, 'triangle', 0.45);
      blip(c, out, 0.09, 520, 440, 0.14, 'triangle', 0.45);
    },
  ],
  rewind: [
    0.3,
    (c, out) => {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1800;
      f.connect(out);
      blip(c, f, 0, 900, 240, 0.26, 'sawtooth', 0.18);
    },
  ],
  nope: [
    0.25,
    (c, out) => {
      blip(c, out, 0, 300, 240, 0.1, 'square', 0.12);
      blip(c, out, 0.11, 260, 200, 0.12, 'square', 0.12);
    },
  ],
};

export class ArmAudio extends AudioEngine {
  private synthStarted = false;

  override unlock() {
    super.unlock();
    if (!this.synthStarted && this.ctx) {
      this.synthStarted = true;
      void this.renderSynth();
    }
  }

  private async renderSynth() {
    const inner = this as unknown as Inner;
    const ctx = inner.ctx;
    if (!ctx || typeof OfflineAudioContext === 'undefined') return;
    const rate = ctx.sampleRate;
    for (const [name, [dur, build]] of Object.entries(SYNTH)) {
      try {
        const c = new OfflineAudioContext(1, Math.ceil(dur * rate), rate);
        const g = c.createGain();
        g.gain.value = 0.8;
        g.connect(c.destination);
        build(c, g);
        inner.buffers.set(name, await c.startRendering());
      } catch {
        /* a missing blip is not worth an error */
      }
    }
  }
}
