// Toy gears drawn in code: tooth outline, see-through web holes, hub. Cached
// as sprites per size, colour and zoom; rotated at draw time. Highlights are
// drawn separately so the light never turns with the gear.
import type { GearSize } from '../levels/types';
import { TEETH } from '../sim/board';
import { TOOTH } from '../sim/layout';

export interface GearPaint {
  fill: string;
  dark: string;
  light: string;
}

const cache = new Map<string, HTMLCanvasElement>();

export function clearGearCache() {
  cache.clear();
}

// Drawn tooth: tip 0.14 above the pitch circle, root 0.17 below (module 0.1, so
// about 3 modules tall). The sim keeps its wider TOOTH clearance for placement;
// every grid spacing it refuses still shows overlapping tips at this size.
// Longer 0.2/0.24 spikes made meshed pairs look overlapped.
const TIP = 0.14;
const ROOT = 0.17;

/** Outline of an N-tooth gear of pitch radius r (in px units already scaled). */
export function gearOutline(ctx: CanvasRenderingContext2D | Path2D, r: number, n: number, k: number) {
  const ra = (r + TIP) * k;
  const rr = (r - ROOT) * k;
  const p = (Math.PI * 2) / n;
  const pt = (a: number, rad: number): [number, number] => [Math.cos(a) * rad, Math.sin(a) * rad];
  for (let i = 0; i < n; i++) {
    const c = i * p;
    const a0 = c - p * 0.5;
    const a1 = c - p * 0.3;
    const a2 = c - p * 0.15;
    const a3 = c + p * 0.15;
    const a4 = c + p * 0.3;
    const [x0, y0] = pt(a0, rr);
    if (i === 0) ctx.moveTo(x0, y0);
    // root arc to the flank
    const [x1, y1] = pt(a1, rr);
    ctx.quadraticCurveTo(...pt((a0 + a1) / 2, rr / Math.cos((a1 - a0) / 2)), x1, y1);
    // flank up, rounded tip, flank down
    const [x2, y2] = pt(a2, ra);
    ctx.quadraticCurveTo(...pt(a1 + p * 0.03, (rr + ra) / 2 + 0.03 * k), x2, y2);
    const [x3, y3] = pt(a3, ra);
    ctx.quadraticCurveTo(...pt(c, ra / Math.cos((a3 - a2) / 2)), x3, y3);
    const [x4, y4] = pt(a4, rr);
    ctx.quadraticCurveTo(...pt(a4 - p * 0.03, (rr + ra) / 2 + 0.03 * k), x4, y4);
    const [x5, y5] = pt(c + p * 0.5, rr);
    ctx.quadraticCurveTo(...pt(c + p * 0.4, rr / Math.cos(p * 0.1)), x5, y5);
  }
  ctx.closePath();
}

function holes(r: GearSize): { n: number; at: number; rad: number } {
  if (r === 1) return { n: 4, at: 0.58, rad: 0.15 };
  if (r === 2) return { n: 6, at: 1.18, rad: 0.36 };
  return { n: 8, at: 1.92, rad: 0.5 };
}

/** A gear sprite: device-pixel canvas, centre at its middle. */
export function gearSprite(r: GearSize, paint: GearPaint, k: number, dpr: number, fixed = false): HTMLCanvasElement {
  const id = `${r}|${paint.fill}|${k.toFixed(2)}|${dpr}|${fixed}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const K = k * dpr;
  const half = Math.ceil((r + TOOTH + 0.1) * K);
  const c = document.createElement('canvas');
  c.width = c.height = half * 2;
  const g = c.getContext('2d')!;
  g.translate(half, half);
  const n = TEETH[r];
  // Body
  g.beginPath();
  gearOutline(g, r, n, K);
  g.fillStyle = paint.fill;
  g.fill();
  g.lineJoin = 'round';
  g.lineWidth = Math.max(1, 0.07 * K);
  g.strokeStyle = paint.dark;
  g.stroke();
  // Raised rim ring
  g.beginPath();
  g.arc(0, 0, (r - 0.34) * K, 0, Math.PI * 2);
  g.lineWidth = Math.max(1, 0.06 * K);
  g.strokeStyle = paint.dark;
  g.globalAlpha = 0.45;
  g.stroke();
  g.globalAlpha = 1;
  g.beginPath();
  g.arc(0, 0, (r - 0.28) * K, 0, Math.PI * 2);
  g.lineWidth = Math.max(1, 0.05 * K);
  g.strokeStyle = paint.light;
  g.globalAlpha = 0.7;
  g.stroke();
  g.globalAlpha = 1;
  // Web holes: cut out so the board shows through, then rim them.
  const ho = holes(r);
  for (let i = 0; i < ho.n; i++) {
    const a = (i / ho.n) * Math.PI * 2 + Math.PI / ho.n;
    const x = Math.cos(a) * ho.at * K;
    const y = Math.sin(a) * ho.at * K;
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(x, y, ho.rad * K, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.beginPath();
    g.arc(x, y, ho.rad * K, 0, Math.PI * 2);
    g.lineWidth = Math.max(1, 0.05 * K);
    g.strokeStyle = paint.dark;
    g.stroke();
  }
  // Hub
  const hub = (r === 1 ? 0.3 : r === 2 ? 0.38 : 0.44) * K;
  g.beginPath();
  g.arc(0, 0, hub, 0, Math.PI * 2);
  g.fillStyle = paint.light;
  g.fill();
  g.lineWidth = Math.max(1, 0.05 * K);
  g.strokeStyle = paint.dark;
  g.stroke();
  // Axle: a cross for player gears, a bolt for locked ones.
  g.fillStyle = paint.dark;
  if (fixed) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rr = hub * 0.55;
      if (i === 0) g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  } else {
    const w = hub * 0.28;
    const l = hub * 0.62;
    g.fillRect(-l, -w / 2, l * 2, w);
    g.fillRect(-w / 2, -l, w, l * 2);
  }
  cache.set(id, c);
  return c;
}

/** Soft, non-rotating gloss on top of a gear. */
export function drawGloss(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number) {
  const R = (r + TOOTH) * k;
  const grd = ctx.createRadialGradient(x - R * 0.42, y - R * 0.48, R * 0.05, x - R * 0.2, y - R * 0.25, R * 1.05);
  grd.addColorStop(0, 'rgba(255,255,255,0.42)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(x, y, (r - 0.05) * k, 0, Math.PI * 2);
  ctx.fill();
}

/** Tangent points for a belt between two pulleys. */
export function beltTangents(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, crossed: boolean) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  const th = Math.atan2(dy, dx);
  const out: [number, number, number, number][] = [];
  if (!crossed) {
    const b = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
    for (const s of [1, -1]) {
      const a = th + s * b;
      out.push([x1 + r1 * Math.cos(a), y1 + r1 * Math.sin(a), x2 + r2 * Math.cos(a), y2 + r2 * Math.sin(a)]);
    }
  } else {
    const b = Math.acos(Math.max(-1, Math.min(1, (r1 + r2) / d)));
    for (const s of [1, -1]) {
      const a = th + s * b;
      out.push([x1 + r1 * Math.cos(a), y1 + r1 * Math.sin(a), x2 - r2 * Math.cos(a), y2 - r2 * Math.sin(a)]);
    }
  }
  return out;
}

export const pulleyR = (r: number) => 0.32 + r * 0.16;
