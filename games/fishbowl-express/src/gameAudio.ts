import { AudioEngine } from '@core/audio';
import type { SoundDef } from '@core/audio';

// The shared engine plays one music loop and never switches it. This game has
// a loop per world group and ambience beds per world, so it crossfades between
// loops and runs one looping bed on the SFX bus. A hidden tab and the toggles
// still go through the engine's own buses.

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
}
