import * as THREE from 'three';
import type { Assets, ModelName } from './assets';
import { PARTS, PHYS } from '../sim/parts';
import type { PartKind, Placed } from '../sim/types';
import type { Pose } from '../sim/run';

export const BRICK_COLORS = [0xe5483b, 0xffc93c, 0x3d8bfd, 0x7ac74f, 0xff8fb1];
export const FIXED_COLOR = 0xa9b3bd;
const WHEEL_Z = 0.74;
/** Inner radius of the water inside the bowl. */
const WATER_R = 0.5;
const WATER_BOTTOM = -0.44;
const WATER_TOP = 0.22;

const MODEL: Record<PartKind, ModelName> = {
  brick: 'brick',
  wheel: 'wheel',
  bigwheel: 'bigwheel',
  holder: 'holder',
  spring: 'spring',
  balloon: 'balloon_anchor',
  fan: 'fan',
};

export function partTint(p: Placed): Record<string, number> {
  const body = BRICK_COLORS[(p.c * 2 + p.r * 3) % BRICK_COLORS.length];
  switch (p.kind) {
    case 'brick':
      return { body };
    case 'holder':
      return { body: 0xff8a1f, trim: 0xfff8ec };
    case 'spring':
      return { body: 0x36b24a };
    case 'balloon':
      return { body: 0xffffff };
    case 'fan':
      return { body: 0x3d8bfd, blade: 0xfff8ec };
    default:
      return { tyre: 0x2b2f36, hub: 0xe9edf2 };
  }
}

/** Builds a visual for one part at its cell (grid frame), wheels excluded. */
export function partObject(assets: Assets, p: Placed): THREE.Object3D {
  const o = assets.clone(MODEL[p.kind], { tint: partTint(p) });
  o.position.set(p.c + 0.5, p.r + 0.5, 0);
  return o;
}

/** A wheel pair on an axle, centred on the axle. */
export function wheelPair(assets: Assets, p: Placed): THREE.Object3D {
  const g = new THREE.Group();
  const name = p.kind === 'bigwheel' ? 'bigwheel' : 'wheel';
  for (const z of [-WHEEL_Z, WHEEL_Z]) {
    const w = assets.clone(name, { tint: partTint(p) });
    w.position.z = z;
    g.add(w);
  }
  const axle = assets.clone('axle');
  g.add(axle);
  return g;
}

/**
 * The cart: chassis group in the grid's frame (so the physics pose maps
 * straight on), wheel pairs, the bowl with sloshing water and the goldfish.
 */
export class CartView {
  readonly group = new THREE.Group();
  readonly chassis = new THREE.Group();
  readonly wheels: THREE.Object3D[] = [];
  readonly bowl = new THREE.Group();
  readonly fish: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  private swim: THREE.AnimationAction | null = null;
  private flop: THREE.AnimationAction | null = null;
  private waterMat: THREE.MeshStandardMaterial;
  private surfaceMat: THREE.MeshStandardMaterial;
  private water: THREE.Mesh;
  private surface: THREE.Mesh;
  private clip = new THREE.Plane();
  private balloons: { obj: THREE.Object3D; string: THREE.Mesh; phase: number }[] = [];
  private props: THREE.Object3D[] = [];
  private springs: THREE.Object3D[] = [];
  private holderCell: { c: number; r: number } | null;
  private disposables: { dispose(): void }[] = [];
  private t = Math.random() * 10;
  fill = 1;
  psi = 0;
  fanOn = false;
  /** Fish is out of the bowl (leap / splash animations move it). */
  fishFree = false;

  constructor(
    private assets: Assets,
    readonly parts: Placed[],
  ) {
    this.group.add(this.chassis);
    const holder = parts.find((p) => p.kind === 'holder') ?? null;
    this.holderCell = holder ? { c: holder.c, r: holder.r } : null;
    for (const p of parts) {
      if (PARTS[p.kind].wheelR) {
        const w = wheelPair(assets, p);
        w.position.set(p.c + 0.5, p.r + 0.5, 0);
        this.group.add(w);
        this.wheels.push(w);
        continue;
      }
      const o = partObject(assets, p);
      this.chassis.add(o);
      if (p.kind === 'holder' && parts.some((q) => q.kind === 'spring' && q.c === p.c && q.r === p.r - 1)) o.userData.holder = true;
      if (p.kind === 'fan') o.traverse((x) => x.name === 'prop' && this.props.push(x));
      if (p.kind === 'spring') this.springs.push(o);
      if (p.kind === 'balloon') {
        const b = assets.clone('balloon', { tint: { balloon: [0xff5a5f, 0xffc93c, 0xff8fb1, 0x3d8bfd][(p.c + p.r) % 4] } });
        b.position.set(p.c + 0.5, p.r + 1.15, 0);
        const sg = new THREE.CylinderGeometry(0.012, 0.012, 1, 4);
        sg.translate(0, 0.5, 0);
        const sm = new THREE.MeshBasicMaterial({ color: 0xf5f5f5 });
        this.disposables.push(sg, sm);
        const s = new THREE.Mesh(sg, sm);
        s.position.set(p.c + 0.5, p.r + 0.8, 0);
        this.chassis.add(b, s);
        this.balloons.push({ obj: b, string: s, phase: Math.random() * 6 });
      }
    }

    // Bowl, water, fish.
    const glass = assets.clone('bowl', { shadow: false });
    this.bowl.add(glass);
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x47b4f2,
      roughness: 0.1,
      transparent: true,
      opacity: 0.62,
      clippingPlanes: [this.clip],
      depthWrite: false,
    });
    this.surfaceMat = new THREE.MeshStandardMaterial({ color: 0x8fd6ff, roughness: 0.05, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
    const wg = new THREE.SphereGeometry(WATER_R, 28, 18);
    const sg = new THREE.CircleGeometry(1, 28);
    this.disposables.push(this.waterMat, this.surfaceMat, wg, sg);
    this.water = new THREE.Mesh(wg, this.waterMat);
    this.water.renderOrder = 2;
    this.surface = new THREE.Mesh(sg, this.surfaceMat);
    this.surface.renderOrder = 3;
    this.fish = assets.clone('goldfish', { shadow: false });
    this.fish.scale.setScalar(0.95);
    this.fish.rotation.y = -0.35;
    this.bowl.add(this.fish, this.water);
    this.group.add(this.surface);
    this.mixer = new THREE.AnimationMixer(this.fish);
    const clips = assets.clips.get('goldfish') ?? [];
    const swim = clips.find((c) => c.name === 'swim');
    const flop = clips.find((c) => c.name === 'flop');
    if (swim) {
      this.swim = this.mixer.clipAction(swim);
      this.swim.play();
    }
    if (flop) this.flop = this.mixer.clipAction(flop);
    if (this.holderCell) {
      this.chassis.add(this.bowl);
      this.bowl.position.set(this.holderCell.c + 0.5, this.holderCell.r + 0.5 + PHYS.bowlRise, 0);
    } else {
      this.bowl.visible = false;
      this.surface.visible = false;
    }
  }

  /** Build mode: everything at rest on the grid placed at `origin`. */
  placeStatic(origin: { x: number; y: number }) {
    this.chassis.position.set(origin.x, origin.y, 0);
    this.chassis.rotation.z = 0;
    for (let i = 0; i < this.wheels.length; i++) {
      const p = this.parts.filter((q) => PARTS[q.kind].wheelR)[i];
      this.wheels[i].position.set(origin.x + p.c + 0.5, origin.y + p.r + 0.5, 0);
      this.wheels[i].rotation.z = 0;
    }
    this.setSpring(0, 0);
  }

  setPose(ch: Pose, wheels: Pose[]) {
    this.chassis.position.set(ch.x, ch.y, 0);
    this.chassis.rotation.z = ch.a;
    for (let i = 0; i < this.wheels.length && i < wheels.length; i++) {
      this.wheels[i].position.set(wheels[i].x, wheels[i].y, 0);
      this.wheels[i].rotation.z = wheels[i].a;
    }
  }

  /** Spring travel along the cart's up axis and sideways sway. */
  setSpring(up: number, side: number) {
    if (!this.holderCell || this.fishFree) return;
    this.bowl.position.set(this.holderCell.c + 0.5 + side, this.holderCell.r + 0.5 + PHYS.bowlRise + up, 0);
    for (const s of this.springs) s.scale.y = 1 + up * 1.6;
    // The holder rides on the spring.
    for (const o of this.chassis.children) {
      if (o.userData.holder) o.position.y = this.holderCell.r + 0.5 + up;
    }
  }

  setFlop(on: boolean) {
    if (!this.swim || !this.flop) return;
    if (on) {
      this.flop.reset().play();
      this.swim.stop();
    } else {
      this.swim.reset().play();
      this.flop.stop();
    }
  }

  bowlWorld(): { x: number; y: number; a: number } {
    const v = new THREE.Vector3();
    this.bowl.getWorldPosition(v);
    return { x: v.x, y: v.y, a: this.chassis.rotation.z };
  }

  update(dt: number) {
    this.t += dt;
    this.mixer.update(dt * (this.fishFree ? 1.4 : 1));
    for (const b of this.balloons) {
      const s = Math.sin(this.t * 1.7 + b.phase);
      b.obj.rotation.z = s * 0.08;
      b.obj.position.y = b.string.position.y + 0.35 + Math.sin(this.t * 2.1 + b.phase) * 0.03;
    }
    if (this.fanOn) for (const p of this.props) p.rotation.x += dt * 38;
    this.updateWater();
    if (!this.fishFree && this.holderCell) {
      // Swim lazily around the middle of the water.
      const lvl = THREE.MathUtils.lerp(WATER_BOTTOM, WATER_TOP, Math.max(0.15, this.fill));
      this.fish.position.set(Math.sin(this.t * 0.9) * 0.09, Math.min(0.02, lvl - 0.18) + Math.sin(this.t * 1.3) * 0.03, 0.05);
      this.fish.rotation.y = -0.35 + Math.sin(this.t * 0.9 + 1.2) * 0.5;
    }
  }

  private updateWater() {
    if (!this.holderCell || !this.bowl.visible) {
      this.surface.visible = false;
      return;
    }
    this.bowl.updateWorldMatrix(true, false);
    const c = new THREE.Vector3().setFromMatrixPosition(this.bowl.matrixWorld);
    const a = this.chassis.rotation.z;
    // Surface normal in the bowl frame is (-sin psi, cos psi); rotate by the cart angle.
    const ln = new THREE.Vector3(-Math.sin(this.psi), Math.cos(this.psi), 0);
    const n = ln.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), a);
    const fill = Math.max(0, Math.min(1, this.fill));
    // Level along the normal from the bowl centre; sloshing keeps the volume roughly.
    const L = THREE.MathUtils.lerp(WATER_BOTTOM, WATER_TOP, fill);
    this.clip.normal.copy(n).negate();
    this.clip.constant = L + n.dot(c);
    const r = Math.sqrt(Math.max(0, WATER_R * WATER_R - L * L)) * 0.98;
    this.surface.visible = fill > 0.01;
    this.water.visible = fill > 0.01;
    this.surface.position.copy(c).addScaledVector(n, L);
    this.surface.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.surface.scale.setScalar(Math.max(0.01, r));
  }

  /** Draw the fish after the tank's glass and water, so it keeps its colour in there. */
  fishOverWater() {
    this.fish.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const own = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => {
        const c = x.clone();
        c.transparent = true;
        this.disposables.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? own : own[0];
      m.renderOrder = 5;
    });
  }

  dispose() {
    this.group.removeFromParent();
    // The leap and splash finales move the fish into the scene.
    this.fish.removeFromParent();
    this.mixer.stopAllAction();
    // Each fish clone has its own skeleton, and each skeleton its own bone
    // texture on the GPU: free it, or every cart rebuild leaks one.
    this.fish.traverse((o) => {
      const sk = o as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh) sk.skeleton.dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
