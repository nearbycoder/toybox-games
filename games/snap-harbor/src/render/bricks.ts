import * as THREE from 'three';
import type { Assets } from './assets';
import { BUILDINGS, DISTRICTS } from '../sim/content';
import { PALETTE, PLATE, dims, KINDS } from '../sim/pieces';
import type { Kind } from '../sim/pieces';

// Every piece of every building, drawn as instances: one InstancedMesh per
// (district, kind, part) for placed bricks, and one per kind for the glowing
// blueprint of the active building. Snaps animate a single instance each.

type Role = 'inst' | 'white' | 'glass' | 'lglass' | 'lamp' | 'gold';
const ROLES: Partial<Record<Kind, Record<string, Role>>> = {
  win: { frame: 'inst', glass: 'glass' },
  door: { frame: 'white', panel: 'inst' },
  lan: { frame: 'inst', glass: 'lglass', lamp: 'lamp' },
  dome: { dome: 'inst', finial: 'gold' },
};

interface Anim {
  b: number;
  i: number;
  t: number;
  dur: number;
  from: THREE.Vector3 | null;
  done: boolean;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpC = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export const palette = PALETTE.map((h) => new THREE.Color(h));

interface SolidMesh {
  mesh: THREE.InstancedMesh;
  role: Role;
  lod0: THREE.BufferGeometry;
  lod1: THREE.BufferGeometry;
  district: number;
}

export class Bricks {
  readonly group = new THREE.Group();
  /** [b][i] -> slot in its (district, kind) meshes. */
  private slot: number[][] = [];
  /** [b][i] -> final world matrix. */
  private mat: THREE.Matrix4[][] = [];
  private solids = new Map<string, SolidMesh[]>();
  private ghosts = new Map<Kind, THREE.InstancedMesh>();
  private ghostOf = new Map<Kind, number[]>(); // kind -> instance id -> piece index
  private ghostSlot: number[] = []; // piece index -> ghost instance id
  private anims: Anim[] = [];
  private waves: { b: number; t: number }[] = [];
  private placedSets: Uint8Array[] = [];
  active = -1;
  private avail = new Set<number>();
  readonly mats: Record<Role, THREE.Material>;
  readonly ghostMat: THREE.MeshBasicMaterial;
  private ghostUniforms = { uTime: { value: 0 } };
  /** Called when a snap lands: world position, piece size. */
  onLand: (p: THREE.Vector3, b: number, i: number) => void = () => {};

  constructor(private assets: Assets) {
    const inst = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.0 });
    this.mats = {
      inst,
      white: new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.38 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x9fd4f2, roughness: 0.08, metalness: 0.1, emissive: new THREE.Color(0xffc870), emissiveIntensity: 0 }),
      lglass: new THREE.MeshStandardMaterial({ color: 0xcfe9ff, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false, emissive: new THREE.Color(0xfff1c0), emissiveIntensity: 0 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0xfff2c8, roughness: 0.3, emissive: new THREE.Color(0xffd27a), emissiveIntensity: 0.15 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xffcc44, roughness: 0.3, metalness: 0.5 }),
    };
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
    this.ghostMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.ghostUniforms.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vN;\nvarying vec3 vV;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = normalize(-mvPosition.xyz);`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vN;\nvarying vec3 vV;')
        .replace(
          '#include <opaque_fragment>',
          `float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  float hi = step(0.75, vColor.g); // available pieces are drawn brighter
  float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
  outgoingLight = mix(outgoingLight * 0.6, vec3(0.8, 0.97, 1.0), rim * (0.5 + 0.45 * hi));
  outgoingLight += hi * (0.35 + 0.3 * pulse) * vec3(0.3, 0.8, 1.0);
  diffuseColor.a = mix(0.13, 0.55 + 0.25 * pulse, hi) + rim * (0.25 + 0.3 * hi);
  #include <opaque_fragment>`,
        );
    };
    this.build();
  }

  private roleOf(k: Kind, part: string): Role {
    return ROLES[k]?.[part] ?? 'inst';
  }

  private build() {
    // Count pieces per (district, kind) and assign slots.
    const counts = new Map<string, number>();
    const maxPerKind = new Map<Kind, number>();
    BUILDINGS.forEach((B, b) => {
      const d = DISTRICTS.findIndex((x) => x.id === B.district);
      const perKind = new Map<Kind, number>();
      this.slot[b] = [];
      this.mat[b] = [];
      this.placedSets[b] = new Uint8Array(B.pieces.length);
      B.pieces.forEach((p, i) => {
        const key = `${d}:${p.k}`;
        const n = counts.get(key) ?? 0;
        counts.set(key, n + 1);
        this.slot[b][i] = n;
        perKind.set(p.k, (perKind.get(p.k) ?? 0) + 1);
        const dm = dims(p);
        tmpP.set(B.wx + p.x + dm.l / 2, (B.base + p.y) * PLATE, B.wz + p.z + dm.d / 2);
        tmpQ.setFromAxisAngle(UP, (p.r * Math.PI) / 2);
        this.mat[b][i] = new THREE.Matrix4().compose(tmpP, tmpQ, tmpS.set(1, 1, 1));
      });
      for (const [k, n] of perKind) maxPerKind.set(k, Math.max(maxPerKind.get(k) ?? 0, n));
    });

    for (const [key, n] of counts) {
      const [ds, k] = key.split(':') as [string, Kind];
      const d = Number(ds);
      const list: SolidMesh[] = [];
      for (const [part, P] of this.assets.get(k)) {
        const role = this.roleOf(k, part);
        const mesh = new THREE.InstancedMesh(P.geo, this.mats[role], n);
        mesh.castShadow = role !== 'lglass';
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        list.push({ mesh, role, lod0: P.geo, lod1: P.lod1, district: d });
        this.group.add(mesh);
      }
      this.solids.set(key, list);
    }
    // Colours and the culling sphere use the final transforms; then hide everything.
    BUILDINGS.forEach((B, b) => {
      const d = DISTRICTS.findIndex((x) => x.id === B.district);
      B.pieces.forEach((p, i) => {
        for (const s of this.solids.get(`${d}:${p.k}`)!) {
          s.mesh.setMatrixAt(this.slot[b][i], this.mat[b][i]);
          if (s.role === 'inst') s.mesh.setColorAt(this.slot[b][i], palette[p.c]);
        }
      });
    });
    for (const list of this.solids.values()) {
      for (const s of list) {
        s.mesh.computeBoundingSphere();
        s.mesh.computeBoundingBox();
        for (let j = 0; j < s.mesh.count; j++) s.mesh.setMatrixAt(j, ZERO);
        s.mesh.instanceMatrix.needsUpdate = true;
        if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
      }
    }
    // Ghost meshes: the whole piece merged into one shape.
    for (const k of KINDS) {
      const n = maxPerKind.get(k) ?? 0;
      if (!n) continue;
      const geo = this.assets.merged(k as never, { lod: true });
      geo.deleteAttribute('color');
      const mesh = new THREE.InstancedMesh(geo, this.ghostMat, n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let j = 0; j < n; j++) {
        mesh.setMatrixAt(j, ZERO);
        mesh.setColorAt(j, tmpC.setRGB(0.3, 0.55, 0.9));
      }
      mesh.count = 0;
      this.ghosts.set(k, mesh);
      this.group.add(mesh);
    }
  }

  private solidList(b: number, i: number): SolidMesh[] {
    const B = BUILDINGS[b];
    const d = DISTRICTS.findIndex((x) => x.id === B.district);
    return this.solids.get(`${d}:${B.pieces[i].k}`)!;
  }

  private setSolid(b: number, i: number, m: THREE.Matrix4 | null, flash = 0) {
    const p = BUILDINGS[b].pieces[i];
    for (const s of this.solidList(b, i)) {
      s.mesh.setMatrixAt(this.slot[b][i], m ?? ZERO);
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.role === 'inst' && flash >= 0) {
        tmpC.copy(palette[p.c]).lerp(new THREE.Color(1, 1, 1), flash);
        s.mesh.setColorAt(this.slot[b][i], tmpC);
        s.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  /** Show the saved state: buildings before `b` complete, `placed` of `b`. */
  reset(b: number, placed: number[]) {
    this.anims = [];
    this.waves = [];
    BUILDINGS.forEach((B, j) => {
      this.placedSets[j].fill(j < b ? 1 : 0);
      B.pieces.forEach((_, i) => this.setSolid(j, i, j < b ? this.mat[j][i] : null));
    });
    if (b < BUILDINGS.length) {
      for (const i of placed) {
        this.placedSets[b][i] = 1;
        this.setSolid(b, i, this.mat[b][i]);
      }
    }
    this.active = -1;
    this.setActive(b);
  }

  /** Lay out the glowing blueprint for building b. */
  setActive(b: number) {
    this.active = b;
    this.ghostOf.clear();
    for (const g of this.ghosts.values()) g.count = 0;
    if (b < 0 || b >= BUILDINGS.length) return;
    const B = BUILDINGS[b];
    const n = new Map<Kind, number>();
    this.ghostSlot = [];
    B.pieces.forEach((p, i) => {
      const g = this.ghosts.get(p.k)!;
      const id = n.get(p.k) ?? 0;
      n.set(p.k, id + 1);
      this.ghostSlot[i] = id;
      if (!this.ghostOf.has(p.k)) this.ghostOf.set(p.k, []);
      this.ghostOf.get(p.k)![id] = i;
      g.setMatrixAt(id, this.placedSets[b][i] ? ZERO : this.mat[b][i]);
    });
    for (const [k, c] of n) {
      const g = this.ghosts.get(k)!;
      g.count = c;
      g.instanceMatrix.needsUpdate = true;
    }
  }

  /** Brighten the pieces that can be snapped right now. */
  setAvailable(av: number[]) {
    const b = this.active;
    if (b < 0 || b >= BUILDINGS.length) return;
    this.avail = new Set(av);
    BUILDINGS[b].pieces.forEach((p, i) => {
      const g = this.ghosts.get(p.k)!;
      if (this.avail.has(i)) g.setColorAt(this.ghostSlot[i], tmpC.setRGB(0.55, 0.95, 1.0));
      else g.setColorAt(this.ghostSlot[i], tmpC.setRGB(0.25, 0.45, 0.85));
    });
    for (const g of this.ghosts.values()) if (g.instanceColor) g.instanceColor.needsUpdate = true;
  }

  isPlaced(b: number, i: number) {
    return !!this.placedSets[b]?.[i];
  }

  /** Start the snap animation for a piece; `from` makes it fly from a helper's hands. */
  snap(b: number, i: number, from: THREE.Vector3 | null, delay = 0) {
    this.placedSets[b][i] = 1;
    if (b === this.active) {
      const p = BUILDINGS[b].pieces[i];
      const g = this.ghosts.get(p.k)!;
      g.setMatrixAt(this.ghostSlot[i], ZERO);
      g.instanceMatrix.needsUpdate = true;
    }
    this.setSolid(b, i, null);
    this.anims.push({ b, i, t: -delay, dur: from ? 0.55 : 0.32, from: from ? from.clone() : null, done: false });
  }

  /** Every brick of a finished building does a little hop, bottom to top. */
  celebrate(b: number) {
    this.waves.push({ b, t: 0 });
  }

  center(b: number, i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const p = BUILDINGS[b].pieces[i];
    const d = dims(p);
    out.setFromMatrixPosition(this.mat[b][i]);
    out.y += (d.h * PLATE) / 2;
    return out;
  }

  /** The ghost (or placed piece of the active building) under the ray. */
  pick(ray: THREE.Raycaster): { piece: number; point: THREE.Vector3 } | null {
    const b = this.active;
    if (b < 0 || b >= BUILDINGS.length) return null;
    const hits: THREE.Intersection[] = [];
    for (const [k, g] of this.ghosts) {
      if (!g.count || !this.ghostOf.has(k)) continue;
      g.raycast(ray, hits);
      for (const h of hits.splice(0)) {
        if (h.instanceId == null) continue;
        const i = this.ghostOf.get(k)![h.instanceId];
        if (i != null && !this.placedSets[b][i]) return { piece: i, point: h.point.clone() };
      }
    }
    return null;
  }

  update(dt: number, time: number, camPos: THREE.Vector3) {
    this.ghostUniforms.uTime.value = time;
    // Snap animations.
    for (const a of this.anims) {
      a.t += dt;
      if (a.t < 0) continue;
      const f = Math.min(1, a.t / a.dur);
      const end = this.mat[a.b][a.i];
      tmpM.copy(end);
      const pos = tmpP.setFromMatrixPosition(end);
      let sx = 1, sy = 1;
      if (a.from) {
        // Arc from the helper, then settle with a squash.
        const k = Math.min(1, f / 0.78);
        const e = k * k * (3 - 2 * k);
        const x = a.from.x + (pos.x - a.from.x) * e;
        const z = a.from.z + (pos.z - a.from.z) * e;
        const y = a.from.y + (pos.y - a.from.y) * e + Math.sin(k * Math.PI) * 2.6;
        if (f >= 0.78) {
          const s = (f - 0.78) / 0.22;
          sy = 1 - 0.18 * Math.sin(s * Math.PI);
          sx = 1 + 0.08 * Math.sin(s * Math.PI);
        } else sx = sy = 0.55 + 0.45 * k;
        tmpM.setPosition(x, f >= 0.78 ? pos.y : y, z);
      } else {
        // Drop in from above with an overshoot and squash.
        const k = Math.min(1, f / 0.62);
        const drop = (1 - k) * (1 - k) * 2.2;
        if (f < 0.62) sx = sy = 0.7 + 0.3 * k;
        else {
          const s = (f - 0.62) / 0.38;
          sy = 1 - 0.2 * Math.sin(s * Math.PI) * (1 - s * 0.4);
          sx = 1 + 0.09 * Math.sin(s * Math.PI);
        }
        tmpM.setPosition(pos.x, pos.y + drop, pos.z);
      }
      tmpM.multiply(new THREE.Matrix4().makeScale(sx, sy, sx));
      this.setSolid(a.b, a.i, tmpM, Math.max(0, 0.9 - f) * 0.9);
      if (f >= 1) {
        a.done = true;
        this.setSolid(a.b, a.i, end, 0);
        this.onLand(this.center(a.b, a.i), a.b, a.i);
      }
    }
    if (this.anims.some((a) => a.done)) this.anims = this.anims.filter((a) => !a.done);

    // Finished-building waves.
    for (const w of this.waves) {
      w.t += dt;
      const B = BUILDINGS[w.b];
      const top = Math.max(...B.pieces.map((p) => p.y)) + 1;
      const bot = Math.min(...B.pieces.map((p) => p.y));
      B.pieces.forEach((p, i) => {
        if (this.anims.some((a) => a.b === w.b && a.i === i)) return;
        const h = (p.y - bot) / (top - bot);
        const s = w.t * 1.6 - h;
        const bump = s > 0 && s < 0.5 ? Math.sin((s / 0.5) * Math.PI) : 0;
        tmpM.copy(this.mat[w.b][i]);
        if (bump > 0) {
          tmpM.multiply(new THREE.Matrix4().makeTranslation(0, bump * 0.5, 0));
          tmpM.multiply(new THREE.Matrix4().makeScale(1 + bump * 0.05, 1 + bump * 0.05, 1 + bump * 0.05));
        }
        this.setSolid(w.b, i, tmpM, bump * 0.35);
      });
    }
    this.waves = this.waves.filter((w) => {
      if (w.t < 1.6 + 0.5 / 1.6 + 0.2) return true;
      BUILDINGS[w.b].pieces.forEach((_, i) => this.setSolid(w.b, i, this.mat[w.b][i], 0));
      return false;
    });

    // Far districts draw their low-detail bricks.
    for (const list of this.solids.values()) {
      for (const s of list) {
        const dc = DISTRICT_CENTERS[s.district];
        const far = camPos.distanceTo(dc) > 85;
        const want = far ? s.lod1 : s.lod0;
        if (s.mesh.geometry !== want) s.mesh.geometry = want;
      }
    }
  }
}

export const DISTRICT_CENTERS = DISTRICTS.map((d) => {
  const xs = d.land.flatMap((l) => [l[0], l[2]]);
  const zs = d.land.flatMap((l) => [l[1], l[3]]);
  return new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2);
});
