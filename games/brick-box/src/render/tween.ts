export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t: number) => {
    const c = 1.9;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  },
  /** Settles with a small bounce. */
  bounce: (t: number) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};

interface Job {
  t: number;
  dur: number;
  fn: (k: number) => void;
  ease: Ease;
  done: () => void;
}

/** Frame-driven tweens. `run` resolves when the tween ends. */
export class Tweens {
  private jobs: Job[] = [];
  /** Multiplier for every tween (the checker runs them fast). */
  speed = 1;

  run(dur: number, fn: (k: number) => void, e: Ease = ease.inOut): Promise<void> {
    return new Promise((done) => {
      if (dur <= 0 || this.speed > 50) {
        fn(1);
        done();
        return;
      }
      fn(0);
      this.jobs.push({ t: 0, dur, fn, ease: e, done });
    });
  }

  wait(dur: number): Promise<void> {
    return this.run(dur, () => {});
  }

  get busy() {
    return this.jobs.length > 0;
  }

  update(dt: number) {
    if (!this.jobs.length) return;
    const list = this.jobs;
    this.jobs = [];
    const keep: Job[] = [];
    for (const j of list) {
      j.t += dt * this.speed;
      const k = Math.min(1, j.t / j.dur);
      j.fn(j.ease(k));
      if (k >= 1) j.done();
      else keep.push(j);
    }
    this.jobs = keep.concat(this.jobs);
  }

  finishAll() {
    const list = this.jobs;
    this.jobs = [];
    for (const j of list) {
      j.fn(1);
      j.done();
    }
  }
}

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
