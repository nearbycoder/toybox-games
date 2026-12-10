import * as THREE from 'three';
import type { BoxDef, DoorDef, FaceId } from '../logic/types';
import type { PartLib } from './assets';
import { color, FACE_BASIS, faceMatrix } from './palette';
import { hitBox } from './items';

/** Seeded random numbers, so a box always gets the same brick pattern. */
export function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

function hashStr(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

function shade(hex: number, f: number) {
  const c = new THREE.Color(hex);
  if (f >= 0) c.lerp(new THREE.Color(0xffffff), f);
  else c.lerp(new THREE.Color(0x000000), -f);
  return `#${c.getHexString()}`;
}

function pickColor(r: () => number, main: string, accents: string[], avoid: string | null) {
  for (let i = 0; i < 6; i++) {
    const c = r() < 0.55 ? main : accents[Math.floor(r() * accents.length)];
    if (c !== avoid) return c;
  }
  return main;
}

/** Brick courses all round the four sides: 40 studs around, 10 high. */
function sideTexture(def: BoxDef): THREE.CanvasTexture {
  const W = 2048;
  const H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const r = rng(hashStr(def.id + 'side'));
  const px = W / 40;
  const rowH = H / 8;
  for (let row = 0; row < 8; row++) {
    let x = row % 2 ? -1 : 0;
    let prev: string | null = null;
    while (x < 40) {
      const len = [2, 3, 4, 4][Math.floor(r() * 4)];
      const c = pickColor(r, def.shell.main, def.shell.accents, prev);
      prev = c;
      const hex = color(c);
      const x0 = x * px;
      const y0 = H - (row + 1) * rowH;
      const w = len * px;
      const grad = g.createLinearGradient(0, y0, 0, y0 + rowH);
      grad.addColorStop(0, shade(hex, 0.16));
      grad.addColorStop(0.12, shade(hex, 0.04));
      grad.addColorStop(0.85, shade(hex, -0.04));
      grad.addColorStop(1, shade(hex, -0.2));
      g.fillStyle = grad;
      g.fillRect(x0, y0, w, rowH);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fillRect(x0, y0, 2, rowH);
      g.fillRect(x0, y0 + rowH - 2, w, 2);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(x0 + 2, y0, w - 2, 2);
      x += len;
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The top: a field of 2×2 plates. Returns the plate colours so studs can match. */
function topTexture(def: BoxDef): { tex: THREE.CanvasTexture; plate: (u: number, v: number) => number } {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const g = cv.getContext('2d')!;
  const r = rng(hashStr(def.id + 'top'));
  const cols: number[][] = [];
  const px = S / 10;
  for (let i = 0; i < 5; i++) {
    cols.push([]);
    for (let j = 0; j < 5; j++) {
      const c = color(pickColor(r, def.shell.main, def.shell.accents, null));
      cols[i].push(c);
      const x0 = i * 2 * px;
      const y0 = S - (j + 1) * 2 * px;
      g.fillStyle = shade(c, 0.02);
      g.fillRect(x0, y0, 2 * px, 2 * px);
      g.fillStyle = 'rgba(0,0,0,0.32)';
      g.fillRect(x0, y0, 2, 2 * px);
      g.fillRect(x0, y0 + 2 * px - 2, 2 * px, 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const plate = (u: number, v: number) => {
    const i = Math.max(0, Math.min(4, Math.floor((u + 5) / 2)));
    const j = Math.max(0, Math.min(4, Math.floor((v + 5) / 2)));
    return cols[i][j];
  };
  return { tex, plate };
}

/** Shell from Sculta, with the brick textures laid on by face direction. */
export function buildShell(lib: PartLib, def: BoxDef): { mesh: THREE.Mesh; plate: (u: number, v: number) => number } {
  const src = lib.geometry(`${def.id}:shell`);
  const geo = src.index ? src.toNonIndexed() : src.clone();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  const uv = new Float32Array(n * 2);
  const tri = new THREE.Triangle();
  const nrm = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const top: number[] = [];
  const side: number[] = [];
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    tri.set(a, b, c).getNormal(nrm);
    const isTop = nrm.y > 0.6;
    (isTop ? top : side).push(i, i + 1, i + 2);
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c][k];
      let s: number;
      let t: number;
      if (isTop || nrm.y < -0.6) {
        s = (p.x + 5) / 10;
        t = (5 - p.z) / 10;
      } else {
        // Walk round the box: front, right, back, left.
        const ax = Math.abs(nrm.x) > Math.abs(nrm.z);
        let per: number;
        if (!ax && nrm.z > 0) per = p.x + 5;
        else if (ax && nrm.x > 0) per = 10 + (5 - p.z);
        else if (!ax) per = 20 + (5 - p.x);
        else per = 30 + (p.z + 5);
        s = per / 40;
        t = (p.y + 5) / 10;
      }
      uv[(i + k) * 2] = s;
      uv[(i + k) * 2 + 1] = t;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Two groups: top (plates) and the rest (bricks).
  const order = [...top, ...side];
  geo.setIndex(order);
  geo.clearGroups();
  geo.addGroup(0, top.length, 0);
  geo.addGroup(top.length, side.length, 1);
  geo.computeVertexNormals();
  const { tex, plate } = topTexture(def);
  const mats = [
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.36, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: sideTexture(def), roughness: 0.36, metalness: 0 }),
  ];
  const mesh = new THREE.Mesh(geo, mats);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, plate };
}

/** A latch hook that holds a door until its machine releases it. */
export interface LatchView {
  id: string;
  door: string;
  face: FaceId;
  /** Hook pivot, face-local. */
  at: THREE.Vector3;
  group: THREE.Group;
  lift(k: number): void;
}

export interface DoorView {
  def: DoorDef;
  pivot: THREE.Group;
  /** Items inside: the drawer itself, or the face for fixed compartments. */
  content: THREE.Object3D;
  /** 0 = shut, 1 = open. */
  pose(k: number): void;
  latches: LatchView[];
  /** Small rattle when tapped while latched. */
  rattle(k: number): void;
}

export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** Which edge of a door a latch from `from` sits on. */
export function latchEdge(d: DoorDef, from: FaceId): Edge {
  const hingeEdge: Edge | null = d.kind === 'hinge' ? (d.hinge === 'left' ? 'left' : 'right') : d.kind === 'flap' ? 'bottom' : d.kind === 'lid' ? (d.hinge ?? 'top') : null;
  let e: Edge;
  if (d.face === 'T') {
    e = from === 'R' ? 'right' : from === 'L' ? 'left' : from === 'B' ? 'top' : 'bottom';
  } else if (from === 'T') e = 'top';
  else if (d.kind === 'hinge') e = d.hinge === 'left' ? 'right' : 'left';
  else e = 'top';
  if (e === hingeEdge) e = e === 'top' || e === 'bottom' ? 'right' : 'top';
  return e;
}

export function buildDoor(lib: PartLib, def: BoxDef, d: DoorDef, face: THREE.Group, latchFrom: { id: string; face: FaceId; edge?: Edge }[]): DoorView {
  const pivot = new THREE.Group();
  const hw = d.w / 2;
  const hh = d.h / 2;
  let px = d.u;
  let py = d.v;
  if (d.kind === 'hinge') px = d.hinge === 'left' ? d.u - hw : d.u + hw;
  if (d.kind === 'flap') py = d.v - hh;
  if (d.kind === 'lid') py = d.hinge === 'bottom' ? d.v - hh : d.v + hh;
  pivot.position.set(px, py, 0);
  face.add(pivot);

  const name = `${def.id}:${d.kind === 'drawer' ? 'drawer' : 'door'}_${d.id}`;
  const geo = lib.geometry(name).clone();
  geo.applyMatrix4(faceMatrix(d.face).invert());
  geo.translate(-px, -py, 0);
  const tint = color(d.color);
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.34 });
  const panel = new THREE.Mesh(geo, mat);
  panel.castShadow = true;
  panel.receiveShadow = true;
  panel.userData.pick = { kind: 'door', id: d.id };
  pivot.add(panel);

  // A pull on the free side.
  const knob = lib.mesh('knob');
  let kx = d.u;
  let ky = d.v;
  if (d.kind === 'hinge') kx = d.hinge === 'left' ? d.u + hw - 0.5 : d.u - hw + 0.5;
  else if (d.kind === 'flap') ky = d.v + hh - 0.45;
  else if (d.kind === 'lid') ky = d.hinge === 'bottom' ? d.v + hh - 0.5 : d.v - hh + 0.5;
  else if (d.kind === 'slide') kx = d.slide === 'right' ? d.u - hw + 0.55 : d.u + hw - 0.55;
  knob.position.set(kx - px, ky - py, 0.02);
  knob.userData.pick = { kind: 'door', id: d.id };
  pivot.add(knob);
  // Bigger target for fingers.
  const hit = hitBox(d.w, d.h, 0.5);
  hit.position.set(d.u - px, d.v - py, 0.1);
  hit.userData.pick = { kind: 'door', id: d.id };
  pivot.add(hit);

  // Hinge barrels on the shell.
  if (d.kind === 'hinge' || d.kind === 'flap' || d.kind === 'lid') {
    const along = d.kind === 'hinge' ? d.h : d.w;
    for (const f of [-0.3, 0.3]) {
      const hg = lib.mesh('hinge');
      if (d.kind === 'hinge') hg.position.set(px, d.v + f * along, 0.05);
      else {
        hg.rotation.z = Math.PI / 2;
        hg.position.set(d.u + f * along, py, 0.05);
      }
      face.add(hg);
    }
  }

  // Felt lining inside the compartment.
  const liner = new THREE.Mesh(
    new THREE.BoxGeometry(d.w - 0.02, d.h - 0.02, d.depth - 0.02),
    new THREE.MeshStandardMaterial({ color: color('felt'), roughness: 0.95, side: THREE.BackSide }),
  );
  liner.position.set(d.u, d.v, -d.depth / 2);
  liner.receiveShadow = true;
  liner.userData.block = true;
  face.add(liner);

  const content: THREE.Object3D = d.kind === 'drawer' ? new THREE.Group() : face;
  if (d.kind === 'drawer') {
    content.position.set(-px, -py, 0);
    pivot.add(content);
  }

  // Latches: one hook per machine that holds this door.
  const latches: LatchView[] = [];
  const byEdge = new Map<Edge, number>();
  for (const l of latchFrom) {
    // The preferred edge, unless its latch would hang off the face.
    const hingeEdge: Edge | null = d.kind === 'hinge' ? (d.hinge === 'left' ? 'left' : 'right') : d.kind === 'flap' ? 'bottom' : d.kind === 'lid' ? (d.hinge ?? 'top') : null;
    const fits = (x: Edge) => {
      if (x === hingeEdge) return false;
      if (x === 'right') return d.u + hw + 1.0 <= 4.6;
      if (x === 'left') return d.u - hw - 1.0 >= -4.6;
      if (x === 'top') return d.v + hh + 1.0 <= 4.6;
      return d.v - hh - 1.0 >= -4.6;
    };
    const first = l.edge ?? latchEdge(d, l.face);
    const e = ([first, 'bottom', 'top', 'right', 'left'] as Edge[]).find(fits) ?? first;
    const i = byEdge.get(e) ?? 0;
    byEdge.set(e, i + 1);
    const off = i === 0 ? 0 : i % 2 ? 0.9 * Math.ceil(i / 2) : -0.9 * Math.ceil(i / 2);
    const g = new THREE.Group();
    const hook = lib.mesh('latch');
    hook.position.z = 0.18;
    g.add(hook);
    let at: THREE.Vector3;
    let rz = 0;
    if (e === 'right') {
      at = new THREE.Vector3(d.u + hw + 1.0, d.v + off, 0);
      rz = Math.PI;
    } else if (e === 'left') {
      at = new THREE.Vector3(d.u - hw - 1.0, d.v + off, 0);
      rz = 0;
    } else if (e === 'top') {
      at = new THREE.Vector3(d.u + off, d.v + hh + 1.0, 0);
      rz = -Math.PI / 2;
    } else {
      at = new THREE.Vector3(d.u + off, d.v - hh - 1.0, 0);
      rz = Math.PI / 2;
    }
    g.position.copy(at);
    g.rotation.z = rz;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.12, 20), new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5 }));
    base.rotation.x = Math.PI / 2;
    base.position.z = 0.06;
    g.add(base);
    face.add(g);
    latches.push({
      id: l.id,
      door: d.id,
      face: d.face,
      at,
      group: g,
      lift: (k: number) => {
        g.rotation.z = rz + k * 1.05;
      },
    });
  }

  const pose = (k: number) => {
    switch (d.kind) {
      case 'hinge':
        pivot.rotation.y = (d.hinge === 'left' ? -1 : 1) * k * THREE.MathUtils.degToRad(105);
        break;
      case 'flap':
        pivot.rotation.x = k * THREE.MathUtils.degToRad(96);
        break;
      case 'lid':
        pivot.rotation.x = (d.hinge === 'bottom' ? 1 : -1) * k * THREE.MathUtils.degToRad(112);
        break;
      case 'drawer':
        pivot.position.z = k * d.depth * 0.9;
        break;
      case 'slide': {
        const out = Math.min(1, k / 0.25) * 0.36;
        const s = Math.max(0, (k - 0.25) / 0.75);
        pivot.position.set(px + (d.slide === 'left' ? -1 : 1) * s * (d.w + 0.15), py, out);
        break;
      }
      case 'gate':
        pivot.position.y = py + k * d.h * 0.8;
        break;
    }
  };

  const rattle = (k: number) => {
    const w = Math.sin(k * Math.PI * 6) * (1 - k);
    if (d.kind === 'drawer') pivot.position.z = w * 0.06;
    else if (d.kind === 'slide') pivot.position.x = px + w * 0.05;
    else if (d.kind === 'hinge') pivot.rotation.y = (d.hinge === 'left' ? -1 : 1) * Math.abs(w) * 0.035;
    else pivot.rotation.x = (d.kind === 'flap' ? 1 : -1) * Math.abs(w) * 0.035;
  };

  return { def: d, pivot, content, pose, latches, rattle };
}

/** Studs on the top, except where something else sits. */
export function buildStuds(plate: (u: number, v: number) => number, skip: (u: number, v: number) => boolean): THREE.InstancedMesh {
  const geo = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 20);
  geo.translate(0, 0.1, 0);
  const spots: [number, number][] = [];
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      const u = -4.5 + i;
      const v = -4.5 + j;
      if (!skip(u, v)) spots.push([u, v]);
    }
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.34 }), Math.max(1, spots.length));
  const m = new THREE.Matrix4();
  spots.forEach(([u, v], i) => {
    // Top face: world x = u, world z = -v.
    m.makeTranslation(u, 5, -v);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, new THREE.Color(plate(u, v)));
  });
  mesh.count = spots.length;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A thin string or rod along a path of box-local points. */
export function buildString(points: THREE.Vector3[], col = 0x2e333a, r = 0.05): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 });
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = a.distanceTo(b);
    if (len < 1e-3) continue;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
    seg.position.copy(a).add(b).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    seg.castShadow = true;
    g.add(seg);
    const joint = new THREE.Mesh(new THREE.SphereGeometry(r * 1.4, 8, 6), mat);
    joint.position.copy(b);
    g.add(joint);
  }
  return g;
}

/** Box-local point on a face. */
export function faceToBox(f: FaceId, u: number, v: number, z = 0): THREE.Vector3 {
  const b = FACE_BASIS[f];
  return b.o.clone().addScaledVector(b.ex, u).addScaledVector(b.ey, v).addScaledVector(b.ez, z);
}

/**
 * A string path from a point on face A to a point on face B: straight over
 * the face (with one elbow), or across the shared edge when they differ.
 */
export function stringPath(fa: FaceId, ua: number, va: number, fb: FaceId, ub: number, vb: number): THREE.Vector3[] {
  const lift = 0.12;
  if (fa === fb) {
    return [faceToBox(fa, ua, va, lift), faceToBox(fa, ua, vb, lift), faceToBox(fa, ub, vb, lift)];
  }
  const nA = FACE_BASIS[fa].ez;
  const nB = FACE_BASIS[fb].ez;
  const d = nA.clone().cross(nB).normalize();
  const base = nA.clone().multiplyScalar(5).addScaledVector(nB, 5);
  const P = faceToBox(fa, ua, va, 0);
  const Q = faceToBox(fb, ub, vb, 0);
  const e1 = base.clone().addScaledVector(d, P.dot(d));
  const e2 = base.clone().addScaledVector(d, Q.dot(d));
  const corner = nA.clone().add(nB).multiplyScalar(lift);
  return [
    P.clone().addScaledVector(nA, lift),
    e1.clone().addScaledVector(nA, lift).addScaledVector(nB, -0.35),
    e1.clone().add(corner),
    e2.clone().add(corner),
    e2.clone().addScaledVector(nB, lift).addScaledVector(nA, -0.35),
    Q.clone().addScaledVector(nB, lift),
  ];
}
