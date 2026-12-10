// Effects above the UI: bricks that can't stay (rock, then tumble away),
// bricks flying home to the tray, snap dust, confetti, and the brick in hand
// while it is dragged over the tray.
import type { PieceType } from '../logic/model';
import { drawPiece, WIDTH_COLOR } from './brick';
import type { Layer, Stage } from './stage';

interface Tumble {
  kind: 'tumble';
  type: PieceType;
  c: number;
  /** Bottom-centre of the brick, px. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  /** Rocking before it lets go. */
  rockMs: number;
  t0: number;
  last: number;
}

interface Fly {
  kind: 'fly';
  type: PieceType;
  c: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t0: number;
  ms: number;
  done?: () => void;
}

interface Puff {
  kind: 'puff';
  x: number;
  y: number;
  r: number;
  dir: number;
  t0: number;
}

interface Bit {
  kind: 'bit';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  col: string;
  t0: number;
  last: number;
}

type Fx = Tumble | Fly | Puff | Bit;

export class Effects implements Layer {
  private list: Fx[] = [];
  /** The brick in hand while dragged outside the board. */
  hand: { type: PieceType; c: number; px: number; py: number } | null = null;

  constructor(private stage: Stage) {}

  clear() {
    this.list = [];
    this.hand = null;
    this.stage.invalidate();
  }

  /** A brick that can't stay: rocks for a moment, then drops and spins away. */
  tumble(type: PieceType, c: number, bottomX: number, bottomY: number, opts: { rockMs?: number; slide?: number; delay?: number } = {}) {
    const now = performance.now() + (opts.delay ?? 0);
    this.list.push({
      kind: 'tumble',
      type,
      c,
      x: bottomX,
      y: bottomY,
      vx: (opts.slide ?? 0) * 260 + (Math.random() - 0.5) * 60,
      vy: -60,
      rot: 0,
      vr: (opts.slide ? Math.sign(opts.slide) : Math.random() < 0.5 ? -1 : 1) * (2.4 + Math.random() * 1.6),
      rockMs: opts.rockMs ?? 300,
      t0: now,
      last: now,
    });
    this.stage.invalidate();
  }

  /** A brick going home to the tray (or anywhere). */
  fly(type: PieceType, c: number, x0: number, y0: number, x1: number, y1: number, ms = 360, done?: () => void) {
    this.list.push({ kind: 'fly', type, c, x0, y0, x1, y1, t0: performance.now(), ms, done });
    this.stage.invalidate();
  }

  puff(x: number, y: number, c: number) {
    const now = performance.now();
    for (const dir of [-1, 1]) this.list.push({ kind: 'puff', x, y, r: c * 0.09, dir, t0: now });
    this.stage.invalidate();
  }

  confetti(x0: number, x1: number, y: number, count = 70) {
    const now = performance.now();
    for (let k = 0; k < count; k++) {
      const t0 = now + Math.random() * 380;
      this.list.push({
        kind: 'bit',
        x: x0 + Math.random() * (x1 - x0),
        y: y - Math.random() * 60,
        vx: (Math.random() - 0.5) * 260,
        vy: -160 - Math.random() * 300,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 9,
        w: 8 + Math.random() * 8,
        col: WIDTH_COLOR[1 + Math.floor(Math.random() * 6)],
        t0,
        last: t0,
      });
    }
    this.stage.invalidate();
  }

  draw(ctx: CanvasRenderingContext2D, now: number): boolean {
    const H = this.stage.h;
    const had = this.list.length > 0;
    const keep: Fx[] = [];
    for (const f of this.list) {
      if (now < f.t0) {
        keep.push(f);
        continue;
      }
      if (f.kind === 'tumble') {
        const t = now - f.t0;
        const w = f.type.w * f.c;
        const h = f.type.h * f.c;
        ctx.save();
        if (t < f.rockMs) {
          const k = t / f.rockMs;
          const rock = Math.sin(t / 45) * 0.1 * (0.4 + k);
          ctx.translate(f.x, f.y + k * f.c * 0.06);
          ctx.rotate(rock);
          drawPiece(ctx, f.type, -w / 2, -h, f.c, { alpha: 0.95 });
          ctx.fillStyle = `rgba(230, 60, 50, ${0.18 + 0.12 * Math.sin(t / 45)})`;
          ctx.fillRect(-w / 2 + 2, -h + 2, w - 4, h - 4);
          f.last = now;
        } else {
          const dt = Math.min(0.05, (now - f.last) / 1000);
          f.last = now;
          f.vy += 2600 * dt;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.rot += f.vr * dt;
          const fall = t - f.rockMs;
          const alpha = Math.max(0, 1 - Math.max(0, fall - 420) / 380);
          ctx.translate(f.x, f.y - h / 2);
          ctx.rotate(f.rot);
          drawPiece(ctx, f.type, -w / 2, -h / 2, f.c, { alpha });
          if (alpha <= 0 || f.y - h > H + 40) {
            ctx.restore();
            continue;
          }
        }
        ctx.restore();
        keep.push(f);
      } else if (f.kind === 'fly') {
        const k = Math.min(1, (now - f.t0) / f.ms);
        if (k >= 1) {
          f.done?.();
          continue;
        }
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const x = f.x0 + (f.x1 - f.x0) * e;
        const y = f.y0 + (f.y1 - f.y0) * e - Math.sin(k * Math.PI) * 60;
        const s = 1 - 0.45 * e;
        const w = f.type.w * f.c;
        const h = f.type.h * f.c;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(s, s);
        ctx.rotate(Math.sin(k * Math.PI) * 0.15);
        drawPiece(ctx, f.type, -w / 2, -h / 2, f.c, { alpha: 1 - 0.3 * e });
        ctx.restore();
        keep.push(f);
      } else if (f.kind === 'puff') {
        const t = (now - f.t0) / 320;
        if (t >= 1) continue;
        ctx.fillStyle = `rgba(240,236,226,${0.5 * (1 - t) * (1 - t)})`;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.arc(f.x + f.dir * (f.r * 1.2 + t * f.r * (3 + k * 1.6)), f.y - k * f.r * 0.6 - t * f.r, f.r * (0.6 + t * 0.7) * (1 - k * 0.2), 0, Math.PI * 2);
          ctx.fill();
        }
        keep.push(f);
      } else {
        const dt = Math.min(0.05, (now - f.last) / 1000);
        f.last = now;
        f.vy += 640 * dt;
        f.vx *= 1 - 0.8 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.rot += f.vr * dt;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.fillStyle = f.col;
        ctx.fillRect(-f.w / 2, -f.w * 0.35, f.w, f.w * 0.7);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillRect(-f.w * 0.22, -f.w * 0.55, f.w * 0.44, f.w * 0.22);
        ctx.restore();
        if (f.y < H + 40 && now - f.t0 < 4000) keep.push(f);
      }
    }
    this.list = keep;
    if (this.hand) {
      const { type, c, px, py } = this.hand;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 6;
      drawPiece(ctx, type, px - (type.w * c) / 2, py - (type.h * c) / 2, c, { alpha: 0.9 });
      ctx.restore();
    }
    // One more frame after the last effect ends, so the canvas is cleared.
    return this.list.length > 0 || had;
  }
}
