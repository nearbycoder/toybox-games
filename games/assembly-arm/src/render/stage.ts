// The workbench canvas: blueprint mat, bricks, and the robot arm on its rail.
// It animates one traced command at a time; the play screen drives it.
import {
  type Level,
  type Brick,
  type Held,
  type TraceStep,
  type State,
  type Color,
  cellsOf,
  gridOf,
  colTop,
  benchKey,
  ERR_TEXT,
} from '../sim/sim';
import { HEX, drawBrick, drawGhost, roundRect, shade } from './bricks';

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;

interface Tween {
  t: number;
  dur: number;
  fn: (k: number) => void;
  res: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  kind: 'dust' | 'spark' | 'confetti';
  rot: number;
  vr: number;
}

export type SfxFn = (name: string, opts?: { rate?: number; gain?: number; minGapMs?: number }) => void;
export type BubbleFn = (text: string | null, x: number, y: number, tone: 'err' | 'info' | 'ok') => void;

const keyOf = (b: Brick) => benchKey([b]);

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cssW = 0;
  private cssH = 0;
  private dpr = 1;

  level: Level | null = null;
  bench: Brick[] = [];
  held: Held | null = null;
  /** Show the goal outlines. */
  blueprint = true;
  /** Goal bricks to pulse red after a run that ended without a match. */
  wrongCells: [number, number][] = [];

  // arm pose
  armX = 0;
  palm = 1; // cells above the floor, at the gripper's palm
  open = 0;
  rot = 0;
  private sway = 0;
  private swayV = 0;
  private prevCx = 0;
  private carriageV = 0;
  private shoulderY = 0;
  private bob = 0;
  private shake = 0;
  private flash = 0;
  private happy = 0;

  speed = 1;
  /** Where spare height goes: 0 puts the bench at the top, 1 at the bottom. */
  anchor = 0.75;

  // geometry (CSS px)
  u = 40;
  ox = 0;
  floorY = 0;
  railY = 0;
  railCells = 6;

  private tweens: Tween[] = [];
  private particles: Particle[] = [];
  private raf = 0;
  private last = 0;
  private matched = new Set<string>();
  private matchPulse = new Map<string, number>();

  sfx: SfxFn = () => {};
  bubble: BubbleFn = () => {};
  /** Space to keep clear at the top (for a tip card), in CSS px. */
  insetTop: () => number = () => 10;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'stage-canvas';
    parent.append(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(parent);
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.canvas.remove();
  }

  resize() {
    const p = this.canvas.parentElement;
    if (!p) return;
    const r = p.getBoundingClientRect();
    this.cssW = Math.max(10, r.width);
    this.cssH = Math.max(10, r.height);
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.layout();
  }

  private layout() {
    const lv = this.level;
    if (!lv) return;
    const maxLen = Math.max(1, ...lv.start.map((b) => b.len), ...lv.goal.map((b) => b.len));
    this.railCells = lv.h + maxLen + 1.25;
    const padX = Math.min(28, this.cssW * 0.04);
    const padTop = 10;
    const inset = Math.max(padTop, this.insetTop());
    const padBot = 8;
    const uw = (this.cssW - padX * 2) / (lv.w + 1.1);
    const uh = (this.cssH - inset - padBot) / (this.railCells + 1.0);
    this.u = Math.max(12, Math.min(uw, uh, 96));
    const u = this.u;
    const totalH = (this.railCells + 1.0) * u;
    const top = Math.max(inset, padTop + Math.max(0, (this.cssH - padTop - padBot - totalH) * this.anchor));
    this.railY = top + 0.25 * u;
    this.floorY = this.railY + this.railCells * u;
    this.ox = (this.cssW - lv.w * u) / 2;
  }

  /** Column centre and row bottom, in CSS px. */
  colX(x: number) {
    return this.ox + (x + 0.5) * this.u;
  }
  rowY(y: number) {
    return this.floorY - y * this.u;
  }

  setLevel(lv: Level) {
    this.level = lv;
    this.layout();
    this.resetTo({ w: lv.w, h: lv.h, x: lv.arm, held: null, bricks: lv.start.map((b) => ({ ...b })) }, false);
  }

  /** Jump (or slide, if animate) to a state, with the arm at rest. */
  resetTo(s: State, animate = true) {
    this.cancel();
    this.bench = s.bricks.map((b) => ({ ...b }));
    this.held = s.held;
    this.rot = 0;
    this.open = 0;
    this.wrongCells = [];
    this.refreshMatched(false);
    if (!animate) {
      this.armX = s.x;
      this.palm = this.restPalm();
      this.prevCx = this.colX(this.armX);
      this.shoulderY = 0;
      return;
    }
    const x0 = this.armX;
    const p0 = this.palm;
    const p1 = this.restPalm();
    void this.tween(0.35, (k) => {
      const e = ease(k);
      this.armX = x0 + (s.x - x0) * e;
      this.palm = p0 + (p1 - p0) * e;
    }, true);
  }

  restPalm(): number {
    const lv = this.level;
    if (!lv) return 1;
    const g = gridOf({ w: lv.w, h: lv.h, x: 0, held: null, bricks: this.bench });
    let top = 0;
    for (let x = 0; x < lv.w; x++) top = Math.max(top, colTop(g, x));
    const depth = this.held ? (this.held.stand ? this.held.b.len : 1) : 0;
    const p = top + depth + (this.held ? 0.3 : 0.55);
    return Math.min(p, this.railCells - 1.05);
  }

  // ---------- tweens ----------

  private tween(dur: number, fn: (k: number) => void, fixed = false): Promise<void> {
    return new Promise((res) => {
      this.tweens.push({ t: 0, dur: Math.max(0.001, fixed ? dur : dur / this.speed), fn, res });
    });
  }

  private wait(dur: number) {
    return this.tween(dur, () => {});
  }

  /**
   * Drop every running tween. Their promises never settle, so an animation
   * that was cut off simply stops; the caller sets the new state.
   */
  cancel() {
    this.tweens = [];
  }

  get busy() {
    return this.tweens.length > 0;
  }

  // ---------- playing commands ----------

  private refreshMatched(sparkle: boolean) {
    const lv = this.level;
    if (!lv) return;
    const have = new Set(this.bench.map(keyOf));
    const now = new Set<string>();
    for (const g of lv.goal) {
      const k = keyOf(g);
      if (have.has(k)) {
        now.add(k);
        if (sparkle && !this.matched.has(k)) {
          this.matchPulse.set(k, 1);
          this.sparkleAt(g);
          this.sfx('star', { rate: 1.35 + this.matched.size * 0.06, gain: 0.35, minGapMs: 60 });
        }
      }
    }
    this.matched = now;
  }

  private sparkleAt(b: Brick) {
    const u = this.u;
    for (const [cx, cy] of cellsOf(b)) {
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = u * (1.2 + Math.random() * 1.6);
        this.particles.push({
          x: this.colX(cx),
          y: this.rowY(cy) - u * 0.5,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - u,
          life: 0,
          max: 0.6 + Math.random() * 0.3,
          color: i % 2 ? '#fff6c2' : '#ffffff',
          size: u * (0.07 + Math.random() * 0.05),
          kind: 'spark',
          rot: 0,
          vr: 0,
        });
      }
    }
  }

  private dustAt(b: Brick) {
    const u = this.u;
    const cells = cellsOf(b);
    const minX = Math.min(...cells.map((c) => c[0]));
    const maxX = Math.max(...cells.map((c) => c[0]));
    const y = this.rowY(b.y);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = side < 0 ? this.ox + minX * u : this.ox + (maxX + 1) * u;
        this.particles.push({
          x,
          y: y - u * 0.05,
          vx: side * u * (0.6 + Math.random() * 1.2),
          vy: -u * (0.2 + Math.random() * 0.6),
          life: 0,
          max: 0.35 + Math.random() * 0.2,
          color: 'rgba(255,255,255,0.8)',
          size: u * (0.06 + Math.random() * 0.05),
          kind: 'dust',
          rot: 0,
          vr: 0,
        });
      }
    }
  }

  confetti() {
    const u = this.u;
    const cols = ['#e8473c', '#f6c324', '#2f80e0', '#3aa84b', '#f5801f', '#ffffff'];
    for (let i = 0; i < 70; i++) {
      const x = this.ox + Math.random() * (this.level?.w ?? 4) * u;
      this.particles.push({
        x,
        y: this.railY + u * 0.4,
        vx: (Math.random() - 0.5) * u * 3,
        vy: -u * (1 + Math.random() * 3),
        life: 0,
        max: 1.6 + Math.random() * 0.8,
        color: cols[i % cols.length],
        size: u * (0.1 + Math.random() * 0.08),
        kind: 'confetti',
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 12,
      });
    }
    this.happy = 1;
  }

  /** Animate one traced command. `before` is the state it started from. */
  async play(st: TraceStep, before: State) {
    const ev = st.ev;
    const u = this.u;
    switch (ev.k) {
      case 'move': {
        const d = Math.abs(ev.to - ev.from);
        const glide = st.op === 'H' || st.op === 'E' || st.op === 'S';
        if (d === 0) {
          this.sfx('servo', { rate: 1.3, gain: 0.4 });
          await this.tween(0.25, (k) => (this.bob = Math.sin(k * Math.PI) * 0.12));
          break;
        }
        const dur = glide ? 0.22 + 0.13 * d : 0.18 + 0.16 * d;
        this.sfx('servo', { rate: glide ? 1.18 : 0.95 + Math.random() * 0.1, gain: glide ? 0.75 : 0.6 });
        const x0 = ev.from;
        await this.tween(dur, (k) => (this.armX = x0 + (ev.to - x0) * ease(k)));
        break;
      }
      case 'grab': {
        const g = gridOf(before);
        const top = colTop(g, ev.x);
        await this.tween(0.1, (k) => (this.open = k));
        const p0 = this.palm;
        this.sfx('servo', { rate: 0.8, gain: 0.35 });
        await this.tween(0.24, (k) => (this.palm = p0 + (top - p0) * ease(k)));
        this.sfx('grip', { gain: 0.9 });
        this.bench = st.after.bricks.map((b) => ({ ...b }));
        this.held = ev.held;
        this.refreshMatched(false);
        await this.tween(0.1, (k) => (this.open = 1 - k));
        const p1 = this.restPalm();
        await this.tween(0.24, (k) => (this.palm = top + (p1 - top) * ease(k)));
        break;
      }
      case 'drop': {
        const b = ev.brick;
        const target = b.len > 1 && b.stand ? b.y + b.len : b.y + 1;
        const p0 = this.palm;
        this.sfx('servo', { rate: 0.8, gain: 0.35 });
        await this.tween(0.24, (k) => (this.palm = p0 + (target - p0) * ease(k)));
        this.bench = st.after.bricks.map((bb) => ({ ...bb }));
        this.held = null;
        this.sfx('place', { rate: 0.9 + Math.random() * 0.15 });
        this.dustAt(b);
        this.refreshMatched(true);
        await this.tween(0.1, (k) => (this.open = k));
        const p1 = this.restPalm();
        await this.tween(0.22, (k) => {
          this.palm = target + (p1 - target) * ease(k);
          this.open = 1 - k;
        });
        break;
      }
      case 'turn': {
        const hb = ev.before;
        const len = hb.b.len;
        let ang = Math.PI / 2;
        if (len > 1) ang = hb.stand ? -Math.PI / 2 : hb.off === 0 ? Math.PI / 2 : -Math.PI / 2;
        // lift first if the turned brick would hang lower
        const depthAfter = ev.after.stand ? ev.after.b.len : 1;
        const need = this.restPalmWith(depthAfter);
        if (need > this.palm + 0.01) {
          const p0 = this.palm;
          await this.tween(0.14, (k) => (this.palm = p0 + (need - p0) * ease(k)));
        }
        this.sfx('servo', { rate: 1.45, gain: 0.55 });
        await this.tween(0.34, (k) => {
          this.rot = ang * ease(k);
          this.open = 0.3 * Math.sin(k * Math.PI);
        });
        this.rot = 0;
        this.held = ev.after;
        const p1 = this.restPalm();
        if (Math.abs(p1 - this.palm) > 0.01) {
          const p0 = this.palm;
          await this.tween(0.14, (k) => (this.palm = p0 + (p1 - p0) * ease(k)));
        }
        break;
      }
      case 'err': {
        this.bubble(ERR_TEXT[ev.code], this.colX(this.armX), this.rowY(this.palm) - u * 0.2, 'err');
        if (ev.code === 'wall') {
          const x0 = this.armX;
          const dir = (ev.tryTo ?? x0) > x0 ? 1 : -1;
          await this.tween(0.12, (k) => (this.armX = x0 + dir * 0.28 * easeOut(k)));
          this.sfx('bonk');
          this.shake = 1;
          this.flash = 1;
          await this.tween(0.22, (k) => (this.armX = x0 + dir * 0.28 * (1 - ease(k))));
        } else if (ev.code === 'nothing' || ev.code === 'blocked' || ev.code === 'tall') {
          const g = gridOf(before);
          const top = colTop(g, ev.x);
          const p0 = this.palm;
          const target = ev.code === 'tall' ? Math.max(top, p0 - 0.6) : top + (ev.code === 'blocked' ? 0.15 : 0);
          await this.tween(0.1, (k) => (this.open = ev.code === 'tall' ? 0 : k));
          await this.tween(0.22, (k) => (this.palm = p0 + (target - p0) * ease(k)));
          this.sfx(ev.code === 'nothing' ? 'grip' : 'bonk', { rate: 1.2 });
          this.shake = 1;
          this.flash = 1;
          await this.tween(0.1, (k) => (this.open = ev.code === 'tall' ? 0 : 1 - k));
          await this.tween(0.24, (k) => (this.palm = target + (p0 - target) * ease(k)));
        } else if (ev.code === 'turnwall') {
          this.sfx('servo', { rate: 1.45, gain: 0.5 });
          await this.tween(0.16, (k) => (this.rot = -0.35 * easeOut(k)));
          this.sfx('bonk');
          this.shake = 1;
          this.flash = 1;
          await this.tween(0.2, (k) => (this.rot = -0.35 * (1 - ease(k))));
          this.rot = 0;
        } else {
          this.sfx('invalid');
          this.shake = 1;
          this.flash = 1;
          await this.tween(0.36, (k) => (this.open = 0.5 * Math.sin(k * Math.PI * 3) ** 2));
        }
        await this.wait(0.15);
        break;
      }
    }
    this.armX = st.after.x;
  }

  private restPalmWith(depth: number) {
    const lv = this.level!;
    const g = gridOf({ w: lv.w, h: lv.h, x: 0, held: null, bricks: this.bench });
    let top = 0;
    for (let x = 0; x < lv.w; x++) top = Math.max(top, colTop(g, x));
    return Math.min(top + depth + 0.3, this.railCells - 1.05);
  }

  /** Point out goal cells the run got wrong. */
  showWrong() {
    const lv = this.level;
    if (!lv) return;
    const have = new Map<string, Color>();
    for (const b of this.bench) for (const [x, y] of cellsOf(b)) have.set(`${x},${y}`, b.c);
    const want = new Map<string, Color>();
    for (const b of lv.goal) for (const [x, y] of cellsOf(b)) want.set(`${x},${y}`, b.c);
    const wrong: [number, number][] = [];
    for (const [k, c] of want) if (have.get(k) !== c) wrong.push(k.split(',').map(Number) as [number, number]);
    for (const [k] of have) if (!want.has(k)) wrong.push(k.split(',').map(Number) as [number, number]);
    // bricks that match cell by cell but are a different piece still count
    if (!wrong.length) {
      const goalKeys = new Set(lv.goal.map(keyOf));
      for (const b of this.bench) if (!goalKeys.has(keyOf(b))) wrong.push(...cellsOf(b));
    }
    this.wrongCells = wrong;
    // lift the claw out of the way so the outlines can be seen
    if (wrong.length) {
      const p0 = this.palm;
      const p1 = Math.max(p0, Math.min(this.railCells - 1.05, lv.h + 0.45));
      void this.tween(0.4, (k) => (this.palm = p0 + (p1 - p0) * ease(k)), true);
    }
  }

  // ---------- frame ----------

  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    // tweens
    if (this.tweens.length) {
      const t = this.tweens[0];
      t.t += dt;
      const k = Math.min(1, t.t / t.dur);
      t.fn(k);
      if (k >= 1) {
        this.tweens.shift();
        t.res();
      }
    }
    this.physics(dt);
    this.draw(now / 1000);
  }

  private physics(dt: number) {
    const u = this.u;
    const cx = this.colX(this.armX);
    const v = dt > 0 ? (cx - this.prevCx) / dt : 0;
    this.prevCx = cx;
    this.carriageV += (v - this.carriageV) * Math.min(1, dt * 20);
    // the hanging arm trails the carriage, then swings back
    const target = Math.max(-0.45, Math.min(0.45, -this.carriageV / (u * 14))) * u;
    const k = 90;
    const c = 7;
    this.swayV += ((target - this.sway) * k - this.swayV * c) * dt;
    this.sway += this.swayV * dt;
    this.shake = Math.max(0, this.shake - dt * 3);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    this.happy = Math.max(0, this.happy - dt * 0.7);
    for (const [k2, p] of this.matchPulse) {
      const n = p - dt * 1.6;
      if (n <= 0) this.matchPulse.delete(k2);
      else this.matchPulse.set(k2, n);
    }
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const grav = p.kind === 'confetti' ? u * 2.2 : p.kind === 'spark' ? u * 3 : u * 0.6;
      p.vy += grav * dt;
      if (p.kind === 'confetti') {
        p.vx *= 1 - dt * 1.2;
        p.vy = Math.min(p.vy, u * 2.2);
      } else p.vx *= 1 - dt * 3;
      p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
  }

  private draw(time: number) {
    const ctx = this.ctx;
    const lv = this.level;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    if (!lv) return;
    const u = this.u;
    const sx = this.shake > 0 ? Math.sin(time * 70) * this.shake * u * 0.05 : 0;
    ctx.save();
    ctx.translate(sx, 0);
    this.drawFrame(lv);
    this.drawMat(lv);
    // ghosts under the bricks
    if (this.blueprint) {
      for (const g of lv.goal) {
        const k = keyOf(g);
        if (this.matched.has(k)) continue;
        const r = this.brickRect(g);
        drawGhost(ctx, r.x, r.y, r.w, r.h, u, g.c, r.studs, 'fill');
      }
    }
    const sorted = [...this.bench].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const b of sorted) {
      const r = this.brickRect(b);
      drawBrick(ctx, r.x, r.y, r.w, r.h, u, b.c, r.studs);
    }
    if (this.blueprint) {
      for (const g of lv.goal) {
        const k = keyOf(g);
        if (this.matched.has(k)) {
          const p = this.matchPulse.get(k);
          if (p) {
            const r = this.brickRect(g);
            ctx.save();
            ctx.globalAlpha = p;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = u * 0.08;
            roundRect(ctx, r.x - u * 0.04 * (1 - p), r.y - u * 0.04 * (1 - p), r.w + u * 0.08 * (1 - p), r.h + u * 0.08 * (1 - p), u * 0.1);
            ctx.stroke();
            ctx.restore();
          }
          continue;
        }
        const r = this.brickRect(g);
        drawGhost(ctx, r.x, r.y, r.w, r.h, u, g.c, r.studs, 'line', 0.5 + 0.5 * Math.sin(time * 3));
      }
    }
    if (this.wrongCells.length) {
      const a = 0.55 + 0.35 * Math.sin(time * 6);
      for (const [x, y] of this.wrongCells) {
        const px = this.ox + x * u;
        const py = this.rowY(y + 1);
        ctx.save();
        ctx.strokeStyle = `rgba(235,40,30,${a})`;
        ctx.lineWidth = u * 0.11;
        roundRect(ctx, px + u * 0.06, py + u * 0.06, u * 0.88, u * 0.88, u * 0.1);
        ctx.stroke();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = u * 0.035;
        ctx.setLineDash([u * 0.09, u * 0.07]);
        ctx.stroke();
        ctx.setLineDash([]);
        // a little cross badge, so it doesn't rely on colour alone
        const r = u * 0.15;
        const bx = px + u * 0.86;
        const by = py + u * 0.14;
        ctx.fillStyle = '#e8281e';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = u * 0.04;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = u * 0.045;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx - r * 0.45, by - r * 0.45);
        ctx.lineTo(bx + r * 0.45, by + r * 0.45);
        ctx.moveTo(bx + r * 0.45, by - r * 0.45);
        ctx.lineTo(bx - r * 0.45, by + r * 0.45);
        ctx.stroke();
        ctx.restore();
      }
    }
    this.drawArm(lv, time);
    this.drawParticles();
    ctx.restore();
  }

  private brickRect(b: { len: number; stand: boolean; x: number; y: number }) {
    const u = this.u;
    const wC = b.len > 1 && !b.stand ? b.len : 1;
    const hC = b.len > 1 && b.stand ? b.len : 1;
    return { x: this.ox + b.x * u, y: this.rowY(b.y + hC), w: wC * u, h: hC * u, studs: wC };
  }

  private drawFrame(lv: Level) {
    const ctx = this.ctx;
    const u = this.u;
    const x0 = this.ox - 0.55 * u;
    const x1 = this.ox + lv.w * u + 0.55 * u;
    // posts
    for (const x of [x0, x1]) {
      const g = ctx.createLinearGradient(x - u * 0.12, 0, x + u * 0.12, 0);
      g.addColorStop(0, '#9aa6b5');
      g.addColorStop(0.5, '#dfe6ee');
      g.addColorStop(1, '#8794a5');
      ctx.fillStyle = g;
      roundRect(ctx, x - u * 0.12, this.railY, u * 0.24, this.floorY - this.railY + u * 0.2, u * 0.06);
      ctx.fill();
    }
    // rail
    const ry = this.railY;
    const g = ctx.createLinearGradient(0, ry - u * 0.16, 0, ry + u * 0.16);
    g.addColorStop(0, '#f4f7fb');
    g.addColorStop(0.5, '#c9d3df');
    g.addColorStop(1, '#8e9bab');
    ctx.fillStyle = g;
    roundRect(ctx, x0 - u * 0.2, ry - u * 0.15, x1 - x0 + u * 0.4, u * 0.3, u * 0.12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,72,90,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // end stops
    const fl = this.flash;
    for (const x of [x0 + u * 0.12, x1 - u * 0.12]) {
      ctx.fillStyle = fl > 0 ? `rgb(${230},${Math.round(70 + 60 * (1 - fl))},${60})` : '#e8473c';
      roundRect(ctx, x - u * 0.13, ry - u * 0.22, u * 0.26, u * 0.44, u * 0.07);
      ctx.fill();
      ctx.fillStyle = '#f6c324';
      ctx.fillRect(x - u * 0.13, ry - u * 0.04, u * 0.26, u * 0.08);
    }
  }

  private drawMat(lv: Level) {
    const ctx = this.ctx;
    const u = this.u;
    const x0 = this.ox;
    const w = lv.w * u;
    const top = this.rowY(lv.h);
    // blueprint panel behind the bench
    ctx.save();
    roundRect(ctx, x0 - u * 0.12, top - u * 0.12, w + u * 0.24, this.floorY - top + u * 0.12, u * 0.14);
    const bg = ctx.createLinearGradient(0, top, 0, this.floorY);
    bg.addColorStop(0, 'rgba(47,111,196,0.78)');
    bg.addColorStop(1, 'rgba(36,92,170,0.88)');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= lv.w; x++) {
      ctx.moveTo(x0 + x * u + 0.5, top - u);
      ctx.lineTo(x0 + x * u + 0.5, this.floorY);
    }
    for (let y = 0; y <= lv.h; y++) {
      ctx.moveTo(x0 - u, this.rowY(y) + 0.5);
      ctx.lineTo(x0 + w + u, this.rowY(y) + 0.5);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    for (let x = 0; x < lv.w; x++) {
      ctx.moveTo(x0 + (x + 0.5) * u + 0.5, top - u);
      ctx.lineTo(x0 + (x + 0.5) * u + 0.5, this.floorY);
    }
    ctx.stroke();
    ctx.restore();
    // the baseplate
    const by = this.floorY;
    roundRect(ctx, x0 - u * 0.3, by, w + u * 0.6, u * 0.34, u * 0.1);
    const pg = ctx.createLinearGradient(0, by, 0, by + u * 0.34);
    pg.addColorStop(0, '#7f8c9c');
    pg.addColorStop(1, '#56616f');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x0 - u * 0.22, by + u * 0.03, w + u * 0.44, Math.max(1, u * 0.04));
    // column numbers under the plate help counting moves
    ctx.fillStyle = 'rgba(255,255,255,0.0)';
  }

  private drawArm(lv: Level, time: number) {
    const ctx = this.ctx;
    const u = this.u;
    const cx = this.colX(this.armX);
    const ry = this.railY;
    const palmY = this.rowY(this.palm) - this.bob * u;
    const wx = cx + this.sway + (this.happy > 0 ? Math.sin(time * 18) * this.happy * u * 0.08 : 0);
    // guide light from the claw down to the bench
    const g = gridOf({ w: lv.w, h: lv.h, x: 0, held: null, bricks: this.bench });
    const col = Math.round(this.armX);
    if (col >= 0 && col < lv.w) {
      const depth = this.held ? (this.held.stand ? this.held.b.len : 1) : 0;
      const yFrom = palmY + depth * u + (this.held ? 0 : u * 0.42);
      const yTo = this.rowY(colTop(g, col));
      if (yTo - yFrom > u * 0.2) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,240,170,0.55)';
        ctx.setLineDash([u * 0.08, u * 0.1]);
        ctx.lineWidth = Math.max(1.5, u * 0.04);
        ctx.beginPath();
        ctx.moveTo(cx, yFrom);
        ctx.lineTo(cx, yTo);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = 'rgba(255,240,170,0.35)';
        ctx.beginPath();
        ctx.ellipse(cx, yTo - u * 0.02, u * 0.32, u * 0.07, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // carriage
    const ORANGE = '#f5891f';
    ctx.fillStyle = '#5b6573';
    for (const dx of [-0.26, 0.26]) {
      ctx.beginPath();
      ctx.arc(cx + dx * u, ry - u * 0.2, u * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    roundRect(ctx, cx - u * 0.46, ry - u * 0.2, u * 0.92, u * 0.46, u * 0.1);
    const cg = ctx.createLinearGradient(0, ry - u * 0.2, 0, ry + u * 0.26);
    cg.addColorStop(0, shade(ORANGE, 0.25));
    cg.addColorStop(1, shade(ORANGE, -0.12));
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.strokeStyle = shade(ORANGE, -0.4);
    ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const dx of [-0.3, 0.3]) {
      ctx.beginPath();
      ctx.arc(cx + dx * u, ry + u * 0.03, u * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    // wrist, then IK for shoulder and elbow
    const wristY = palmY - u * 0.3;
    const reach = u * 1.25;
    const minShoulder = ry + u * 0.5;
    const want = Math.max(minShoulder, wristY - reach);
    if (!this.shoulderY) this.shoulderY = want;
    this.shoulderY += (want - this.shoulderY) * 0.25;
    const sy = Math.max(minShoulder, Math.min(this.shoulderY, wristY - u * 0.25));
    // telescopic mast
    ctx.fillStyle = '#c5ced9';
    roundRect(ctx, cx - u * 0.13, ry + u * 0.2, u * 0.26, Math.max(u * 0.1, sy - ry - u * 0.2), u * 0.05);
    ctx.fill();
    ctx.fillStyle = '#9ba7b6';
    roundRect(ctx, cx - u * 0.17, ry + u * 0.2, u * 0.34, u * 0.3, u * 0.05);
    ctx.fill();

    const a = u * 0.86;
    const b = u * 0.86;
    const dx = wx - cx;
    const dy = wristY - sy;
    let d = Math.hypot(dx, dy);
    d = Math.max(Math.abs(a - b) + 1, Math.min(a + b - 0.5, d));
    const base = Math.atan2(dy, dx);
    const cosA = (a * a + d * d - b * b) / (2 * a * d);
    const ang = base - Math.acos(Math.max(-1, Math.min(1, cosA)));
    const ex = cx + Math.cos(ang) * a;
    const ey = sy + Math.sin(ang) * a;
    const limb = (x1: number, y1: number, x2: number, y2: number, wdt: number) => {
      ctx.lineCap = 'round';
      ctx.strokeStyle = shade(ORANGE, -0.42);
      ctx.lineWidth = wdt + Math.max(2, u * 0.05);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = ORANGE;
      ctx.lineWidth = wdt;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = wdt * 0.25;
      ctx.beginPath();
      ctx.moveTo(x1 - wdt * 0.18, y1 - wdt * 0.18);
      ctx.lineTo(x2 - wdt * 0.18, y2 - wdt * 0.18);
      ctx.stroke();
    };
    const joint = (x: number, y: number, r: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#f3f5f8';
      ctx.fill();
      ctx.strokeStyle = '#7d8896';
      ctx.lineWidth = Math.max(1, u * 0.03);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#aab4c1';
      ctx.fill();
    };
    limb(cx, sy, ex, ey, u * 0.26);
    limb(ex, ey, wx, wristY, u * 0.22);
    joint(cx, sy, u * 0.16);
    joint(ex, ey, u * 0.14);

    // gripper block and fingers (behind the held brick)
    const gap = u * (0.52 + 0.02 + this.open * 0.16);
    ctx.fillStyle = '#4c5664';
    for (const s of [-1, 1]) {
      roundRect(ctx, wx + s * gap - u * 0.05 - (s < 0 ? u * 0.03 : 0), palmY - u * 0.06, u * 0.13, u * 0.5, u * 0.04);
      ctx.fill();
    }
    roundRect(ctx, wx - u * 0.62, palmY - u * 0.2, u * 1.24, u * 0.2, u * 0.07);
    ctx.fillStyle = '#e9edf2';
    ctx.fill();
    ctx.strokeStyle = '#7d8896';
    ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.stroke();
    joint(wx, wristY, u * 0.12);

    // held brick
    const hd = this.held;
    if (hd) {
      const len = hd.b.len;
      ctx.save();
      ctx.translate(wx, palmY + u * 0.5);
      ctx.rotate(this.rot);
      let x: number;
      let y: number;
      let w: number;
      let h: number;
      if (len > 1 && hd.stand) {
        x = -u / 2;
        y = -u / 2;
        w = u;
        h = len * u;
      } else {
        x = -u / 2 + hd.off * u;
        y = -u / 2;
        w = len * u;
        h = u;
      }
      drawBrick(ctx, x, y, w, h, u, hd.b.c, this.rot ? 0 : len > 1 && hd.stand ? 1 : len);
      ctx.restore();
      // fingers in front, clamped on the grip cell
      ctx.fillStyle = 'rgba(76,86,100,0.9)';
      for (const s of [-1, 1]) {
        roundRect(ctx, wx + s * gap - u * 0.05 - (s < 0 ? u * 0.03 : 0), palmY - u * 0.06, u * 0.13, u * 0.34, u * 0.04);
        ctx.fill();
      }
    }
  }

  private drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const a = 1 - p.life / p.max;
      ctx.save();
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.kind === 'spark') {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + p.life * 2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** CSS-px point just above the middle of the blueprint mat. */
  matTop() {
    const lv = this.level;
    const w = lv ? lv.w : 1;
    const h = lv ? lv.h : 1;
    return { x: this.ox + (w * this.u) / 2, y: this.rowY(h) - 6 };
  }

  /** CSS-px position of the claw, for speech bubbles. */
  clawPos() {
    return { x: this.colX(this.armX), y: this.rowY(this.palm) };
  }

  hex(c: Color) {
    return HEX[c];
  }
}
