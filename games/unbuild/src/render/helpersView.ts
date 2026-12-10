import * as THREE from 'three';
import type { Helper } from '../sim/game.ts';
import { AIR } from '../sim/grid.ts';
import type { SculptureView } from './sculptureView.ts';
import type { Assets } from './assets.ts';

/**
 * Helper robots: little hover-bots that drift from brick to brick and zap
 * them off. They live in the sculpture's model space and go to wherever the
 * game says each one is aiming next.
 */
interface Bot {
  obj: THREE.Group;
  prop: THREE.Object3D | null;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  beam: THREE.Mesh;
  beamT: number;
  beamTo: THREE.Vector3;
  phase: number;
  arrived: boolean;
}

const BOT_SCALE = 1.5;
/** Points around a robot that must be open air (in robot radii). */
const PROBES: [number, number, number][] = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]];

export class HelpersView {
  readonly group = new THREE.Group();
  private bots: Bot[] = [];
  private beamMat = new THREE.MeshBasicMaterial({ color: 0x7ffff0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  private beamGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 6, 1, true);
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private assets: Assets;
  /** Height bots idle at (model space), kept fresh by the session. */
  idleY = 10;

  constructor(assets: Assets) {
    this.assets = assets;
    this.beamGeo.translate(0, 0.5, 0);
    this.beamGeo.rotateX(Math.PI / 2);
  }

  /** Robots grow with the sculpture so they stay visible on the big ones. */
  size = 1;

  get count(): number {
    return this.bots.length;
  }

  /** Make `n` bots; new ones fly in from above `from` (model space). */
  sync(n: number, from: THREE.Vector3) {
    while (this.bots.length < n) {
      const { obj: model } = this.assets.clone('robot');
      model.scale.setScalar(BOT_SCALE);
      let prop: THREE.Object3D | null = null;
      model.traverse((o) => {
        if (o.name === 'propeller') prop = o;
      });
      // Spin the propeller about its own centre: wrap it in a pivot.
      if (prop) {
        const p = prop as THREE.Object3D;
        const box = new THREE.Box3().setFromObject(p);
        const c = box.getCenter(new THREE.Vector3());
        const parent = p.parent!;
        parent.worldToLocal(c);
        const pivot = new THREE.Group();
        pivot.position.copy(c);
        parent.add(pivot);
        pivot.attach(p);
        prop = pivot;
      }
      const obj = new THREE.Group();
      obj.add(model);
      const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      beam.visible = false;
      this.group.add(obj, beam);
      const pos = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 14 + Math.random() * 4, (Math.random() - 0.5) * 6));
      obj.position.copy(pos);
      this.bots.push({ obj, prop, pos, vel: new THREE.Vector3(), beam, beamT: 0, beamTo: new THREE.Vector3(), phase: Math.random() * 10, arrived: false });
    }
  }

  clear() {
    for (const b of this.bots) {
      this.group.remove(b.obj, b.beam);
    }
    this.bots = [];
  }

  /** A bot zapped the brick at `at` (model space). */
  zap(i: number, at: THREE.Vector3) {
    const b = this.bots[i];
    if (!b) return;
    b.beamT = 0.14;
    b.beamTo.copy(at);
  }

  /** Hover point next to a target brick: out of its open face, a little up. */
  private hover(view: SculptureView, h: Helper, out: THREE.Vector3): THREE.Vector3 {
    if (h.target < 0) return out.set(0, this.idleY + 2, 0);
    const g = view.grid;
    const [fx, fy, fz] = g.faceOf(h.target);
    const [i, j, k] = g.xyz(h.target);
    const [ox, oy, oz] = view.data.origin;
    const dir = this.tmp2.set(fx - (i + 0.5), fy - (j + 0.5), fz - (k + 0.5)).normalize();
    if (dir.lengthSq() < 0.1) dir.set(0, 1, 0);
    out.set(ox + i + 0.5, oy + j + 0.5, oz + k + 0.5).addScaledVector(dir, 2.6 * this.size);
    out.y += 0.9 * this.size;
    // Never park inside the sculpture: step out until the robot's spot is open air.
    const r = 0.8 * this.size;
    for (let step = 0; step < 12; step++) {
      let solid = false;
      for (const [dx, dy, dz] of PROBES) {
        const c = g.id(Math.floor(out.x - ox + dx * r), Math.floor(out.y - oy + dy * r), Math.floor(out.z - oz + dz * r));
        if (c >= 0 && g.kind[c] !== AIR) {
          solid = true;
          break;
        }
      }
      if (!solid) break;
      out.addScaledVector(dir, 1).y += 0.35;
    }
    return out;
  }

  update(dt: number, helpers: Helper[], view: SculptureView, camWorld: THREE.Vector3, playing: boolean) {
    const camLocal = view.group.worldToLocal(this.tmp.copy(camWorld)).clone();
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      const h = helpers[i];
      b.phase += dt;
      const want = new THREE.Vector3();
      if (h && playing) this.hover(view, h, want);
      else want.set(Math.cos(b.phase * 0.5 + i) * (view.radius + 2), this.idleY + 3 + Math.sin(i), Math.sin(b.phase * 0.5 + i) * (view.radius + 2));
      // Springy chase: fast but never teleporting.
      const acc = want.sub(b.pos).multiplyScalar(26).addScaledVector(b.vel, -8.5);
      b.vel.addScaledVector(acc, dt);
      b.pos.addScaledVector(b.vel, dt);
      b.obj.position.copy(b.pos);
      b.obj.scale.setScalar(this.size);
      b.obj.position.y += Math.sin(b.phase * 3.1 + i) * 0.18;
      // Face the brick it is working on (or the camera when idle), tilt with speed.
      const look = b.beamT > 0 ? b.beamTo : h && h.target >= 0 && playing ? view.cellLocal(h.target, new THREE.Vector3()) : camLocal;
      const yaw = Math.atan2(look.x - b.pos.x, look.z - b.pos.z);
      b.obj.rotation.set(THREE.MathUtils.clamp(b.vel.z * 0.03, -0.4, 0.4), yaw, THREE.MathUtils.clamp(-b.vel.x * 0.03, -0.4, 0.4), 'YXZ');
      if (b.prop) b.prop.rotation.y += dt * 28;
      // Beam.
      if (b.beamT > 0) {
        b.beamT -= dt;
        const from = this.tmp2.copy(b.obj.position);
        const len = from.distanceTo(b.beamTo);
        b.beam.visible = true;
        b.beam.position.copy(from);
        b.beam.lookAt(this.tmp.copy(b.beamTo).applyMatrix4(view.group.matrixWorld));
        b.beam.scale.set(1 + b.beamT * 6, 1 + b.beamT * 6, len);
        (b.beam.material as THREE.MeshBasicMaterial).opacity = 0.9;
      } else b.beam.visible = false;
    }
  }
}
