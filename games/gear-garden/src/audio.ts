// Gear Garden's additions to the shared Web Audio engine (core/ stays as is):
// a crossfade between music tracks per garden, and sample-accurate loops that
// play while the machine runs. Both ride the engine's own buses, so the player's
// toggles and hidden tabs silence them like everything else.
import { AudioEngine, type SoundDef } from '@core/audio';

/** The base class's private state, which TypeScript hides but the subclass shares. */
type Inner = {
  ctx: AudioContext | null;
  sfxBus: GainNode;
  musicBus: GainNode;
  buffers: Map<string, AudioBuffer>;
  defs: Record<string, SoundDef>;
  musicSrc: AudioBufferSourceNode | null;
  musicName: string | null;
};

export class GardenAudio extends AudioEngine {
  private musicGain: GainNode | null = null;
  private fadeInNext = false;
  private loops = new Map<string, { src: AudioBufferSourceNode; g: GainNode }>();

  private get s() {
    return this as unknown as Inner;
  }

  private source(name: string, buf: AudioBuffer) {
    const ctx = this.s.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    let offset = 0;
    const lp = this.s.defs[name]?.loop;
    if (lp) {
      const len = lp.samples / lp.rate;
      // Decoded with its priming and padding: loop the true content only.
      if (buf.duration - len > 0.005) {
        offset = lp.priming / lp.rate;
        src.loopStart = offset;
        src.loopEnd = offset + len;
      }
    }
    return { src, offset };
  }

  /** Same as the engine's, but keeps the track's gain so switchMusic can fade it out. */
  override startMusic(name: string) {
    const s = this.s;
    s.musicName = name;
    const ctx = s.ctx;
    if (!ctx || s.musicSrc || !this.musicOn) return;
    const buf = s.buffers.get(name);
    if (!buf) return;
    const { src, offset } = this.source(name, buf);
    const g = ctx.createGain();
    const target = s.defs[name]?.gain ?? 0.4;
    const t = ctx.currentTime;
    if (this.fadeInNext) {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(target, t + 1.2);
    } else g.gain.value = target;
    this.fadeInNext = false;
    src.connect(g).connect(s.musicBus);
    src.start(0, offset);
    s.musicSrc = src;
    this.musicGain = g;
  }

  /** Crossfade to another track; it starts as soon as it has loaded. */
  switchMusic(name: string) {
    const s = this.s;
    if (!s.buffers.has(name)) void this.load([name]);
    if (s.musicName === name) return;
    const old = s.musicSrc;
    const og = this.musicGain;
    s.musicSrc = null;
    this.musicGain = null;
    if (old && og && s.ctx) {
      const t = s.ctx.currentTime;
      og.gain.cancelScheduledValues(t);
      og.gain.setValueAtTime(og.gain.value, t);
      og.gain.linearRampToValueAtTime(0, t + 0.9);
      old.stop(t + 1);
    }
    this.fadeInNext = !!old;
    this.startMusic(name);
  }

  /** Start a looping sound on the sfx bus (no-op if it's already playing). */
  startLoop(name: string) {
    const s = this.s;
    const ctx = s.ctx;
    const buf = s.buffers.get(name);
    if (!ctx || !buf || this.loops.has(name)) return;
    const { src, offset } = this.source(name, buf);
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(s.defs[name]?.gain ?? 0.5, t + 0.25);
    src.connect(g).connect(s.sfxBus);
    src.start(0, offset);
    this.loops.set(name, { src, g });
  }

  stopLoop(name: string) {
    const l = this.loops.get(name);
    const ctx = this.s.ctx;
    if (!l || !ctx) return;
    this.loops.delete(name);
    const t = ctx.currentTime;
    l.g.gain.cancelScheduledValues(t);
    l.g.gain.setValueAtTime(l.g.gain.value, t);
    l.g.gain.linearRampToValueAtTime(0, t + 0.3);
    l.src.stop(t + 0.35);
  }
}
