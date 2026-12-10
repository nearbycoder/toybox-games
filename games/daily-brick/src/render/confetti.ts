// Brick-coloured confetti: small studded tiles that tumble down from above.
import { BRICK } from './bricks';
import type { Layer, Stage } from './stage';

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  c: string;
  t0: number;
}

export class Confetti implements Layer {
  private bits: Bit[] = [];
  constructor(private stage: Stage) {}

  /** A burst across the top of `x0..x1`, staggered so it never reads as a block. */
  burst(x0: number, x1: number, y: number, count = 70) {
    const now = performance.now();
    for (let k = 0; k < count; k++) {
      this.bits.push({
        x: x0 + Math.random() * (x1 - x0),
        y: y - Math.random() * 80,
        vx: (Math.random() - 0.5) * 220,
        vy: -120 - Math.random() * 260,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 9,
        w: 7 + Math.random() * 7,
        c: BRICK[1 + Math.floor(Math.random() * 6)],
        t0: now + Math.random() * 380,
      });
    }
    this.stage.invalidate();
  }

  clear() {
    this.bits = [];
  }

  private last = 0;
  draw(ctx: CanvasRenderingContext2D, now: number): boolean {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (!this.bits.length) return false;
    const H = this.stage.h;
    for (const b of this.bits) {
      if (now < b.t0) continue;
      b.vy += 620 * dt;
      b.vx *= 1 - 0.8 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.vr * dt;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.fillStyle = b.c;
      ctx.fillRect(-b.w / 2, -b.w * 0.35, b.w, b.w * 0.7);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(0, -b.w * 0.35, b.w * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    this.bits = this.bits.filter((b) => b.y < H + 40 && now - b.t0 < 4000);
    return this.bits.length > 0;
  }
}
