// Web Audio mixer, copied from core/audio.ts with one addition: clips
// synthesized in code (addBuffer).
// One master gain, separate sfx and music buses.
// Silent when the player turned a bus off or the tab is hidden.
// iOS: resume the context inside a user gesture.

export interface SoundDef {
  url: string;
  gain?: number;
  /**
   * Music loops: the clip's true length in samples at `loopRate`, and the
   * encoder + decoder priming at its start. A browser that ignores the MP3's
   * gapless tag (Safari) decodes the priming and padding too; without explicit
   * loop points that adds a gap at every loop.
   */
  loop?: { samples: number; priming: number; rate: number };
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private defs: Record<string, SoundDef> = {};
  private musicSrc: AudioBufferSourceNode | null = null;
  private musicName: string | null = null;
  private lastPlay = new Map<string, number>();

  sfxOn = true;
  musicOn = true;
  private hidden = false;

  constructor() {
    // The context is created inside the first user gesture (no autoplay
    // warning), and resumed on every gesture after that. A visibilitychange
    // handler alone isn't enough on iOS.
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) {
      window.addEventListener(ev, unlock, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      this.apply();
    });
  }

  /** Called from gesture handlers: create/resume the context, decode fetched clips. */
  unlock() {
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    this.decodePending();
  }

  /** Create the context lazily on first gesture-time use. */
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.sfxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    // Safety limiter: idle at normal levels, catches stacked peaks (judge note).
    const lim = this.ctx.createDynamicsCompressor();
    lim.threshold.value = -6;
    lim.knee.value = 4;
    lim.ratio.value = 12;
    lim.attack.value = 0.003;
    lim.release.value = 0.15;
    this.master.connect(lim).connect(this.ctx.destination);
    this.apply();
    return this.ctx;
  }

  register(defs: Record<string, SoundDef>) {
    Object.assign(this.defs, defs);
  }

  /** Fetch now; decode once the context exists. Failures are logged, never thrown. */
  async load(names: string[]) {
    await Promise.all(
      names.map(async (n) => {
        if (this.buffers.has(n) || this.raw.has(n) || !this.defs[n]) return;
        try {
          const res = await fetch(this.defs[n].url);
          if (!res.ok) throw new Error(String(res.status));
          this.raw.set(n, await res.arrayBuffer());
        } catch {
          console.warn('[audio] failed to load', n);
        }
      }),
    );
    if (this.ctx) await this.decodePending();
  }

  private decoding = new Set<string>();
  private raw = new Map<string, ArrayBuffer>();

  private async decodePending() {
    const ctx = this.ctx;
    if (!ctx) return;
    await Promise.all(
      [...this.raw.entries()].map(async ([n, data]) => {
        if (this.decoding.has(n)) return;
        this.decoding.add(n);
        try {
          this.buffers.set(n, await ctx.decodeAudioData(data));
          this.raw.delete(n);
          if (n === this.musicName && this.musicOn) this.startMusic(n);
        } catch {
          console.warn('[audio] failed to decode', n);
        } finally {
          this.decoding.delete(n);
        }
      }),
    );
  }

  /** A clip rendered in code (see synth.ts); no fetch needed. */
  addBuffer(name: string, buf: AudioBuffer, gain = 1) {
    this.buffers.set(name, buf);
    this.defs[name] = { url: '', gain };
  }

  has(name: string) {
    return this.buffers.has(name);
  }

  get silent(): boolean {
    return this.hidden;
  }

  play(name: string, opts: { rate?: number; gain?: number; minGapMs?: number } = {}) {
    const audible = this.sfxOn && !this.silent;
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf || !audible || ctx.state !== 'running') return;
    const now = performance.now();
    const gap = opts.minGapMs ?? 25;
    if (now - (this.lastPlay.get(name) ?? 0) < gap) return;
    this.lastPlay.set(name, now);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = (this.defs[name]?.gain ?? 1) * (opts.gain ?? 1);
    src.connect(g).connect(this.sfxBus);
    src.start();
  }

  startMusic(name: string) {
    const ctx = this.ctx;
    this.musicName = name;
    if (!ctx || this.musicSrc || !this.musicOn) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    let offset = 0;
    const lp = this.defs[name]?.loop;
    if (lp) {
      const len = lp.samples / lp.rate;
      // Decoded with its priming and padding: loop the true content only.
      if (buf.duration - len > 0.005) {
        offset = lp.priming / lp.rate;
        src.loopStart = offset;
        src.loopEnd = offset + len;
      }
    }
    const g = ctx.createGain();
    g.gain.value = this.defs[name]?.gain ?? 0.4;
    src.connect(g).connect(this.musicBus);
    src.start(0, offset);
    this.musicSrc = src;
  }

  setSfx(on: boolean) {
    this.sfxOn = on;
    this.apply();
  }
  setMusic(on: boolean) {
    this.musicOn = on;
    this.apply();
    if (on && this.musicName && !this.musicSrc) this.startMusic(this.musicName);
  }

  private apply() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const masterOn = this.silent ? 0 : 1;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(masterOn, t);
    this.sfxBus.gain.setValueAtTime(this.sfxOn ? 1 : 0, t);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? 1 : 0, t, 0.08);
  }
}
