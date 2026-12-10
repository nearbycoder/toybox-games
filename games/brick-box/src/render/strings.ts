import * as THREE from 'three';
import type { FaceId } from '../logic/types';
import { FACE_BASIS } from './palette';
import { faceToBox } from './shell';

/** An area on a face a string should go around: u0, v0, u1, v1. */
export type Rect = [number, number, number, number];
type P2 = [number, number];

const EPS = 1e-6;

/** Length of an axis-aligned segment that runs through a rect. */
function overlap(a: P2, b: P2, r: Rect): number {
  if (Math.abs(a[1] - b[1]) < EPS) {
    const v = a[1];
    if (v <= r[1] || v >= r[3]) return 0;
    return Math.max(0, Math.min(Math.max(a[0], b[0]), r[2]) - Math.max(Math.min(a[0], b[0]), r[0]));
  }
  if (Math.abs(a[0] - b[0]) < EPS) {
    const u = a[0];
    if (u <= r[0] || u >= r[2]) return 0;
    return Math.max(0, Math.min(Math.max(a[1], b[1]), r[3]) - Math.max(Math.min(a[1], b[1]), r[1]));
  }
  // Diagonal: sample it.
  let n = 0;
  const steps = 20;
  for (let i = 0; i < steps; i++) {
    const k = (i + 0.5) / steps;
    const u = a[0] + (b[0] - a[0]) * k;
    const v = a[1] + (b[1] - a[1]) * k;
    if (u > r[0] && u < r[2] && v > r[1] && v < r[3]) n++;
  }
  return (n / steps) * Math.hypot(b[0] - a[0], b[1] - a[1]);
}

const inside = (p: P2, r: Rect) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3];

function cost(pts: P2[], rects: Rect[]): number {
  let len = 0;
  let hit = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    for (const r of rects) hit += overlap(pts[i], pts[i + 1], r);
  }
  // Each bend costs a little, so simple routes win ties.
  return len + 12 * hit + pts.length * 0.4;
}

/** The cheapest one- or two-bend path between two points on one face. */
export function routeFace(P: P2, Q: P2, rects: Rect[]): { pts: P2[]; cost: number } {
  const rs = rects.filter((r) => !inside(P, r) && !inside(Q, r));
  const lim = 4.65;
  const us = new Set<number>([-4.6, 4.6]);
  const vs = new Set<number>([-4.6, 4.6]);
  for (const r of rs) {
    for (const u of [r[0] - 0.25, r[2] + 0.25]) if (Math.abs(u) <= lim) us.add(+u.toFixed(3));
    for (const v of [r[1] - 0.25, r[3] + 0.25]) if (Math.abs(v) <= lim) vs.add(+v.toFixed(3));
  }
  const cands: P2[][] = [
    [P, [P[0], Q[1]], Q],
    [P, [Q[0], P[1]], Q],
  ];
  for (const u of us) cands.push([P, [u, P[1]], [u, Q[1]], Q]);
  for (const v of vs) cands.push([P, [P[0], v], [Q[0], v], Q]);
  let best = cands[0];
  let bc = Infinity;
  for (const c of cands) {
    const k = cost(c, rs);
    if (k < bc - 1e-6) {
      bc = k;
      best = c;
    }
  }
  const out: P2[] = [];
  for (const p of best) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(l[0] - p[0], l[1] - p[1]) > 1e-3) out.push(p);
  }
  return { pts: out, cost: bc };
}

/** Where the edge face A shares with face B is, in A's coordinates. */
function edgeOn(a: FaceId, b: FaceId): { axis: 0 | 1; at: number } {
  const A = FACE_BASIS[a];
  const nB = FACE_BASIS[b].ez;
  const x = nB.dot(A.ex);
  const y = nB.dot(A.ey);
  return Math.abs(x) > 0.5 ? { axis: 0, at: Math.sign(x) * 5 } : { axis: 1, at: Math.sign(y) * 5 };
}

function toFace(f: FaceId, p: THREE.Vector3): P2 {
  const b = FACE_BASIS[f];
  const d = p.clone().sub(b.o);
  return [d.dot(b.ex), d.dot(b.ey)];
}

/**
 * A string from a point on face A to a point on face B, in box space, lifted
 * just off the surface. Same face: around obstacles with one or two bends.
 * Neighbouring faces: over the shared edge at the cheapest crossing.
 */
export function routeString(fa: FaceId, P: P2, fb: FaceId, Q: P2, rectsOf: (f: FaceId) => Rect[]): THREE.Vector3[] {
  const lift = 0.12;
  if (fa === fb) return routeFace(P, Q, rectsOf(fa)).pts.map(([u, v]) => faceToBox(fa, u, v, lift));
  const ea = edgeOn(fa, fb);
  const eb = edgeOn(fb, fa);
  const nA = FACE_BASIS[fa].ez;
  const nB = FACE_BASIS[fb].ez;
  const alongA = (p: P2) => p[1 - ea.axis];
  const onA = (along: number, inset: number): P2 => {
    const at = ea.at - Math.sign(ea.at) * inset;
    return ea.axis === 0 ? [at, along] : [along, at];
  };
  // The crossing point, mapped onto B.
  const toB = (along: number, inset: number): P2 => {
    const e = onA(along, 0);
    const w = faceToBox(fa, e[0], e[1], 0);
    const q = toFace(fb, w);
    const at = eb.at - Math.sign(eb.at) * inset;
    return eb.axis === 0 ? [at, q[1]] : [q[0], at];
  };
  const qOnA = toFace(fa, faceToBox(fb, Q[0], Q[1], 0));
  const alongs = new Set<number>([alongA(P), alongA(qOnA), -4.4, 4.4, 0]);
  const ra = rectsOf(fa);
  const rb = rectsOf(fb);
  let best: THREE.Vector3[] = [];
  let bc = Infinity;
  for (const raw of alongs) {
    const al = Math.max(-4.6, Math.min(4.6, raw));
    const a = routeFace(P, onA(al, 0.35), ra);
    const b = routeFace(toB(al, 0.35), Q, rb);
    const k = a.cost + b.cost;
    if (k >= bc) continue;
    bc = k;
    const e = onA(al, 0);
    const corner = faceToBox(fa, e[0], e[1], 0).addScaledVector(nA, lift).addScaledVector(nB, lift);
    best = [...a.pts.map(([u, v]) => faceToBox(fa, u, v, lift)), corner, ...b.pts.map(([u, v]) => faceToBox(fb, u, v, lift))];
  }
  return best;
}
