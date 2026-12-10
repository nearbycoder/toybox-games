import type { Course, Seg } from './types';

export interface Pt {
  x: number;
  y: number;
}

/** A solid box in the x–y plane (rotated by `angle` about z). */
export interface Slab {
  cx: number;
  cy: number;
  hw: number; // half length along its own x
  hh: number; // half thickness
  angle: number;
  kind: 'ground' | 'ceiling' | 'pad';
}

export interface CourseGeom {
  /** Contiguous ground pieces as polylines (surface points). */
  pieces: Pt[][];
  slabs: Slab[];
  /** Tunnel ceilings: x range and underside height. */
  ceilings: { x0: number; x1: number; y: number }[];
  gaps: { x0: number; x1: number }[];
  /** Rocky stretches (drawn as stones). */
  rocks: { x0: number; x1: number }[];
  padX0: number;
  padX1: number;
  /** Grid's bottom-left corner when building (the cart's back sits at the gate). */
  gridX: number;
  gridY: number;
  finishX: number;
  endX: number;
  /** Water surface of the pond under gaps. */
  pondY: number;
  killY: number;
  minY: number;
  maxY: number;
}

const SLAB_THICK = 1.0;
const LIP = 0.16;

/** Surface height at x (null over a gap). */
export function surfaceAt(g: CourseGeom, x: number): number | null {
  for (const piece of g.pieces) {
    if (x < piece[0].x || x > piece[piece.length - 1].x) continue;
    let best: number | null = null;
    for (let i = 0; i < piece.length - 1; i++) {
      const a = piece[i];
      const b = piece[i + 1];
      if (b.x === a.x) {
        if (Math.abs(x - a.x) < 1e-6) best = Math.max(best ?? -1e9, a.y, b.y);
        continue;
      }
      if (x >= a.x && x <= b.x) {
        const y = a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
        best = Math.max(best ?? -1e9, y);
      }
    }
    if (best != null) return best;
  }
  return null;
}

export function buildGeom(course: Course): CourseGeom {
  const cols = course.grid.cols;
  const padX1 = 0.6;
  const padX0 = -(cols + 3.2);
  const pieces: Pt[][] = [];
  const ceilings: CourseGeom['ceilings'] = [];
  const gaps: CourseGeom['gaps'] = [];
  const rocks: CourseGeom['rocks'] = [];
  let cur: Pt[] = [
    { x: padX0, y: 0 },
    { x: padX1, y: 0 },
  ];
  let x = padX1;
  let y = 0;
  const push = (px: number, py: number) => {
    const last = cur[cur.length - 1];
    if (Math.abs(last.x - px) < 1e-9 && Math.abs(last.y - py) < 1e-9) return;
    cur.push({ x: px, y: py });
    x = px;
    y = py;
  };
  const segs: Seg[] = [...course.track, { t: 'flat', len: 10 }];
  let finishX = 0;
  segs.forEach((s, i) => {
    const last = i === segs.length - 1;
    if (last) finishX = x + 2.5;
    switch (s.t) {
      case 'flat':
        push(x + s.len, y);
        break;
      case 'slope':
        push(x + s.len, y + s.dh);
        break;
      case 'gap': {
        pieces.push(cur);
        const x0 = x;
        x += s.len;
        y += s.dh ?? 0;
        gaps.push({ x0, x1: x });
        // Chamfered landing lip so wheels bump up onto it instead of slamming a corner.
        cur = [
          { x, y: y - LIP },
          { x: x + LIP, y },
        ];
        x += LIP;
        break;
      }
      case 'bump':
        push(x + s.len / 2, y + s.h);
        push(x + s.len / 2, y - s.h);
        break;
      case 'bumps':
        for (let k = 0; k < s.n; k++) {
          push(x + s.len / 2, y + s.h);
          push(x + s.len / 2, y - s.h);
        }
        break;
      case 'step':
        push(x, y + s.dh);
        break;
      case 'tunnel':
        ceilings.push({ x0: x, x1: x + s.len, y: y + s.clear });
        push(x + s.len, y);
        break;
      case 'ease': {
        const n = s.n ?? 12;
        const x0 = x;
        const y0 = y;
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          push(x0 + s.len * u, y0 + (s.dh * (1 - Math.cos(Math.PI * u))) / 2);
        }
        break;
      }
      case 'rocks': {
        const x0 = x;
        const y0 = y;
        const dh = s.dh ?? 0;
        const l = s.len / s.n;
        for (let k = 0; k < s.n; k++) {
          for (let j = 1; j <= 6; j++) {
            const u = j / 6;
            push(x0 + l * (k + u), y0 + (dh * (k + u)) / s.n + s.h * Math.sin(Math.PI * u));
          }
        }
        rocks.push({ x0, x1: x0 + s.len });
        break;
      }
      case 'dip': {
        const n = s.n ?? 12;
        const x0 = x;
        const y0 = y;
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          push(x0 + s.len * u, y0 + s.h * Math.sin(Math.PI * u));
        }
        break;
      }
    }
  });
  pieces.push(cur);
  const endX = x;

  const slabs: Slab[] = [];
  pieces.forEach((piece, pi) => {
    for (let i = 0; i < piece.length - 1; i++) {
      const a = piece[i];
      const b = piece[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const angle = Math.atan2(dy, dx);
      // Up-normal (left of the travel direction).
      const nx = -dy / len;
      const ny = dx / len;
      const ext = 0.04;
      slabs.push({
        cx: (a.x + b.x) / 2 - (nx * SLAB_THICK) / 2,
        cy: (a.y + b.y) / 2 - (ny * SLAB_THICK) / 2,
        hw: len / 2 + ext,
        hh: SLAB_THICK / 2,
        angle,
        kind: pi === 0 && i === 0 ? 'pad' : 'ground',
      });
    }
  });
  for (const c of ceilings) {
    slabs.push({ cx: (c.x0 + c.x1) / 2, cy: c.y + 0.4, hw: (c.x1 - c.x0) / 2, hh: 0.4, angle: 0, kind: 'ceiling' });
  }
  let minY = 0;
  let maxY = 0;
  for (const p of pieces.flat()) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const pondY = minY - 2.2;
  return {
    pieces,
    slabs,
    ceilings,
    gaps,
    rocks,
    padX0,
    padX1,
    gridX: -cols - 0.15,
    gridY: 0,
    finishX,
    endX,
    pondY,
    killY: pondY - 0.5,
    minY,
    maxY,
  };
}
