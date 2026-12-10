import { AudioEngine } from '@core/audio';
import type { SoundDef } from '@core/audio';

// The shared engine plays one music loop. On top of it this game runs a looping
// harbor bed on the SFX bus, and synthesizes the storm's rain (filtered noise)
// and a few tiny clicks in Web Audio. A hidden tab and the toggles still go
// through the engine's own buses.

interface Inner {
  buffers: Map<string, AudioBuffer>;
  defs: Record<string, SoundDef>;
  musicSrc: AudioBufferSourceNode | null;
  musicName: string | null;
  sfxBus: GainNode;
  musicBus: GainNode;
}

export class GameAudio extends AudioEngine {
  private musGain: GainNode | null = null;
  private playingMusic: string | null = null;
  private amb: { name: string; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ambWant: string | null = null;
  private ambTimer = 0;

  private get inner(): Inner {
    return this as unknown as Inner;
  }

  /** A looping source with the def's loop points (MP3 priming and padding skipped). */
  private loopSource(name: string): { src: AudioBufferSourceNode; offset: number } | null {
    const ctx = this.ctx;
    const buf = this.inner.buffers.get(name);
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    let offset = 0;
    const lp = this.inner.defs[name]?.loop;
    if (lp) {
      const len = lp.samples / lp.rate;
      if (buf.duration - len > 0.005) {
        offset = lp.priming / lp.rate;
        src.loopStart = offset;
        src.loopEnd = offset + len;
      }
    }
    return { src, offset };
  }

  /** Start or crossfade to a music loop. Called again by the engine once its clip decodes. */
  override startMusic(name: string) {
    const inner = this.inner;
    inner.musicName = name;
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.musicOn) {
      // Stop whatever plays (silently, the bus is off); the toggle restarts `name`.
      this.stopMusicSrc(0);
      return;
    }
    if (this.playingMusic === name && inner.musicSrc) return;
    const made = this.loopSource(name);
    if (!made) return; // not decoded yet: the old loop keeps playing until it is
    const switching = !!inner.musicSrc;
    this.stopMusicSrc(switching ? 0.35 : 0);
    const g = ctx.createGain();
    const level = inner.defs[name]?.gain ?? 0.4;
    if (switching) {
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(level, ctx.currentTime + 1.2);
    } else g.gain.value = level;
    made.src.connect(g).connect(inner.musicBus);
    made.src.start(0, made.offset);
    inner.musicSrc = made.src;
    this.musGain = g;
    this.playingMusic = name;
  }

  private stopMusicSrc(fade: number) {
    const inner = this.inner;
    const ctx = this.ctx;
    const src = inner.musicSrc;
    if (!ctx || !src) return;
    const g = this.musGain;
    if (fade > 0 && g) {
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(0, ctx.currentTime, fade);
      src.stop(ctx.currentTime + fade * 6);
    } else src.stop();
    inner.musicSrc = null;
    this.musGain = null;
    this.playingMusic = null;
  }

  /** A looping ambience bed under the SFX (null stops it). Waits for its clip to decode. */
  setAmbience(name: string | null) {
    this.ambWant = name;
    if (this.amb?.name === name) return;
    this.stopAmbience();
    this.tryAmbience();
  }

  private tryAmbience() {
    window.clearTimeout(this.ambTimer);
    const name = this.ambWant;
    if (!name || this.amb) return;
    const ctx = this.ctx;
    const made = ctx ? this.loopSource(name) : null;
    if (!ctx || !made) {
      this.ambTimer = window.setTimeout(() => this.tryAmbience(), 500);
      return;
    }
    const g = ctx.createGain();
    const level = this.inner.defs[name]?.gain ?? 0.5;
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(level, ctx.currentTime + 1.5);
    made.src.connect(g).connect(this.inner.sfxBus);
    made.src.start(0, made.offset);
    this.amb = { name, src: made.src, gain: g };
  }

  private stopAmbience() {
    window.clearTimeout(this.ambTimer);
    const a = this.amb;
    const ctx = this.ctx;
    this.amb = null;
    if (!a || !ctx) return;
    a.gain.gain.cancelScheduledValues(ctx.currentTime);
    a.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    a.src.stop(ctx.currentTime + 1.8);
  }

  private rainSrc: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;

  /** Storm rain, 0..1 (filtered noise; nothing to download). */
  setRain(level: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.rainSrc && level > 0.01) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // Pinkish noise with a few louder droplets.
        last = last * 0.86 + (Math.random() * 2 - 1) * 0.14;
        d[i] = last * 2.2 + (Math.random() < 0.0009 ? (Math.random() - 0.5) * 0.6 : 0);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1600;
      bp.Q.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.inner.sfxBus);
      src.start();
      this.rainSrc = src;
      this.rainGain = g;
    }
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(level * 0.32, ctx.currentTime, 0.6);
    if (this.rainSrc && level <= 0.01 && this.rainGain && this.rainGain.gain.value < 0.005) {
      this.rainSrc.stop();
      this.rainSrc = null;
      this.rainGain = null;
    }
  }

  /** A soft pitched blip (helper chatter, crate bob, combo ticks). */
  blip(freq: number, dur = 0.08, gain = 0.12, type: OscillatorType = 'triangle') {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxOn || this.silent) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, ctx.currentTime + dur);
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(this.inner.sfxBus);
    o.start();
    o.stop(ctx.currentTime + dur + 0.02);
  }

  /** Firework: a rising whistle then a noisy crackle. */
  boom() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxOn || this.silent) return;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const k = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 3) * (Math.random() < 0.08 + 0.3 * (1 - k) ? 1 : 0.25);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    src.connect(lp).connect(g).connect(this.inner.sfxBus);
    src.start(t);
  }
}
