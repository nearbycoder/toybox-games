import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { V3 } from '../logic/puzzle.ts';

// Brick piece geometry: the outer skin of a set of unit cells, pulled in a
// hair so neighbouring pieces show a seam, plus a stud on every cell whose
// top is open. Cell (x, y, z) is centred on (x, y, z) here; callers offset.

const AX: V3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

export interface PieceGeo {
  body: THREE.BufferGeometry;
  edges: THREE.BufferGeometry;
}

let studCache: THREE.BufferGeometry | null = null;
function stud(): THREE.BufferGeometry {
  if (!studCache) {
    const g = new THREE.CylinderGeometry(0.27, 0.27, 0.17, 20, 1, false);
    g.translate(0, 0.085, 0);
    studCache = g.toNonIndexed();
    studCache.deleteAttribute('uv');
  }
  return studCache;
}

export function brickGeometry(cells: V3[], opts: { inset?: number; studs?: boolean } = {}): PieceGeo {
  const e = opts.inset ?? 0.035;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const own = new Set(cells.map((c) => key(c[0], c[1], c[2])));
  const has = (c: V3) => own.has(key(c[0], c[1], c[2]));
  const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

  const pos: number[] = [];
  const nrm: number[] = [];
  for (const c of cells) {
    for (let a = 0; a < 3; a++) {
      for (const sgn of [1, -1]) {
        const n: V3 = [0, 0, 0];
        n[a] = sgn;
        if (has(add(c, n))) continue;
        const t1 = (a + 1) % 3;
        const t2 = (a + 2) % 3;
        // Offset along a tangent axis for one side of the face.
        const off = (t: number, u: number): number => {
          const side = add(c, AX[t], u);
          if (!has(side)) return -u * e; // convex edge: pull in
          if (has(add(side, n))) return u * e; // concave edge: reach the inset wall
          return 0; // flat: continues into the neighbour's face
        };
        const corner = (u1: number, u2: number): V3 => {
          const v: V3 = [c[0], c[1], c[2]];
          v[a] += sgn * (0.5 - e);
          v[t1] += u1 * 0.5 + off(t1, u1);
          v[t2] += u2 * 0.5 + off(t2, u2);
          return v;
        };
        const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
        // Wind the quad so it faces outward.
        const ab = new THREE.Vector3(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]);
        const ac = new THREE.Vector3(q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]);
        const cr = ab.cross(ac);
        const flip = cr.x * n[0] + cr.y * n[1] + cr.z * n[2] < 0;
        const tri = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const i of tri) {
          pos.push(q[i][0], q[i][1], q[i][2]);
          nrm.push(n[0], n[1], n[2]);
        }
      }
    }
  }
  let body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const edges = new THREE.EdgesGeometry(body, 25);
  if (opts.studs !== false) {
    const parts: THREE.BufferGeometry[] = [body];
    for (const c of cells) {
      if (has(add(c, [0, 1, 0]))) continue;
      const s = stud().clone();
      s.translate(c[0], c[1] + 0.5 - e, c[2]);
      parts.push(s);
    }
    body = mergeGeometries(parts, false) ?? body;
  }
  body.computeBoundingBox();
  body.computeBoundingSphere();
  return { body, edges };
}

/** Rounded arrow pointing along +Z, tip at the origin. */
export function arrowGeometry(): THREE.BufferGeometry {
  const head = new THREE.ConeGeometry(0.42, 0.56, 24, 1);
  head.rotateX(Math.PI / 2);
  head.translate(0, 0, -0.28);
  const shaft = new THREE.CylinderGeometry(0.17, 0.17, 0.8, 16, 1);
  shaft.rotateX(Math.PI / 2);
  shaft.translate(0, 0, -0.95);
  const ball = new THREE.SphereGeometry(0.17, 16, 8);
  ball.translate(0, 0, -1.35);
  const parts = [head, shaft, ball].map((g) => {
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    return n;
  });
  return mergeGeometries(parts, false)!;
}
