// The solved board as a little brick town: real 3D boxes in an orthographic
// view, painter's order, turning slowly. Used for the solve reward and the
// title screen.
import { BRICK, WORLDS, shade, type WorldStyle } from './bricks';
import type { Layer, Stage } from './stage';
import type { Rect } from './board';
import type { World } from '../catalog';

const ELEV = 0.62; // camera pitch (rad above the horizon)
const BH = 0.46; // brick height in cell units
const HALF = 0.41; // tower half-width (cells are 1 wide)
const STUD_R = 0.12;
const STUD_H = 0.1;

interface V2 {
  x: number;
  y: number;
}

export class TownView implements Layer {
  n = 0;
  heights: number[] = [];
  world: WorldStyle = WORLDS.midday;
  yaw = -0.62;
  spin = 0.12; // rad/s
  visible = false;
  alpha = 1;
  /** Per-tower rise start (ms), or null when standing. */
  private rise: (number | null)[] = [];
  private riseDur = 420;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private target: Rect | null = null;
  private last = 0;
  onRise: ((i: number, h: number) => void) | null = null;
  private fired = new Set<number>();

  constructor(private stage: Stage) {}

  set(heights: number[], n: number, world: World) {
    this.n = n;
    this.heights = heights.slice();
    this.world = WORLDS[world];
    this.rise = heights.map(() => null);
    this.fired.clear();
    this.stage.invalidate();
  }

  /** Towers rise one after another, front-left to back-right. */
  riseAll(start = performance.now(), gap = 70) {
    const n = this.n;
    const order = this.heights.map((_, i) => i).sort((a, b) => (Math.floor(a / n) + (a % n)) - (Math.floor(b / n) + (b % n)) || a - b);
    order.forEach((i, k) => (this.rise[i] = start + k * gap));
    this.fired.clear();
    this.stage.invalidate();
  }

  setRect(r: Rect, glide = false) {
    if (glide && this.rect.w > 0) this.target = r;
    else {
      this.rect = r;
      this.target = null;
    }
    this.stage.invalidate();
  }

  draw(ctx: CanvasRenderingContext2D, now: number): boolean {
    if (!this.visible || !this.n) {
      this.last = now;
      return false;
    }
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    this.yaw += this.spin * dt;
    if (this.target) {
      const k = 1 - Math.pow(0.001, dt);
      const r = this.rect;
      const t = this.target;
      this.rect = { x: r.x + (t.x - r.x) * k, y: r.y + (t.y - r.y) * k, w: r.w + (t.w - r.w) * k, h: r.h + (t.h - r.h) * k };
      if (Math.abs(t.x - this.rect.x) + Math.abs(t.w - this.rect.w) + Math.abs(t.y - this.rect.y) < 0.5) {
        this.rect = t;
        this.target = null;
      }
    }
    const n = this.n;
    const { x: rx, y: ry, w: rw, h: rh } = this.rect;
    const maxH = Math.max(...this.heights, 1);
    const sinE = Math.sin(ELEV);
    const cosE = Math.cos(ELEV);
    const R = (n / 2 + 0.45) * Math.SQRT2;
    const spanY = 2 * R * sinE + (maxH * BH + STUD_H) * cosE + 0.3 * cosE;
    const s = Math.min(rw / (2 * R), rh / spanY);
    const ox = rx + rw / 2;
    // Vertical: top of the tallest possible tower at the back touches the top.
    const oy = ry + (rh - spanY * s) / 2 + (R * sinE + (maxH * BH + STUD_H) * cosE) * s;
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const proj = (x: number, y: number, z: number): V2 => {
      const xr = x * cy - z * sy;
      const zr = x * sy + z * cy;
      return { x: ox + xr * s, y: oy + (zr * sinE - y * cosE) * s };
    };
    const depth = (x: number, z: number) => x * sy + z * cy;
    ctx.globalAlpha = this.alpha;

    // Ground shadow + baseplate.
    const P = n / 2 + 0.35;
    const T = 0.28;
    const corners = [
      [-P, -P],
      [P, -P],
      [P, P],
      [-P, P],
    ];
    ctx.fillStyle = 'rgba(20, 20, 60, 0.2)';
    ctx.beginPath();
    corners.forEach(([x, z], k) => {
      const p = proj(x * 1.06, -T - 0.05, z * 1.06);
      if (k) ctx.lineTo(p.x, p.y + s * 0.18);
      else ctx.moveTo(p.x, p.y + s * 0.18);
    });
    ctx.closePath();
    ctx.fill();
    this.box(ctx, proj, -P, -P, P, P, -T, 0, this.world.plate, 1);

    // Towers, far to near.
    const order = this.heights.map((_, i) => i);
    const ctr = (i: number) => ({ x: (i % n) - (n - 1) / 2, z: Math.floor(i / n) - (n - 1) / 2 });
    order.sort((a, b) => depth(ctr(a).x, ctr(a).z) - depth(ctr(b).x, ctr(b).z));
    let anim = this.spin !== 0 || !!this.target;
    for (const i of order) {
      const H = this.heights[i];
      let hNow = H;
      const t0 = this.rise[i];
      if (t0 != null) {
        const t = (now - t0) / this.riseDur;
        if (t < 1) {
          anim = true;
          if (t <= 0) continue;
          const e = 1 - Math.pow(1 - t, 3);
          hNow = H * Math.min(1.06, e * 1.06);
        } else this.rise[i] = null;
        if (t > 0 && !this.fired.has(i)) {
          this.fired.add(i);
          this.onRise?.(i, H);
        }
      }
      const { x, z } = ctr(i);
      this.tower(ctx, proj, depth, x, z, hNow, BRICK[H]);
    }
    ctx.globalAlpha = 1;
    return anim;
  }

  /** Axis-aligned box (x0..x1, y0..y1, z0..z1): visible sides then the top. */
  private box(ctx: CanvasRenderingContext2D, proj: (x: number, y: number, z: number) => V2, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, color: string, bricks: number, seams = false) {
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    // Faces: outward normal in world (x, z) and its edge.
    const faces: { nx: number; nz: number; a: [number, number]; b: [number, number] }[] = [
      { nx: 0, nz: 1, a: [x0, z1], b: [x1, z1] },
      { nx: 1, nz: 0, a: [x1, z1], b: [x1, z0] },
      { nx: 0, nz: -1, a: [x1, z0], b: [x0, z0] },
      { nx: -1, nz: 0, a: [x0, z0], b: [x0, z1] },
    ];
    for (const f of faces) {
      // Normal in view space; visible when it points toward the camera.
      const vx = f.nx * cy - f.nz * sy;
      const vz = f.nx * sy + f.nz * cy;
      if (vz <= 0.001) continue;
      const light = 0.62 + 0.38 * Math.max(0, -vx * 0.75 + vz * 0.66);
      ctx.fillStyle = shade(color, light - 1);
      const p1 = proj(f.a[0], y0, f.a[1]);
      const p2 = proj(f.b[0], y0, f.b[1]);
      const p3 = proj(f.b[0], y1, f.b[1]);
      const p4 = proj(f.a[0], y1, f.a[1]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fill();
      if (seams && bricks > 1) {
        ctx.strokeStyle = 'rgba(0,0,0,0.2)';
        ctx.lineWidth = 1.2;
        for (let k = 1; k < bricks; k++) {
          const y = y0 + k * BH;
          if (y >= y1 - 0.02) break;
          const q1 = proj(f.a[0], y, f.a[1]);
          const q2 = proj(f.b[0], y, f.b[1]);
          ctx.beginPath();
          ctx.moveTo(q1.x, q1.y);
          ctx.lineTo(q2.x, q2.y);
          ctx.stroke();
        }
      }
    }
    // Top.
    const t = [proj(x0, y1, z0), proj(x1, y1, z0), proj(x1, y1, z1), proj(x0, y1, z1)];
    ctx.fillStyle = shade(color, 0.14);
    ctx.beginPath();
    t.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private tower(ctx: CanvasRenderingContext2D, proj: (x: number, y: number, z: number) => V2, depth: (x: number, z: number) => number, x: number, z: number, h: number, color: string) {
    const top = h * BH;
    this.box(ctx, proj, x - HALF, z - HALF, x + HALF, z + HALF, 0, top, color, Math.ceil(h), true);
    // 2x2 studs, far first.
    const studs = [
      [-0.2, -0.2],
      [0.2, -0.2],
      [-0.2, 0.2],
      [0.2, 0.2],
    ].sort((a, b) => depth(x + a[0], z + a[1]) - depth(x + b[0], z + b[1]));
    const s = Math.abs(proj(1, 0, 0).x - proj(0, 0, 0).x) / Math.max(0.0001, Math.abs(Math.cos(this.yaw))) || 1;
    for (const [dx, dz] of studs) {
      const b = proj(x + dx, top, z + dz);
      const t = proj(x + dx, top + STUD_H, z + dz);
      const rxp = STUD_R * this.scaleOf(proj);
      const ryp = rxp * Math.sin(ELEV);
      ctx.fillStyle = shade(color, -0.12);
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, rxp, ryp, 0, 0, Math.PI);
      ctx.lineTo(t.x - rxp, t.y);
      ctx.ellipse(t.x, t.y, rxp, ryp, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = shade(color, 0.28);
      ctx.beginPath();
      ctx.ellipse(t.x, t.y, rxp, ryp, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    void s;
  }

  private scaleOf(proj: (x: number, y: number, z: number) => V2) {
    const a = proj(0, 0, 0);
    const b = proj(0, 1, 0);
    return Math.abs(b.y - a.y) / Math.cos(ELEV);
  }
}
