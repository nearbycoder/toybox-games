import * as THREE from 'three';
import type { Assets, ModelName } from './assets';
import type { World } from './world';
import { WATER_Y } from './world';
import { BUILDINGS, DISTRICTS } from '../sim/content';
import { PLATE, dims, PALETTE } from '../sim/pieces';

// Everything that comes back with the town: trees, lamps, benches of rock,
// buoys, rubble that clears, flags that go up, chimney smoke, and the
// lighthouse lamp and beam at the end.

interface Item {
  model: string;
  pos: THREE.Vector3;
  rot: number;
  scale: number;
  district: number;
  /** District life (0..1) at which it appears; -1 = always there, 2 = rubble (goes away). */
  at: number;
  /** For rubble: the building whose completion clears it. */
  b?: number;
  cur: number;
  slot: number;
}

function hash(x: number, z: number, s: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(s | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Footprint boxes of every building: x0, z0, x1, z1. */
export const BOXES = BUILDINGS.map((B) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of B.pieces) {
    const d = dims(p);
    x0 = Math.min(x0, B.wx + p.x);
    z0 = Math.min(z0, B.wz + p.z);
    x1 = Math.max(x1, B.wx + p.x + d.l);
    z1 = Math.max(z1, B.wz + p.z + d.d);
  }
  return [x0, z0, x1, z1] as const;
});

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Town {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  private meshes = new Map<string, THREE.InstancedMesh[]>();
  private lampLight: THREE.MeshStandardMaterial;
  private flags: { b: number; pole: THREE.Object3D; cloth: THREE.Mesh; raise: number }[] = [];
  private flagU = { uTime: { value: 0 } };
  private smoke: THREE.Points;
  private smokeP: { b: number; src: THREE.Vector3; t: number; life: number; v: THREE.Vector3 }[] = [];
  private smokeSrc: { b: number; p: THREE.Vector3 }[] = [];
  private built = 0;
  // The lighthouse.
  readonly lampPos = new THREE.Vector3();
  private beam: THREE.Group;
  private beamMat: THREE.ShaderMaterial;
  private glow: THREE.Sprite;
  private lhLight: THREE.PointLight;
  lit = 0;

  constructor(private assets: Assets, private world: World) {
    this.lampLight = new THREE.MeshStandardMaterial({ color: 0xffeeb0, emissive: new THREE.Color(0xffc861), emissiveIntensity: 0.1, roughness: 0.4 });
    this.place();
    this.buildMeshes();

    // Flags on buildings that have them.
    BUILDINGS.forEach((B, b) => {
      for (const [x, y, z] of B.flags ?? []) {
        const base = new THREE.Vector3(B.wx + x, (B.base + y) * PLATE, B.wz + z);
        const pole = new THREE.Mesh(this.assets.merged('flagpole'), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }));
        pole.position.copy(base);
        pole.castShadow = true;
        const cg = new THREE.PlaneGeometry(1.7, 1.05, 10, 4).translate(0.85 + 0.07, 0, 0);
        const cm = new THREE.MeshStandardMaterial({ color: PALETTE[[2, 4, 6, 14, 7, 15][b % 6]], side: THREE.DoubleSide, roughness: 0.7 });
        cm.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, this.flagU);
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uTime;')
            .replace(
              '#include <begin_vertex>',
              `vec3 transformed = vec3(position);
  float k = position.x / 1.8;
  transformed.z += sin(position.x * 3.2 - uTime * 7.0 + position.y) * 0.22 * k;
  transformed.y -= k * k * 0.12;`,
            );
        };
        const cloth = new THREE.Mesh(cg, cm);
        cloth.castShadow = true;
        pole.add(cloth);
        cloth.position.y = 3.45;
        pole.scale.setScalar(0);
        this.group.add(pole);
        this.flags.push({ b, pole, cloth, raise: 0 });
      }
      for (const [x, y, z] of B.smoke ?? []) this.smokeSrc.push({ b, p: new THREE.Vector3(B.wx + x, (B.base + y) * PLATE + 0.2, B.wz + z) });
    });

    // Chimney smoke puffs.
    const N = 70;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    sg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
    sg.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.smoke = new THREE.Points(sg, softPoints(0xf2f2f2));
    this.smoke.frustumCulled = false;
    this.group.add(this.smoke);
    for (let i = 0; i < N; i++) this.smokeP.push({ b: -1, src: new THREE.Vector3(), t: 0, life: 0, v: new THREE.Vector3() });

    // Lighthouse lamp, beam and glow.
    const L = BUILDINGS[BUILDINGS.length - 1];
    const lan = L.pieces.find((p) => p.k === 'lan');
    if (lan) {
      const d = dims(lan);
      this.lampPos.set(L.wx + lan.x + d.l / 2, (L.base + lan.y) * PLATE + 1.25, L.wz + lan.z + d.d / 2);
    }
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uOn: { value: 0 } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uOn; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float a = pow(vY, 1.3) * 0.55 * uOn; a *= 0.3 + 0.7*abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(1.0, 0.92, 0.68), a); }`,
    });
    // A long cone from the lamp outward (uv.y = 1 at the lamp).
    const cone = new THREE.ConeGeometry(7, 70, 24, 1, true).rotateZ(Math.PI / 2).translate(35, 0, 0);
    this.beam = new THREE.Group();
    const b1 = new THREE.Mesh(cone, this.beamMat);
    const b2 = new THREE.Mesh(cone, this.beamMat);
    b2.rotation.y = Math.PI;
    this.beam.add(b1, b2);
    this.beam.position.copy(this.lampPos);
    this.beam.visible = false;
    this.group.add(this.beam);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe2a0, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    this.glow.renderOrder = 20;
    this.glow.position.copy(this.lampPos);
    this.glow.scale.setScalar(0.01);
    this.group.add(this.glow);
    this.lhLight = new THREE.PointLight(0xffd890, 0, 60, 1.4);
    this.lhLight.position.copy(this.lampPos);
    this.group.add(this.lhLight);
  }

  private place() {
    const cells = this.world.cells;
    const W = this.world;
    // Trees, pines and rocks on grass, away from footprints.
    for (const c of cells) {
      if (c.kind !== 0) continue;
      const r = hash(c.x, c.z, 1);
      const cx = c.x + 0.5, cz = c.z + 0.5;
      // Keep a clear ring around buildings so trees never poke through.
      if (!this.clear(cx, cz, 2.5)) continue;
      const dens = c.d === 2 ? 0.05 : 0.03;
      if (r < dens) {
        const pine = c.d === 2 ? hash(c.x, c.z, 2) < 0.7 : hash(c.x, c.z, 2) < 0.25;
        this.items.push({
          model: pine ? 'pine' : 'tree',
          pos: new THREE.Vector3(cx + (hash(c.x, c.z, 3) - 0.5) * 0.6, c.h, cz + (hash(c.x, c.z, 4) - 0.5) * 0.6),
          rot: hash(c.x, c.z, 5) * Math.PI * 2,
          scale: 0.8 + hash(c.x, c.z, 6) * 0.5,
          district: c.d,
          at: 0.05 + hash(c.x, c.z, 7) * 0.9,
          cur: 0,
          slot: 0,
        });
      } else if (r < dens + 0.008) {
        this.items.push({ model: 'rock', pos: new THREE.Vector3(cx, c.h - 0.1, cz), rot: hash(c.x, c.z, 5) * 6.28, scale: 0.5 + hash(c.x, c.z, 8) * 0.4, district: c.d, at: -1, cur: 1, slot: 0 });
      }
    }
    // Rocks just off the shore, lamps along the quay.
    for (const c of cells) {
      if (!c.shore) continue;
      const r = hash(c.x, c.z, 11);
      if (c.kind === 2 && (c.x * 3 + c.z * 5) % 9 === 0 && this.clear(c.x + 0.5, c.z + 0.5, 1.6)) {
        this.items.push({ model: 'lamp', pos: new THREE.Vector3(c.x + 0.5, c.h, c.z + 0.5), rot: 0, scale: 0.9, district: c.d, at: 0.15 + hash(c.x, c.z, 12) * 0.7, cur: 0, slot: 0 });
      }
      if (r < 0.07) {
        // Push it out into the sea.
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (W.groundAt(c.x + 0.5 + dx, c.z + 0.5 + dz) == null) {
            this.items.push({ model: 'rock', pos: new THREE.Vector3(c.x + 0.5 + dx * 1.2, WATER_Y - 0.5, c.z + 0.5 + dz * 1.2), rot: r * 90, scale: 0.7 + hash(c.x, c.z, 13) * 0.7, district: c.d, at: -1, cur: 1, slot: 0 });
            break;
          }
        }
      }
    }
    // Channel buoys.
    for (const [x, z] of [[-6, 26], [10, 26], [-8, 46], [14, 46], [2, 66]]) {
      this.items.push({ model: 'buoy', pos: new THREE.Vector3(x, WATER_Y - 0.25, z), rot: 0, scale: 1.1, district: 0, at: 0.2, cur: 0, slot: 0 });
    }
    // Storm rubble: one pile by every building (cleared when it's built), plus strays.
    BUILDINGS.forEach((B, b) => {
      const spot = this.rubbleSpot(b);
      if (!spot) return;
      const d = DISTRICTS.findIndex((x) => x.id === B.district);
      this.items.push({ model: 'rubble', pos: spot, rot: hash(b, 1, 9) * 6.28, scale: 0.62 + Math.min(0.4, BUILDINGS[b].pieces.length / 600), district: d, at: 2, b, cur: 1, slot: 0 });
    });
    for (const c of cells) {
      if (c.kind === 1 || hash(c.x, c.z, 21) > 0.005 || !this.clear(c.x + 0.5, c.z + 0.5, 2.4)) continue;
      // Strays clear as the district comes back.
      this.items.push({ model: 'rubble', pos: new THREE.Vector3(c.x + 0.5, c.h, c.z + 0.5), rot: hash(c.x, c.z, 22) * 6.28, scale: 0.4 + hash(c.x, c.z, 23) * 0.25, district: c.d, at: 2 + 0.1 + hash(c.x, c.z, 24) * 0.8, cur: 1, slot: 0 });
    }
  }

  /** No building piece within r of (x, z). */
  private spots = new Map<number, THREE.Vector3 | null>();

  private clear(x: number, z: number, r: number): boolean {
    for (const [x0, z0, x1, z1] of BOXES) if (x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r) return false;
    return true;
  }

  /** A clear spot of land next to building b, nearest the water side of it. */
  rubbleSpot(b: number): THREE.Vector3 | null {
    if (this.spots.has(b)) return this.spots.get(b)?.clone() ?? null;
    const B = BUILDINGS[b];
    const [x0, z0, x1, z1] = BOXES[b];
    const cands: THREE.Vector3[] = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const rx = (x1 - x0) / 2 + 3.2, rz = (z1 - z0) / 2 + 3.2;
      const x = (x0 + x1) / 2 + Math.cos(a) * rx, z = (z0 + z1) / 2 + Math.sin(a) * rz;
      const h = this.world.groundAt(x, z);
      if (h == null || Math.abs(h - B.base * PLATE) > 0.1) continue;
      if (!this.clear(x, z, 2.4)) continue;
      cands.push(new THREE.Vector3(x, h, z));
    }
    // Prefer the side facing the default camera (+z, +x), away from other buildings' piles.
    const used = [...this.spots.values()].filter((v): v is THREE.Vector3 => !!v);
    const free = cands.filter((c) => used.every((u) => Math.hypot(u.x - c.x, u.z - c.z) > 3.5));
    const pool = free.length ? free : cands;
    pool.sort((a, b2) => b2.z + b2.x * 0.5 - (a.z + a.x * 0.5));
    const spot = pool[0] ?? null;
    this.spots.set(b, spot);
    return spot ? spot.clone() : null;
  }

  private buildMeshes() {
    const byModel = new Map<string, Item[]>();
    for (const it of this.items) {
      if (!byModel.has(it.model)) byModel.set(it.model, []);
      byModel.get(it.model)!.push(it);
    }
    const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    for (const [model, list] of byModel) {
      const meshes: THREE.InstancedMesh[] = [];
      if (model === 'lamp' || model === 'buoy') {
        const body = new THREE.InstancedMesh(this.assets.merged(model as ModelName, { skip: ['light'] }), vc, list.length);
        const light = new THREE.InstancedMesh(this.assets.merged(model as ModelName, { only: ['light'] }), this.lampLight, list.length);
        meshes.push(body, light);
      } else if (model === 'rubble') {
        meshes.push(new THREE.InstancedMesh(this.assets.merged('rubble', { colors: { rubble: 0x9a9ea3, plank: 0x8a6a48 } }), vc, list.length));
      } else meshes.push(new THREE.InstancedMesh(this.assets.merged(model as ModelName), vc, list.length));
      list.forEach((it, i) => (it.slot = i));
      for (const m of meshes) {
        m.castShadow = model !== 'buoy';
        m.receiveShadow = true;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(m);
      }
      this.meshes.set(model, meshes);
      for (const it of list) this.write(it);
      for (const m of meshes) m.computeBoundingSphere();
      // Bounding spheres from the full-size layout, then write the real (hidden) scales.
      for (const it of list) {
        if (it.at >= 0 && it.at < 2) it.cur = 0;
        this.write(it);
      }
    }
  }

  private write(it: Item, wob = 0, bob = 0) {
    const s = it.scale * it.cur;
    tmpQ.setFromAxisAngle(UP, it.rot + wob);
    tmpV.copy(it.pos);
    tmpV.y += bob;
    tmpM.compose(tmpV, tmpQ, new THREE.Vector3(s, s * (it.cur < 1 ? 0.6 + 0.4 * it.cur : 1), s));
    for (const m of this.meshes.get(it.model)!) {
      m.setMatrixAt(it.slot, tmpM);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /** life[d] 0..1 for each district; b = active building index. */
  update(dt: number, time: number, life: number[], b: number, night: number) {
    this.flagU.uTime.value = time;
    for (const it of this.items) {
      let want: number;
      if (it.at === -1) want = 1;
      else if (it.b != null) want = b > it.b ? 0 : 1;
      else if (it.at >= 2) want = life[it.district] >= it.at - 2 ? 0 : 1;
      else want = life[it.district] >= it.at ? 1 : 0;
      const bobbing = it.model === 'buoy';
      if (want !== it.cur || bobbing) {
        if (want > it.cur) it.cur = Math.min(1, it.cur + dt * 2.2);
        else if (want < it.cur) it.cur = Math.max(0, it.cur - dt * 1.6);
        // Overshoot pop while growing.
        const pop = want === 1 && it.cur < 1 ? Math.sin(it.cur * Math.PI) * 0.25 : 0;
        const saved = it.cur;
        it.cur = Math.min(1.25, it.cur + pop);
        this.write(it, bobbing ? Math.sin(time * 0.8 + it.pos.x) * 0.15 : 0, bobbing ? Math.sin(time * 1.6 + it.pos.z) * 0.12 : 0);
        it.cur = saved;
      }
    }
    this.lampLight.emissiveIntensity = 0.1 + night * 2.4;

    // Flags rise when their building is done.
    for (const f of this.flags) {
      const want = b > f.b ? 1 : 0;
      f.raise += (want - f.raise) * Math.min(1, dt * 2.5);
      const s = f.raise < 0.01 ? 0 : 1;
      f.pole.scale.set(s, Math.max(0.001, f.raise), s);
    }

    // Smoke.
    const done = this.smokeSrc.filter((s) => b > s.b);
    if (done.length) {
      const P = this.smoke.geometry.attributes.position as THREE.BufferAttribute;
      const S = this.smoke.geometry.attributes.aSize as THREE.BufferAttribute;
      const A = this.smoke.geometry.attributes.aAlpha as THREE.BufferAttribute;
      this.built += dt;
      this.smokeP.forEach((p, i) => {
        p.t += dt;
        if (p.t >= p.life) {
          const src = done[Math.floor(Math.random() * done.length)];
          p.src.copy(src.p);
          p.t = -Math.random() * 2;
          p.life = 3 + Math.random() * 1.5;
          p.v.set(0.35 + Math.random() * 0.2, 1.1 + Math.random() * 0.4, 0.15 + Math.random() * 0.2);
        }
        const t = Math.max(0, p.t);
        const f = t / p.life;
        P.setXYZ(i, p.src.x + p.v.x * t + Math.sin(t * 2 + i) * 0.1, p.src.y + p.v.y * t, p.src.z + p.v.z * t);
        S.setX(i, p.t < 0 ? 0 : 0.8 + f * 2.4);
        A.setX(i, p.t < 0 ? 0 : (1 - f) * Math.min(1, f * 6) * 0.65);
      });
      P.needsUpdate = S.needsUpdate = A.needsUpdate = true;
    }

    // The lighthouse.
    const on = this.lit;
    this.beam.visible = on > 0.01;
    this.beamMat.uniforms.uOn.value = on;
    this.beam.rotation.y = time * 0.9;
    this.glow.scale.setScalar(0.01 + on * (7 + Math.sin(time * 3) * 0.4));
    this.lhLight.intensity = on * 120;
  }
}

/** Round soft points with per-point size and alpha. */
export function softPoints(color: number, additive = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uScale: { value: 300 } },
    vertexShader: `attribute float aSize; attribute float aAlpha; varying float vA;
      attribute vec3 aColor; varying vec3 vC; uniform float uScale;
      void main(){ vA = aAlpha; vC = aColor; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying vec3 vC;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float a = smoothstep(0.5, 0.15, r) * vA;
        vec3 c = length(vC) > 0.0 ? vC : uColor; gl_FragColor = vec4(c, a); }`,
  });
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,240,200,0.6)');
  gr.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
