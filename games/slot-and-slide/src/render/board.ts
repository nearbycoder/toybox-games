import * as THREE from 'three';
import { brickGeometry, arrowGeometry, type PieceGeo } from './geo.ts';
import type { Stage, Animator } from './stage.ts';
import { DIRS, coords, pathDirs, isOpen, inBounds, idx, type Puzzle, type V3 } from '../logic/puzzle.ts';
import { pieceColor, FRAME_COLOR, PLATE_COLOR } from './palette.ts';
import { Sparks } from './sparks.ts';

export type Pick = { kind: 'arrow'; dir: number } | { kind: 'ghost' } | { kind: 'piece'; k: number } | null;

interface PieceView {
  group: THREE.Group;
  body: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  edges: THREE.LineSegments;
  edgeMat: THREE.LineBasicMaterial;
  geo: PieceGeo;
  color: THREE.Color;
  centroid: THREE.Vector3;
  cells: V3[];
}

interface ArrowView {
  dir: number;
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  xmat: THREE.MeshBasicMaterial;
  hit: THREE.Mesh;
  stop: THREE.Mesh;
  base: THREE.Vector3;
  open: boolean;
  focus: number;
}

const ease = {
  inQuad: (t: number) => t * t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.9;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

function tween(stage: Stage, ms: number, step: (k: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let t = 0;
    const a: Animator = (dt) => {
      t = Math.min(1, t + (dt * 1000) / ms);
      step(t);
      if (t >= 1) {
        resolve();
        return false;
      }
      return true;
    };
    stage.add(a);
  });
}

/** The puzzle in 3D: frame, base plate, pieces, the selection ghost, path arrows and previews. */
export class Board {
  readonly root = new THREE.Group();
  private grid = new THREE.Group();
  puzzle: Puzzle | null = null;
  pieces: PieceView[] = [];
  private frame: THREE.Group | null = null;
  private plate: THREE.Group | null = null;
  private slots: THREE.LineSegments | null = null;
  private ghost: THREE.Group;
  private ghostFill: THREE.Mesh;
  private ghostX: THREE.Mesh;
  private ghostEdges: THREE.LineSegments;
  private ghostMat: THREE.MeshStandardMaterial;
  private ghostXMat: THREE.MeshBasicMaterial;
  private ghostEdgeMat: THREE.LineBasicMaterial;
  private arrows: ArrowView[] = [];
  private lane: THREE.InstancedMesh;
  private laneMat: THREE.MeshBasicMaterial;
  private laneBad: THREE.InstancedMesh;
  private entry: THREE.Mesh;
  private entryMat: THREE.MeshStandardMaterial;
  private sparks: Sparks;
  selected: number | null = null;
  focusDir: number | null = null;
  private placed = 0;
  private pulse: Animator | null = null;
  private time = 0;
  private flashes = new Map<number, number>();
  private raycaster = new THREE.Raycaster();
  private spin: Animator | null = null;

  constructor(readonly stage: Stage) {
    stage.scene.add(this.root);
    this.root.add(this.grid);

    this.ghostMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.32, depthWrite: false, roughness: 0.5 });
    this.ghostXMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.14, depthWrite: false, depthTest: false });
    this.ghostEdgeMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.95, depthTest: false });
    this.ghost = new THREE.Group();
    this.ghostFill = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostMat);
    this.ghostX = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostXMat);
    this.ghostEdges = new THREE.LineSegments(new THREE.BufferGeometry(), this.ghostEdgeMat);
    this.ghostX.renderOrder = 5;
    this.ghostEdges.renderOrder = 6;
    this.ghost.add(this.ghostFill, this.ghostX, this.ghostEdges);
    this.ghost.visible = false;
    this.grid.add(this.ghost);

    const arrowGeo = arrowGeometry();
    const hitGeo = new THREE.SphereGeometry(0.9, 12, 8);
    hitGeo.translate(0, 0, -0.7);
    const stopGeo = new THREE.TorusGeometry(0.34, 0.08, 8, 24);
    for (let d = 0; d < DIRS.length; d++) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05, transparent: true });
      const xmat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, depthTest: false, depthWrite: false });
      const m = new THREE.Mesh(arrowGeo, mat);
      m.castShadow = false;
      const x = new THREE.Mesh(arrowGeo, xmat);
      x.renderOrder = 7;
      const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.dir = d;
      const stop = new THREE.Mesh(stopGeo, new THREE.MeshBasicMaterial({ color: 0xe23b3b, depthTest: false, transparent: true }));
      stop.renderOrder = 8;
      stop.position.set(0, 0, -0.75);
      group.add(m, x, hit, stop);
      group.visible = false;
      this.grid.add(group);
      this.arrows.push({ dir: d, group, mat, xmat, hit, stop, base: new THREE.Vector3(), open: false, focus: 0 });
    }

    const box = new THREE.BoxGeometry(0.86, 0.86, 0.86);
    this.laneMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2, depthWrite: false });
    this.lane = new THREE.InstancedMesh(box, this.laneMat, 600);
    this.lane.count = 0;
    this.lane.renderOrder = 3;
    // Blocked cells get red-and-white hazard stripes, so they never read as a red piece.
    this.laneBad = new THREE.InstancedMesh(
      box,
      new THREE.MeshBasicMaterial({ map: hazardTexture(), transparent: true, opacity: 0.9, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
      600,
    );
    this.laneBad.count = 0;
    this.laneBad.renderOrder = 9;
    this.entryMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.5 });
    this.entry = new THREE.Mesh(new THREE.BufferGeometry(), this.entryMat);
    this.entry.renderOrder = 4;
    this.entry.visible = false;
    this.grid.add(this.lane, this.laneBad, this.entry);

    this.sparks = new Sparks(stage);
    this.grid.add(this.sparks.points);
  }

  // ---------- building ----------

  load(p: Puzzle, placed: number) {
    this.clear();
    this.puzzle = p;
    this.grid.position.set(-(p.sx - 1) / 2, 0.5, -(p.sz - 1) / 2);
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, 0, 0);

    // Base plate: a thin studded slab under the whole footprint, a cell wider all round.
    const plate = new THREE.Group();
    const pw = p.sx + 2;
    const pd = p.sz + 2;
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(pw, 0.32, pd),
      new THREE.MeshStandardMaterial({ color: PLATE_COLOR, roughness: 0.55 }),
    );
    slab.position.set((p.sx - 1) / 2, -0.5 - 0.16, (p.sz - 1) / 2);
    slab.receiveShadow = true;
    plate.add(slab);
    const studGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.15, 16);
    const studs = new THREE.InstancedMesh(studGeo, slab.material as THREE.Material, pw * pd);
    let n = 0;
    const mtx = new THREE.Matrix4();
    for (let x = -1; x <= p.sx; x++)
      for (let z = -1; z <= p.sz; z++) {
        mtx.makeTranslation(x, -0.5 + 0.075, z);
        studs.setMatrixAt(n++, mtx);
      }
    studs.receiveShadow = true;
    plate.add(studs);
    this.plate = plate;
    this.grid.add(plate);

    // Frame
    if (p.frame.length) {
      const cells = p.frame.map((c) => coords(p, c));
      const g = brickGeometry(cells, { inset: 0.012 });
      const frame = new THREE.Group();
      const mesh = new THREE.Mesh(g.body, new THREE.MeshStandardMaterial({ color: FRAME_COLOR, roughness: 0.6, transparent: true }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const edges = new THREE.LineSegments(g.edges, new THREE.LineBasicMaterial({ color: 0x3e4658, transparent: true, opacity: 0.55 }));
      frame.add(mesh, edges);
      this.frame = frame;
      this.grid.add(frame);
    }

    // Pieces
    const slotGeos: THREE.BufferGeometry[] = [];
    p.pieces.forEach((pc, k) => {
      const cells = pc.cells.map((c) => coords(p, c));
      const geo = brickGeometry(cells);
      const color = new THREE.Color(pieceColor(k, pc.key));
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: pc.key ? 0.28 : 0.38,
        metalness: pc.key ? 0.35 : 0.0,
        emissive: new THREE.Color(0x000000),
      });
      const body = new THREE.Mesh(geo.body, mat);
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData.piece = k;
      const edgeMat = new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(pc.key ? 0.5 : 0.45), transparent: true, opacity: 0.9 });
      const edges = new THREE.LineSegments(geo.edges, edgeMat);
      const group = new THREE.Group();
      group.add(body, edges);
      group.visible = false;
      const centroid = new THREE.Vector3();
      for (const c of cells) centroid.add(new THREE.Vector3(c[0], c[1], c[2]));
      centroid.divideScalar(cells.length);
      this.grid.add(group);
      this.pieces.push({ group, body, mat, edges, edgeMat, geo, color, centroid, cells });
      slotGeos.push(geo.edges);
    });
    // Faint outlines of every home not yet filled, like a blueprint.
    this.slots = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x2b3446, transparent: true, opacity: 0.16, depthWrite: false }));
    this.grid.add(this.slots);

    const center = new THREE.Vector3(0, p.sy / 2, 0);
    const half = new THREE.Vector3(p.sx / 2 + 0.85, p.sy / 2 + 0.6, p.sz / 2 + 0.85);
    this.stage.frameBox(center, half);
    this.setPlaced(placed);
  }

  /** Bumped on every clear, so stray timers from an old puzzle do nothing. */
  private gen = 0;

  clear() {
    this.gen++;
    this.select(null, 0);
    if (this.spin) this.stage.remove(this.spin);
    this.spin = null;
    for (const pv of this.pieces) {
      this.grid.remove(pv.group);
      pv.geo.body.dispose();
      pv.geo.edges.dispose();
      pv.mat.dispose();
      pv.edgeMat.dispose();
    }
    this.pieces = [];
    for (const g of [this.frame, this.plate, this.slots]) {
      if (!g) continue;
      this.grid.remove(g);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | undefined;
        mat?.dispose();
      });
    }
    this.frame = this.plate = this.slots = null;
    this.puzzle = null;
    this.flashes.clear();
  }

  /** Show placed pieces where they belong; hide the rest. */
  setPlaced(placed: number) {
    this.placed = placed;
    this.pieces.forEach((pv, k) => {
      pv.group.visible = (placed & (1 << k)) !== 0;
      pv.group.position.set(0, 0, 0);
      pv.group.scale.set(1, 1, 1);
      pv.mat.opacity = 1;
      pv.mat.transparent = false;
      pv.mat.emissive.setRGB(0, 0, 0);
    });
    this.updateSlots();
    this.stage.request();
  }

  private updateSlots() {
    if (!this.slots || !this.puzzle) return;
    const pos: number[] = [];
    this.pieces.forEach((pv, k) => {
      // With a piece in hand, only its own ghost marks a home: less clutter.
      if (this.placed & (1 << k) || this.selected != null) return;
      const a = pv.geo.edges.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) pos.push(a.getX(i), a.getY(i), a.getZ(i));
    });
    this.slots.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.slots.geometry = g;
  }

  // ---------- selection ----------

  select(k: number | null, placed: number) {
    this.placed = placed;
    this.selected = k;
    this.focusDir = null;
    this.clearLane();
    for (const a of this.arrows) a.group.visible = false;
    this.xray(k != null);
    if (k == null || !this.puzzle) {
      this.ghost.visible = false;
      if (this.pulse) this.stage.remove(this.pulse);
      this.pulse = null;
      this.updateSlots();
      this.stage.request();
      return;
    }
    const pv = this.pieces[k];
    this.ghostFill.geometry = pv.geo.body;
    this.ghostX.geometry = pv.geo.body;
    this.ghostEdges.geometry = pv.geo.edges;
    this.ghostMat.color.copy(pv.color);
    this.ghostMat.emissive.copy(pv.color).multiplyScalar(0.35);
    this.ghostXMat.color.copy(pv.color);
    this.ghostEdgeMat.color.copy(pv.color).lerp(new THREE.Color(0xffffff), 0.15);
    this.ghost.visible = true;
    this.layoutArrows(k);
    this.refreshArrows(placed);
    this.updateSlots();
    if (!this.pulse) {
      this.pulse = (dt) => {
        this.time += dt;
        const s = 0.5 + 0.5 * Math.sin(this.time * 4.2);
        this.ghostMat.opacity = 0.22 + 0.2 * s;
        this.ghostXMat.opacity = 0.1 + 0.1 * s;
        for (const a of this.arrows) {
          if (!a.group.visible) continue;
          const v = DIRS[a.dir].v;
          const target = this.focusDir === a.dir ? 1 : 0;
          a.focus += (target - a.focus) * Math.min(1, dt * 14);
          const bob = a.open ? 0.16 * (0.5 + 0.5 * Math.sin(this.time * 5.2)) : 0;
          a.group.position.set(a.base.x + v[0] * bob, a.base.y + v[1] * bob, a.base.z + v[2] * bob);
          a.group.scale.setScalar(1 + 0.22 * a.focus);
        }
        return true;
      };
      this.stage.add(this.pulse);
    }
    this.stage.request();
  }

  /** See through the frame while a piece is in hand. */
  private xray(on: boolean) {
    if (!this.frame) return;
    const m = (this.frame.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    const e = (this.frame.children[1] as THREE.LineSegments).material as THREE.LineBasicMaterial;
    m.opacity = on ? 0.5 : 1;
    m.depthWrite = !on;
    e.opacity = on ? 0.3 : 0.55;
    this.stage.request();
  }

  /** Where each path's arrow sits: just outside the grid, in line with the piece. */
  private layoutArrows(k: number) {
    const p = this.puzzle!;
    const pv = this.pieces[k];
    const dirs = pathDirs(p, k);
    for (const a of this.arrows) {
      a.group.visible = dirs.includes(a.dir);
      if (!a.group.visible) continue;
      const v = DIRS[a.dir].v;
      const pos = pv.centroid.clone();
      // Along the travel axis, put the tip just outside the grid on the entry side.
      const size = [p.sx, p.sy, p.sz];
      for (let ax = 0; ax < 3; ax++) {
        if (v[ax] === 0) continue;
        const coord = v[ax] > 0 ? -0.5 - 0.45 : size[ax] - 0.5 + 0.45 + (ax === 1 ? 0.2 : 0);
        if (ax === 0) pos.x = coord;
        if (ax === 1) pos.y = coord;
        if (ax === 2) pos.z = coord;
      }
      a.base.copy(pos);
      a.group.position.copy(pos);
      a.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(v[0], v[1], v[2]));
      a.focus = 0;
    }
  }

  /** Recolour arrows: open paths in the piece's colour, blocked ones grey with a red ring. */
  refreshArrows(placed: number) {
    this.placed = placed;
    const k = this.selected;
    if (k == null || !this.puzzle) return;
    const col = this.pieces[k].color;
    for (const a of this.arrows) {
      if (!a.group.visible) continue;
      a.open = isOpen(this.puzzle, k, a.dir, placed);
      if (a.open) {
        a.mat.color.copy(col);
        a.mat.emissive.copy(col).multiplyScalar(0.25);
        a.mat.opacity = 1;
        a.xmat.color.copy(col);
        a.xmat.opacity = 0.35;
      } else {
        a.mat.color.set(0x4b5466);
        a.mat.emissive.set(0x000000);
        a.mat.opacity = 0.92;
        a.xmat.color.set(0x4b5466);
        a.xmat.opacity = 0.4;
      }
      a.stop.visible = !a.open;
    }
    this.stage.request();
  }

  /** Paths the selected piece could take (the frame isn't in the way), with open state. */
  arrowDirs(): { dir: number; open: boolean }[] {
    return this.arrows.filter((a) => a.group.visible).map((a) => ({ dir: a.dir, open: a.open }));
  }

  /** Preview one path: the cells it sweeps, red where a piece is in the way. */
  setFocus(d: number | null) {
    this.focusDir = d;
    this.clearLane();
    const p = this.puzzle;
    const k = this.selected;
    if (d == null || k == null || !p) {
      this.stage.request();
      return;
    }
    const pv = this.pieces[k];
    const m = new THREE.Matrix4();
    let n = 0;
    let bad = 0;
    for (const c of p.sweep[k][d]) {
      const [x, y, z] = coords(p, c);
      m.makeTranslation(x, y, z);
      const o = p.occ[c];
      if (o >= 0 && this.placed & (1 << o)) this.laneBad.setMatrixAt(bad++, m);
      else this.lane.setMatrixAt(n++, m);
    }
    this.lane.count = n;
    this.laneBad.count = bad;
    this.lane.instanceMatrix.needsUpdate = true;
    this.laneBad.instanceMatrix.needsUpdate = true;
    this.laneMat.color.copy(pv.color).lerp(new THREE.Color(0xffffff), 0.35);
    this.lane.visible = true;
    this.laneBad.visible = bad > 0;
    // The piece waiting at the mouth of the path.
    const v = DIRS[d].v;
    const L = this.exitSteps(k, d);
    this.entry.geometry = pv.geo.body;
    this.entryMat.color.copy(pv.color);
    this.entry.position.set(-v[0] * L, -v[1] * L, -v[2] * L);
    this.entry.visible = true;
    for (const j of this.blockersNow(k, d)) this.flash(j, 0.5);
    this.stage.request();
  }

  private clearLane() {
    this.lane.count = 0;
    this.laneBad.count = 0;
    this.entry.visible = false;
  }

  private blockersNow(k: number, d: number): number[] {
    const p = this.puzzle!;
    const out: number[] = [];
    const m = p.blockers[k][d] & this.placed;
    for (let j = 0; j < p.pieces.length; j++) if (m & (1 << j)) out.push(j);
    return out;
  }

  /** Steps a piece travels from fully outside the grid to its home. */
  exitSteps(k: number, d: number): number {
    const p = this.puzzle!;
    const v = DIRS[d].v;
    const cells = p.pieces[k].cells.map((c) => coords(p, c));
    for (let s = 1; s < 40; s++) {
      if (cells.every(([x, y, z]) => !inBounds(p, x - v[0] * s, y - v[1] * s, z - v[2] * s))) return s + 0.35;
    }
    return 6;
  }

  /** Steps from home at which a blocked path first hits something (the piece stops one before). */
  private hitStep(k: number, d: number): number {
    const p = this.puzzle!;
    const v = DIRS[d].v;
    const cells = p.pieces[k].cells.map((c) => coords(p, c));
    let hit = 0;
    for (let s = 1; s < 40; s++) {
      let any = false;
      let inside = false;
      for (const [x, y, z] of cells) {
        const nx = x - v[0] * s;
        const ny = y - v[1] * s;
        const nz = z - v[2] * s;
        if (!inBounds(p, nx, ny, nz)) continue;
        inside = true;
        const o = p.occ[idx(p, nx, ny, nz)];
        if (o === -2 || (o >= 0 && o !== k && this.placed & (1 << o))) any = true;
      }
      if (any) hit = s;
      if (!inside) break;
    }
    return hit;
  }

  flash(k: number, secs = 0.6) {
    const pv = this.pieces[k];
    if (!pv) return;
    const was = this.flashes.has(k);
    this.flashes.set(k, secs);
    if (was) return;
    this.stage.add((dt) => {
      const left = (this.flashes.get(k) ?? 0) - dt;
      if (left <= 0 || !this.pieces[k]) {
        this.flashes.delete(k);
        pv.mat.emissive.setRGB(0, 0, 0);
        return false;
      }
      this.flashes.set(k, left);
      const s = 0.5 + 0.5 * Math.sin(left * 22);
      pv.mat.emissive.setRGB(0.55 * s, 0.03 * s, 0.02 * s);
      return true;
    });
  }

  // ---------- motion ----------

  /** Slide a piece in along a path and click it home. */
  async slideIn(k: number, d: number, opts: { fast?: boolean } = {}): Promise<void> {
    const pv = this.pieces[k];
    const v = new THREE.Vector3(...DIRS[d].v);
    const L = this.exitSteps(k, d);
    this.select(null, this.placed);
    pv.group.visible = true;
    pv.mat.opacity = 1;
    pv.group.position.copy(v).multiplyScalar(-L);
    const ms = opts.fast ? 160 : 230 + L * 22;
    const gen = this.gen;
    await tween(this.stage, ms, (t) => {
      const e = ease.inQuad(t);
      pv.group.position.copy(v).multiplyScalar(-L * (1 - e));
    });
    // Another puzzle loaded mid-slide (say, Play pressed during the title demo).
    if (gen !== this.gen) return;
    pv.group.position.set(0, 0, 0);
    this.placed |= 1 << k;
    this.updateSlots();
    this.squash(pv, v);
    this.burst(k, v);
  }

  /** A little squash along the travel axis as the piece seats. */
  private squash(pv: PieceView, v: THREE.Vector3) {
    const c = pv.centroid;
    void tween(this.stage, 200, (t) => {
      const s = Math.sin(t * Math.PI) * (1 - t * 0.4);
      const along = 1 - 0.07 * s;
      const across = 1 + 0.03 * s;
      pv.group.scale.set(v.x ? along : across, v.y ? along : across, v.z ? along : across);
      // Scale about the piece's own centre.
      pv.group.position.set(c.x * (1 - pv.group.scale.x), c.y * (1 - pv.group.scale.y), c.z * (1 - pv.group.scale.z));
      if (t >= 1) {
        pv.group.scale.set(1, 1, 1);
        pv.group.position.set(0, 0, 0);
      }
    });
  }

  /** Sparks off the leading face of the piece as it lands. */
  private burst(k: number, v: THREE.Vector3, n = 14) {
    const pv = this.pieces[k];
    const pts: THREE.Vector3[] = [];
    // Leading cells: those whose next cell along v isn't the piece's own.
    const own = new Set(pv.cells.map((c) => c.join(',')));
    for (const c of pv.cells) {
      const nx = [c[0] + v.x, c[1] + v.y, c[2] + v.z].join(',');
      if (!own.has(nx)) pts.push(new THREE.Vector3(c[0] + v.x * 0.5, c[1] + v.y * 0.5, c[2] + v.z * 0.5));
    }
    this.sparks.emit(pts, v, n, pv.color);
  }

  /** Slide back out the way it came (undo). */
  async slideOut(k: number, d: number): Promise<void> {
    const pv = this.pieces[k];
    const v = new THREE.Vector3(...DIRS[d].v);
    const L = this.exitSteps(k, d);
    this.placed &= ~(1 << k);
    pv.group.visible = true;
    pv.mat.transparent = true;
    const gen = this.gen;
    await tween(this.stage, 240 + L * 15, (t) => {
      const e = ease.inQuad(t);
      pv.group.position.copy(v).multiplyScalar(-L * e);
      pv.mat.opacity = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
    });
    if (gen !== this.gen) return;
    pv.group.visible = false;
    pv.group.position.set(0, 0, 0);
    pv.mat.opacity = 1;
    pv.mat.transparent = false;
    this.updateSlots();
  }

  /** Try a blocked path: slide in, hit the blocker, bounce back out. */
  async bump(k: number, d: number): Promise<void> {
    const pv = this.pieces[k];
    const v = new THREE.Vector3(...DIRS[d].v);
    const L = this.exitSteps(k, d);
    const hit = this.hitStep(k, d);
    const stopAt = hit + 1 - 0.08; // steps from home where it rests against the blocker
    const blockers = this.blockersNow(k, d);
    const sel = this.selected;
    this.select(null, this.placed);
    pv.group.visible = true;
    pv.group.position.copy(v).multiplyScalar(-L);
    const gen = this.gen;
    await tween(this.stage, 150 + Math.max(0, L - stopAt) * 40, (t) => {
      const e = ease.inQuad(t);
      pv.group.position.copy(v).multiplyScalar(-(L + (stopAt - L) * e));
    });
    if (gen !== this.gen) return;
    for (const j of blockers) this.flash(j, 0.7);
    this.shakeBlockers(blockers, v);
    await tween(this.stage, 320, (t) => {
      const back = Math.sin(t * Math.PI) * 0.28 * (1 - t);
      pv.group.position.copy(v).multiplyScalar(-(stopAt + back));
    });
    if (gen !== this.gen) return;
    pv.mat.transparent = true;
    await tween(this.stage, 260, (t) => {
      const e = ease.inQuad(t);
      pv.group.position.copy(v).multiplyScalar(-(stopAt + (L + 0.6 - stopAt) * e));
      pv.mat.opacity = 1 - e;
    });
    if (gen !== this.gen) return;
    pv.group.visible = false;
    pv.group.position.set(0, 0, 0);
    pv.mat.opacity = 1;
    pv.mat.transparent = false;
    if (sel != null) this.select(sel, this.placed);
  }

  private shakeBlockers(ks: number[], v: THREE.Vector3) {
    for (const j of ks) {
      const g = this.pieces[j].group;
      void tween(this.stage, 260, (t) => {
        const s = Math.sin(t * Math.PI * 5) * 0.05 * (1 - t);
        g.position.copy(v).multiplyScalar(s);
        if (t >= 1) g.position.set(0, 0, 0);
      });
    }
  }

  /**
   * The key is in: a wave of light runs out from it through every piece,
   * the frame sinks away and the finished block turns slowly.
   */
  async celebrate(onWave?: (i: number) => void): Promise<void> {
    const p = this.puzzle;
    if (!p) return;
    const key = this.pieces[p.keyIndex];
    // Order pieces by distance from the key.
    const order = this.pieces
      .map((pv, k) => ({ k, d: pv.centroid.distanceTo(key.centroid) }))
      .sort((a, b) => a.d - b.d)
      .map((o) => o.k);
    this.stage.add(this.shake(0.06, 260));
    const gen = this.gen;
    order.forEach((k, i) => {
      window.setTimeout(() => {
        const pv = this.pieces[k];
        if (!pv || gen !== this.gen) return;
        onWave?.(i);
        void tween(this.stage, 340, (t) => {
          const s = Math.sin(t * Math.PI);
          pv.mat.emissive.setRGB(0.55 * s, 0.5 * s, 0.4 * s);
          const sc = 1 + 0.06 * s;
          pv.group.scale.setScalar(sc);
          pv.group.position.copy(pv.centroid).multiplyScalar(1 - sc);
          if (t >= 1) {
            pv.mat.emissive.setRGB(0, 0, 0);
            pv.group.scale.setScalar(1);
            pv.group.position.set(0, 0, 0);
          }
        });
        this.sparks.emit([pv.centroid.clone()], new THREE.Vector3(0, 1, 0), 6, pv.color, 0.9);
      }, 90 + i * 85);
    });
    await new Promise((r) => setTimeout(r, 140 + order.length * 85 + 300));
    if (gen !== this.gen) return;
    // Frame and plate fade; the block rises and spins.
    const frameMat = this.frame ? ((this.frame.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial) : null;
    const frameEdge = this.frame ? ((this.frame.children[1] as THREE.LineSegments).material as THREE.LineBasicMaterial) : null;
    const pieceRoot = new THREE.Group();
    this.grid.add(pieceRoot);
    await tween(this.stage, 650, (t) => {
      const e = ease.inOut(t);
      if (frameMat) {
        frameMat.opacity = 1 - e * 0.88;
        frameMat.depthWrite = e < 0.5;
      }
      if (frameEdge) frameEdge.opacity = 0.55 * (1 - e);
      for (const pv of this.pieces) pv.group.position.y = 0.35 * e;
    });
    let ang = 0;
    this.spin = (dt) => {
      ang += dt * 0.55;
      this.root.rotation.y = Math.sin(ang) * 0.5;
      for (const pv of this.pieces) pv.group.position.y = 0.35 + Math.sin(ang * 1.7) * 0.05;
      return true;
    };
    this.stage.add(this.spin);
  }

  stopSpin() {
    if (this.spin) this.stage.remove(this.spin);
    this.spin = null;
    this.root.rotation.set(0, 0, 0);
  }

  private shake(amp: number, ms: number): Animator {
    let t = 0;
    const base = this.root.position.clone();
    return (dt) => {
      t += dt * 1000;
      const k = Math.max(0, 1 - t / ms);
      this.root.position.set(base.x + (Math.random() - 0.5) * amp * k, base.y + (Math.random() - 0.5) * amp * k, base.z);
      if (t >= ms) {
        this.root.position.copy(base);
        return false;
      }
      return true;
    };
  }

  // ---------- picking ----------

  private ndc(x: number, y: number): THREE.Vector2 {
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }

  pick(x: number, y: number): Pick {
    this.raycaster.setFromCamera(this.ndc(x, y), this.stage.camera);
    if (this.selected != null) {
      const hits = this.raycaster.intersectObjects(
        this.arrows.filter((a) => a.group.visible).map((a) => a.hit),
        false,
      );
      if (hits.length) return { kind: 'arrow', dir: hits[0].object.userData.dir as number };
      const g = this.raycaster.intersectObject(this.ghostFill, false);
      if (g.length) return { kind: 'ghost' };
    }
    const bodies = this.pieces.filter((pv) => pv.group.visible).map((pv) => pv.body);
    const hp = this.raycaster.intersectObjects(bodies, false);
    if (hp.length) return { kind: 'piece', k: hp[0].object.userData.piece as number };
    if (this.selected != null) {
      // A near miss on empty space still counts, so arrows are easy to hit on phones.
      let best: { dir: number; d: number } | null = null;
      for (const a of this.arrows) {
        if (!a.group.visible) continue;
        const sp = this.arrowScreen(a.dir);
        if (!sp) continue;
        const d = Math.hypot(sp.x - x, sp.y - y);
        if (d < 34 && (!best || d < best.d)) best = { dir: a.dir, d };
      }
      if (best) return { kind: 'arrow', dir: best.dir };
    }
    return null;
  }

  /** Screen-space direction (CSS px per cell) that each path moves the piece. */
  screenDirs(k: number): { dir: number; v: THREE.Vector2 }[] {
    const p = this.puzzle;
    if (!p) return [];
    const pv = this.pieces[k];
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    const toScreen = (w: THREE.Vector3) => {
      const s = w.clone().project(this.stage.camera);
      return new THREE.Vector2(((s.x + 1) / 2) * r.width, ((1 - s.y) / 2) * r.height);
    };
    this.grid.updateMatrixWorld();
    const c = pv.centroid.clone().applyMatrix4(this.grid.matrixWorld);
    const c0 = toScreen(c);
    return pathDirs(p, k).map((d) => {
      const v = DIRS[d].v;
      const c1 = toScreen(c.clone().add(new THREE.Vector3(v[0], v[1], v[2])));
      return { dir: d, v: c1.sub(c0) };
    });
  }

  /** Screen position of the selected piece's home, for UI hints. */
  screenOf(k: number): { x: number; y: number } | null {
    const pv = this.pieces[k];
    if (!pv) return null;
    this.grid.updateMatrixWorld();
    const s = pv.centroid.clone().applyMatrix4(this.grid.matrixWorld).project(this.stage.camera);
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((s.x + 1) / 2) * r.width, y: r.top + ((1 - s.y) / 2) * r.height };
  }

  arrowScreen(d: number): { x: number; y: number } | null {
    const a = this.arrows[d];
    if (!a.group.visible) return null;
    this.grid.updateMatrixWorld();
    const s = a.base.clone().add(new THREE.Vector3(...DIRS[d].v).multiplyScalar(-0.6)).applyMatrix4(this.grid.matrixWorld).project(this.stage.camera);
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((s.x + 1) / 2) * r.width, y: r.top + ((1 - s.y) / 2) * r.height };
  }
}

/** Diagonal red and white stripes for cells a path can't pass. */
function hazardTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#e8322b';
  for (let i = -64; i < 128; i += 22) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 11, 0);
    g.lineTo(i + 11 - 64, 64);
    g.lineTo(i - 64, 64);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = '#c21d17';
  g.lineWidth = 6;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
