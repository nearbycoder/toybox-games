import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Grid, SculptureData } from '../sim/grid.ts';
import { brickColour } from './palette.ts';

/**
 * A unit cube with bevelled edges and corners (44 triangles). Bricks fill their
 * whole cell so neighbours touch: no see-through slits between them, and the
 * bevels still draw the seams.
 */
function bevelCube(c: number): THREE.BufferGeometry {
  const h = 0.5;
  const e = h - c;
  const tris: number[] = [];
  const P = (a: number, va: number, b: number, vb: number, t: number, vt: number) => {
    const v = [0, 0, 0];
    v[a] = va;
    v[b] = vb;
    v[t] = vt;
    return v;
  };
  const tri = (p: number[], q: number[], r: number[]) => {
    // Wind every triangle to face outward.
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
    const vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = p[0] + q[0] + r[0], cy = p[1] + q[1] + r[1], cz = p[2] + q[2] + r[2];
    if (nx * cx + ny * cy + nz * cz < 0) tris.push(...p, ...r, ...q);
    else tris.push(...p, ...q, ...r);
  };
  const quad = (a: number[], b: number[], cc: number[], d: number[]) => {
    tri(a, b, cc);
    tri(a, cc, d);
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const t = (a + 2) % 3;
    for (const sa of [-1, 1]) {
      // Face.
      quad(P(a, sa * h, b, -e, t, -e), P(a, sa * h, b, e, t, -e), P(a, sa * h, b, e, t, e), P(a, sa * h, b, -e, t, e));
      // Edge bevels between face a and face b.
      for (const sb of [-1, 1]) quad(P(a, sa * h, b, sb * e, t, -e), P(a, sa * e, b, sb * h, t, -e), P(a, sa * e, b, sb * h, t, e), P(a, sa * h, b, sb * e, t, e));
    }
  }
  // Corners.
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) tri([sx * h, sy * e, sz * e], [sx * e, sy * h, sz * e], [sx * e, sy * e, sz * h]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  g.computeVertexNormals();
  return g;
}

/** One 1x1 brick: a bevelled cube filling its cell, plus a stud. */
export function brickGeometry(lowPoly = false): THREE.BufferGeometry {
  const box = bevelCube(0.065);
  const stud = new THREE.CylinderGeometry(0.28, 0.28, 0.2, lowPoly ? 6 : 10, 1, false);
  stud.translate(0, 0.5 + 0.1, 0);
  stud.deleteAttribute('uv');
  const g = mergeGeometries([box, stud.toNonIndexed()])!;
  g.computeBoundingSphere();
  return g;
}

/** A soft round glow texture for sprites. */
export function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,240,200,0.65)');
  grad.addColorStop(0.6, 'rgba(255,220,150,0.18)');
  grad.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The sculpture on its turntable. Only bricks touching open air are drawn
 * (one instanced mesh), so a 20,000-brick sculpture costs a few thousand
 * instances. Freed slots are reused, so each change uploads a few bytes.
 */
export class SculptureView {
  readonly group = new THREE.Group();
  readonly table: THREE.Group;
  readonly bricks: THREE.InstancedMesh;
  readonly coreHolder = new THREE.Group();
  readonly glow: THREE.Sprite;
  grid: Grid;
  data: SculptureData;
  /** Turntable top radius. */
  radius = 10;
  private slotOf: Int32Array;
  private cellOf: Int32Array;
  private free: number[] = [];
  private hw = 0;
  private dirtyLo = Infinity;
  private dirtyHi = -1;
  private colours: THREE.Color[] = [];
  private m = new THREE.Matrix4();
  private uniforms = { uBuild: { value: 99 }, uShake: { value: 0 }, uTime: { value: 0 } };
  /** Seconds since the build-in started (bricks drop into place, layer by layer). */
  buildT = 99;
  readonly buildDur: number;

  constructor(grid: Grid, data: SculptureData, lowPoly: boolean, glowTex: THREE.Texture) {
    this.grid = grid;
    this.data = data;
    this.colours = data.palette.map((p) => new THREE.Color(brickColour(p)));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.0 });
    const u = this.uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uBuild; uniform float uShake; uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  float yb = instanceMatrix[3][1];
  float hb = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  float tb = clamp((uBuild - yb * 0.045 - hb * 0.25) / 0.55, 0.0, 1.0);
  float fall = 1.0 - tb;
  transformed.y += fall * fall * 26.0;
  transformed *= mix(0.6, 1.0, tb);
  transformed.x += uShake * sin(uTime * 41.0 + hb * 30.0) * 0.12;
  transformed.y += uShake * sin(uTime * 37.0 + hb * 17.0) * 0.08;
#endif`,
        );
    };
    mat.customProgramCacheKey = () => 'unbuild-bricks';
    const cap = Math.max(256, grid.total + 16);
    this.bricks = new THREE.InstancedMesh(brickGeometry(lowPoly), mat, cap);
    this.bricks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bricks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.bricks.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.bricks.count = 0;
    this.bricks.frustumCulled = false;
    this.bricks.castShadow = true;
    this.bricks.receiveShadow = true;
    this.slotOf = new Int32Array(grid.N).fill(-1);
    this.cellOf = new Int32Array(cap).fill(-1);
    this.group.add(this.bricks);

    // Turntable: a wooden disc under the sculpture, its top at y = 0.
    const [X, , Z] = data.dims;
    const [ox, , oz] = data.origin;
    let maxR = 0;
    for (const c of [ox, ox + X]) for (const d of [oz, oz + Z]) maxR = Math.max(maxR, Math.hypot(c, d));
    this.radius = Math.min(maxR, Math.max(X, Z) * 0.62) + 1.2;
    this.table = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xc98b55, roughness: 0.62 });
    const top = new THREE.MeshStandardMaterial({ color: 0xe3b27a, roughness: 0.55 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(this.radius, this.radius * 1.02, 1.3, 64), [wood, top, wood]);
    disc.position.y = -0.65;
    disc.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(this.radius, 0.16, 8, 72), new THREE.MeshStandardMaterial({ color: 0xa86b3c, roughness: 0.5 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.02;
    this.table.add(disc, rim);
    this.group.add(this.table);

    // The core sits inside, in model coordinates (the bricks hide it).
    this.group.add(this.coreHolder);
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: 0xffe2a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 });
    this.glow = new THREE.Sprite(sm);
    const [cx, cy, cz] = data.core.centre;
    const s = Math.max(...data.core.size) * 2.4;
    this.glow.scale.set(s, s, 1);
    this.glow.position.set(cx, cy, cz);
    this.group.add(this.glow);

    grid.onExpose = (cell, on) => (on ? this.addCell(cell) : this.removeCell(cell));
    for (let q = 0; q < grid.exposedCount; q++) this.addCell(grid.exposedList[q]);
    this.flush();
    this.buildDur = (data.dims[1] * 0.045 + 0.25 + 0.55) * 1.0;
  }

  /** Model-space centre of a cell. */
  cellLocal(cell: number, out: THREE.Vector3): THREE.Vector3 {
    const [i, j, k] = this.grid.xyz(cell);
    const [ox, oy, oz] = this.data.origin;
    return out.set(ox + i + 0.5, oy + j + 0.5, oz + k + 0.5);
  }

  /** World-space centre of a cell (follows the turntable). */
  cellWorld(cell: number, out: THREE.Vector3): THREE.Vector3 {
    return this.cellLocal(cell, out).applyMatrix4(this.group.matrixWorld);
  }

  /** World point -> grid space (cells are unit cubes from 0). */
  worldToGrid(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(p);
    this.group.worldToLocal(out);
    const [ox, oy, oz] = this.data.origin;
    return out.set(out.x - ox, out.y - oy, out.z - oz);
  }

  gridToWorld(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const [ox, oy, oz] = this.data.origin;
    return out.set(x + ox, y + oy, z + oz).applyMatrix4(this.group.matrixWorld);
  }

  private addCell(cell: number) {
    if (this.slotOf[cell] >= 0) return;
    const slot = this.free.length ? this.free.pop()! : this.hw++;
    this.slotOf[cell] = slot;
    this.cellOf[slot] = cell;
    const v = this.cellLocal(cell, new THREE.Vector3());
    this.m.makeTranslation(v.x, v.y, v.z);
    this.bricks.setMatrixAt(slot, this.m);
    this.bricks.setColorAt(slot, this.colours[this.grid.colour[cell]] ?? this.colours[0]);
    this.dirty(slot);
  }

  private removeCell(cell: number) {
    const slot = this.slotOf[cell];
    if (slot < 0) return;
    this.slotOf[cell] = -1;
    this.cellOf[slot] = -1;
    this.m.makeScale(0, 0, 0);
    this.bricks.setMatrixAt(slot, this.m);
    this.free.push(slot);
    this.dirty(slot);
  }

  private dirty(slot: number) {
    if (slot < this.dirtyLo) this.dirtyLo = slot;
    if (slot > this.dirtyHi) this.dirtyHi = slot;
  }

  /** Upload changed instances (one contiguous range per frame). */
  flush() {
    this.bricks.count = this.hw;
    if (this.dirtyHi < 0) return;
    const lo = this.dirtyLo;
    const n = this.dirtyHi - lo + 1;
    const im = this.bricks.instanceMatrix;
    im.clearUpdateRanges();
    im.addUpdateRange(lo * 16, n * 16);
    im.needsUpdate = true;
    const ic = this.bricks.instanceColor!;
    ic.clearUpdateRanges();
    ic.addUpdateRange(lo * 3, n * 3);
    ic.needsUpdate = true;
    this.dirtyLo = Infinity;
    this.dirtyHi = -1;
  }

  colourOf(colour: number): THREE.Color {
    return this.colours[colour] ?? this.colours[0];
  }

  /**
   * Extent of what is still standing: radius from the turntable axis and
   * the height range (model space). Computed from the exposed bricks.
   */
  bounds(): { r: number; y0: number; y1: number } {
    const g = this.grid;
    if (!g.exposedCount) {
      const [, cy] = this.data.core.centre;
      return { r: 3, y0: 0, y1: cy + 3 };
    }
    let r2 = 0;
    let y0 = Infinity;
    let y1 = -Infinity;
    const v = new THREE.Vector3();
    for (let q = 0; q < g.exposedCount; q++) {
      this.cellLocal(g.exposedList[q], v);
      const d = v.x * v.x + v.z * v.z;
      if (d > r2) r2 = d;
      if (v.y < y0) y0 = v.y;
      if (v.y > y1) y1 = v.y;
    }
    return { r: Math.sqrt(r2) + 0.8, y0: y0 - 0.5, y1: y1 + 0.6 };
  }

  update(dt: number, shake: number) {
    this.buildT += dt;
    this.uniforms.uBuild.value = this.buildT;
    this.uniforms.uTime.value += dt;
    this.uniforms.uShake.value = shake;
    this.flush();
  }

  startBuild() {
    this.buildT = 0;
  }

  get building(): boolean {
    return this.buildT < this.buildDur;
  }

  dispose() {
    this.grid.onExpose = null;
    this.bricks.geometry.dispose();
    (this.bricks.material as THREE.Material).dispose();
    this.bricks.dispose();
    this.group.removeFromParent();
  }
}
