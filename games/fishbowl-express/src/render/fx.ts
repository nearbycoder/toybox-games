import * as THREE from 'three';

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  size: number;
}

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  life: number;
  color: THREE.Color;
}

const DROPS = 220;
const BITS = 220;
const UP = new THREE.Vector3(0, 1, 0);
const CONFETTI = [0xe5483b, 0xffc93c, 0x3d8bfd, 0x7ac74f, 0xff8fb1, 0xff8a1f];

/** Water drops, splash rings and confetti. Pools, no per-frame allocation. */
export class Fx {
  readonly group = new THREE.Group();
  private drops: Drop[] = [];
  private bits: Bit[] = [];
  private dropMesh: THREE.InstancedMesh;
  private bitMesh: THREE.InstancedMesh;
  private rings: { mesh: THREE.Mesh; life: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.7, 1, 32);
  private ringMat = new THREE.MeshBasicMaterial({ color: 0xd8f1ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
  private puddles: { mesh: THREE.Mesh; t: number }[] = [];
  private puddleGeo = new THREE.CircleGeometry(1, 28);
  private puddleMat = new THREE.MeshStandardMaterial({ color: 0x8fd6ff, emissive: 0x2f8fd0, emissiveIntensity: 0.25, roughness: 0.05, transparent: true, opacity: 0.6, depthWrite: false });
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private dir = new THREE.Vector3();
  floorAt: (x: number) => number | null = () => null;

  constructor() {
    const dg = new THREE.SphereGeometry(1, 8, 6);
    // Clear, bright water rather than opaque blue beads: pale
    // tint, see-through, a little self-lit so it reads against any backdrop,
    // and stretched along its flight (update()).
    const dm = new THREE.MeshStandardMaterial({ color: 0x9fe0ff, emissive: 0x2f8fd0, emissiveIntensity: 0.35, roughness: 0.05, transparent: true, opacity: 0.62, depthWrite: false });
    this.dropMesh = new THREE.InstancedMesh(dg, dm, DROPS);
    this.dropMesh.count = 0;
    this.dropMesh.frustumCulled = false;
    const bg = new THREE.PlaneGeometry(0.22, 0.13);
    const bm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.bitMesh = new THREE.InstancedMesh(bg, bm, BITS);
    this.bitMesh.count = 0;
    this.bitMesh.frustumCulled = false;
    this.bitMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3), 3);
    this.group.add(this.dropMesh, this.bitMesh);
  }

  /** Drops flung from the bowl rim (vx, vy: bowl velocity). */
  spill(x: number, y: number, vx: number, vy: number, amount: number, dir: number) {
    const n = Math.min(12, 2 + Math.round(amount * 220));
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= DROPS) this.drops.shift();
      const side = dir || (Math.random() < 0.5 ? -1 : 1);
      this.drops.push({
        p: new THREE.Vector3(x + side * 0.4, y + 0.3, (Math.random() - 0.5) * 0.6),
        v: new THREE.Vector3(vx * 0.6 + side * (0.6 + Math.random() * 1.6), vy * 0.5 + 1.2 + Math.random() * 2.2, (Math.random() - 0.5) * 2),
        life: 1.4,
        size: 0.035 + Math.random() * 0.05,
      });
    }
  }

  /** Big comic splash. */
  splash(x: number, y: number, z = 0, power = 1) {
    const n = Math.round(46 * power);
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= DROPS) this.drops.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      this.drops.push({
        p: new THREE.Vector3(x, y, z),
        v: new THREE.Vector3(Math.cos(a) * sp * 0.7, 2.5 + Math.random() * 4.5, Math.sin(a) * sp * 0.5),
        life: 1.8,
        size: 0.04 + Math.random() * 0.07,
      });
    }
    this.ring(x, y + 0.02, z);
  }

  ring(x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(this.ringGeo, this.ringMat.clone());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.2);
    this.group.add(mesh);
    this.rings.push({ mesh, life: 0.9 });
  }

  /** A puddle that spreads where the fish lands and stays until the next run. */
  puddle(x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(this.puddleGeo, this.puddleMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(0.01, 0.01, 1);
    mesh.renderOrder = 1;
    this.group.add(mesh);
    this.puddles.push({ mesh, t: 0 });
  }

  confetti(x: number, y: number, count = 110) {
    for (let i = 0; i < count; i++) {
      if (this.bits.length >= BITS) this.bits.shift();
      const a = Math.random() * Math.PI * 2;
      this.bits.push({
        p: new THREE.Vector3(x + (Math.random() - 0.5) * 0.6, y, (Math.random() - 0.5) * 0.6),
        v: new THREE.Vector3(Math.cos(a) * (1.2 + Math.random() * 3.2), 4.5 + Math.random() * 5, Math.sin(a) * 1.8),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        life: 2.6,
        color: new THREE.Color(CONFETTI[i % CONFETTI.length]),
      });
    }
  }

  get busy() {
    return this.drops.length > 0 || this.bits.length > 0 || this.rings.length > 0;
  }

  update(dt: number) {
    let n = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.v.y -= 14 * dt;
      d.p.addScaledVector(d.v, dt);
      d.life -= dt;
      const fl = this.floorAt(d.p.x);
      if (fl != null && d.p.y < fl && d.v.y < 0 && d.p.y > fl - 0.4) {
        d.life = Math.min(d.life, 0.12);
        d.v.set(0, 0, 0);
        d.p.y = fl + 0.01;
      }
      if (d.life <= 0) {
        this.drops.splice(i, 1);
        continue;
      }
    }
    for (const d of this.drops) {
      const k = Math.min(1, d.life * 4);
      const sp = d.v.length();
      // Point the drop's long axis along its velocity: a streak when fast, a bead at rest.
      if (sp > 0.01) this.q.setFromUnitVectors(UP, this.dir.copy(d.v).divideScalar(sp));
      else this.q.identity();
      this.s.set(d.size * k, d.size * k * (1 + Math.min(1.6, sp * 0.16)), d.size * k);
      this.m.compose(d.p, this.q, this.s);
      this.dropMesh.setMatrixAt(n++, this.m);
    }
    this.dropMesh.count = n;
    this.dropMesh.instanceMatrix.needsUpdate = true;

    n = 0;
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.v.y -= 6 * dt;
      b.v.multiplyScalar(1 - 1.6 * dt);
      b.p.addScaledVector(b.v, dt);
      b.r.x += b.w.x * dt;
      b.r.y += b.w.y * dt;
      b.r.z += b.w.z * dt;
      b.life -= dt;
      if (b.life <= 0) this.bits.splice(i, 1);
    }
    for (const b of this.bits) {
      this.q.setFromEuler(b.r);
      this.s.setScalar(Math.min(1, b.life * 2));
      this.m.compose(b.p, this.q, this.s);
      this.bitMesh.setMatrixAt(n, this.m);
      this.bitMesh.setColorAt(n, b.color);
      n++;
    }
    this.bitMesh.count = n;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - r.life / 0.9;
      r.mesh.scale.setScalar(0.2 + k * 1.6);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      if (r.life <= 0) {
        r.mesh.removeFromParent();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }
    for (const p of this.puddles) {
      if (p.t >= 0.5) continue;
      p.t += dt;
      const k = Math.min(1, p.t / 0.5);
      const e = 1 - (1 - k) * (1 - k);
      p.mesh.scale.set(0.85 * e, 0.42 * e, 1);
    }
  }

  clear() {
    this.drops.length = 0;
    this.bits.length = 0;
    for (const r of this.rings) {
      r.mesh.removeFromParent();
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;
    for (const p of this.puddles) p.mesh.removeFromParent();
    this.puddles.length = 0;
    this.dropMesh.count = 0;
    this.bitMesh.count = 0;
  }
}
