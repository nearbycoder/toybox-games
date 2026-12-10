// Small mechanical sounds made in code: clicks, scrapes, springs and ticks.
// Each is rendered once at load into an AudioBuffer with an OfflineAudioContext.

type Build = (ctx: OfflineAudioContext, out: AudioNode) => void;

const RATE = 44100;

function noise(ctx: BaseAudioContext, dur: number, seed = 1): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(dur * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  let x = seed * 9301 + 49297;
  for (let i = 0; i < d.length; i++) {
    x = (x * 9301 + 49297) % 233280;
    d[i] = (x / 233280) * 2 - 1;
  }
  return b;
}

/** Filtered noise burst with a fast attack and exponential decay. */
function burst(ctx: OfflineAudioContext, out: AudioNode, t: number, o: { f: number; q?: number; dur: number; gain: number; type?: BiquadFilterType; f2?: number; seed?: number }) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx, o.dur + 0.02, o.seed ?? 3);
  const bp = ctx.createBiquadFilter();
  bp.type = o.type ?? 'bandpass';
  bp.frequency.setValueAtTime(o.f, t);
  if (o.f2) bp.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
  bp.Q.value = o.q ?? 4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t);
  src.stop(t + o.dur + 0.02);
}

/** Oscillator note with an exponential decay, optional glide. */
function tone(ctx: OfflineAudioContext, out: AudioNode, t: number, o: { f: number; f2?: number; dur: number; gain: number; type?: OscillatorType; attack?: number }) {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.003));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

const SOUNDS: Record<string, [number, number, Build]> = {
  // Pick lifts a binding pin: a short gritty scrape with a tiny tick on top.
  lift: [0.12, 0.9, (c, o) => {
    burst(c, o, 0, { f: 2600, q: 2, dur: 0.07, gain: 0.35, f2: 1800 });
    tone(c, o, 0.004, { f: 1900, dur: 0.035, gain: 0.25, type: 'triangle' });
  }],
  // A loose pin springs up and back: a coil "boing".
  spring: [0.42, 0.8, (c, o) => {
    tone(c, o, 0, { f: 260, f2: 420, dur: 0.09, gain: 0.25, type: 'triangle' });
    tone(c, o, 0.08, { f: 420, f2: 210, dur: 0.32, gain: 0.22, type: 'sine' });
    burst(c, o, 0.0, { f: 4200, q: 6, dur: 0.18, gain: 0.08 });
  }],
  // A pin sets at the shear line: sharp double click and a bright ping.
  set: [0.3, 1.0, (c, o) => {
    burst(c, o, 0, { f: 3800, q: 1.5, dur: 0.012, gain: 0.9, type: 'highpass' });
    burst(c, o, 0.024, { f: 3000, q: 1.5, dur: 0.016, gain: 0.7, type: 'highpass' });
    tone(c, o, 0.024, { f: 3150, dur: 0.16, gain: 0.18 });
    tone(c, o, 0.024, { f: 4725, dur: 0.09, gain: 0.08 });
    tone(c, o, 0.0, { f: 190, f2: 120, dur: 0.07, gain: 0.45 });
  }],
  // Spool false set: the plug kicks back with a dull clunk.
  falseset: [0.35, 0.9, (c, o) => {
    tone(c, o, 0, { f: 150, f2: 90, dur: 0.16, gain: 0.6 });
    burst(c, o, 0, { f: 900, q: 3, dur: 0.08, gain: 0.4 });
    burst(c, o, 0.11, { f: 1400, q: 4, dur: 0.05, gain: 0.25 });
  }],
  // Overset: grinding jam.
  overset: [0.4, 0.7, (c, o) => {
    tone(c, o, 0, { f: 92, f2: 70, dur: 0.32, gain: 0.35, type: 'sawtooth' });
    burst(c, o, 0, { f: 600, q: 1, dur: 0.3, gain: 0.35, f2: 300 });
  }],
  // Releasing tension: every pin drops in a little cascade.
  reset: [0.5, 0.8, (c, o) => {
    for (let i = 0; i < 6; i++) burst(c, o, i * 0.055 + (i % 2) * 0.012, { f: 2400 - i * 180, q: 5, dur: 0.04, gain: 0.35, seed: i + 2 });
    tone(c, o, 0.02, { f: 160, f2: 110, dur: 0.12, gain: 0.3 });
  }],
  // A rake drawn through the wafers.
  rake: [0.4, 0.75, (c, o) => {
    burst(c, o, 0, { f: 900, q: 1.6, dur: 0.34, gain: 0.3, f2: 3600 });
    for (let i = 0; i < 5; i++) burst(c, o, 0.04 + i * 0.06, { f: 2800, q: 6, dur: 0.02, gain: 0.25, seed: 7 + i });
  }],
  // A wafer is caught level.
  catch: [0.14, 0.9, (c, o) => {
    burst(c, o, 0, { f: 3400, q: 2, dur: 0.012, gain: 0.8, type: 'highpass' });
    tone(c, o, 0.002, { f: 2640, dur: 0.1, gain: 0.16 });
  }],
  // A set wafer is knocked out and drops.
  knock: [0.3, 0.8, (c, o) => {
    tone(c, o, 0, { f: 980, f2: 620, dur: 0.1, gain: 0.25, type: 'triangle' });
    burst(c, o, 0.08, { f: 1500, q: 3, dur: 0.12, gain: 0.3 });
  }],
  // A lever slides one notch.
  slide: [0.14, 0.8, (c, o) => {
    burst(c, o, 0, { f: 1500, q: 2.5, dur: 0.08, gain: 0.35, f2: 2300 });
    burst(c, o, 0.07, { f: 3000, q: 5, dur: 0.02, gain: 0.3 });
  }],
  // The bolt moves one step.
  bolt: [0.22, 0.9, (c, o) => {
    tone(c, o, 0, { f: 140, f2: 95, dur: 0.12, gain: 0.55 });
    burst(c, o, 0, { f: 1200, q: 2, dur: 0.06, gain: 0.35 });
    burst(c, o, 0.07, { f: 2600, q: 4, dur: 0.02, gain: 0.25 });
  }],
  // Something is blocked: a dull thud.
  blocked: [0.18, 0.8, (c, o) => {
    tone(c, o, 0, { f: 95, f2: 70, dur: 0.12, gain: 0.5 });
    burst(c, o, 0, { f: 500, q: 1.5, dur: 0.07, gain: 0.3 });
  }],
  // A disc turns one notch: a ratchet tick pair.
  disc: [0.12, 0.85, (c, o) => {
    burst(c, o, 0, { f: 1800, q: 5, dur: 0.02, gain: 0.5 });
    burst(c, o, 0.035, { f: 1500, q: 5, dur: 0.025, gain: 0.4 });
  }],
  // The dial passes a number.
  tick: [0.05, 0.7, (c, o) => {
    burst(c, o, 0, { f: 3200, q: 6, dur: 0.012, gain: 0.5 });
  }],
  // A wheel's drive pin catches the next wheel.
  pickup: [0.14, 0.9, (c, o) => {
    tone(c, o, 0, { f: 720, f2: 560, dur: 0.07, gain: 0.35, type: 'triangle' });
    burst(c, o, 0, { f: 1100, q: 3, dur: 0.04, gain: 0.4 });
  }],
  // A gate lines up under the fence or sidebar.
  gate: [0.5, 0.6, (c, o) => {
    tone(c, o, 0, { f: 1320, dur: 0.45, gain: 0.18 });
    tone(c, o, 0.0, { f: 1980, dur: 0.3, gain: 0.08 });
  }],
  // Selecting a part.
  select: [0.06, 0.5, (c, o) => {
    tone(c, o, 0, { f: 880, f2: 1100, dur: 0.05, gain: 0.2, type: 'triangle' });
  }],
  // A coin for the reward card.
  coin: [0.5, 0.6, (c, o) => {
    tone(c, o, 0, { f: 1568, dur: 0.12, gain: 0.25, type: 'square' });
    tone(c, o, 0.08, { f: 2093, dur: 0.4, gain: 0.22, type: 'square' });
  }],
};

export async function renderSynth(): Promise<Map<string, { buf: AudioBuffer; gain: number }>> {
  const out = new Map<string, { buf: AudioBuffer; gain: number }>();
  const OAC = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OAC) return out;
  await Promise.all(
    Object.entries(SOUNDS).map(async ([name, [dur, gain, build]]) => {
      try {
        const ctx = new OAC(1, Math.ceil(dur * RATE), RATE);
        const bus = ctx.createGain();
        bus.connect(ctx.destination);
        build(ctx, bus);
        out.set(name, { buf: await ctx.startRendering(), gain });
      } catch {
        console.warn('[synth] failed', name);
      }
    }),
  );
  return out;
}
