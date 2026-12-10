// Shared effects: the bobbing hint arrow and a sparkle burst.

import * as THREE from 'three';

export class HintArrow {
  readonly obj = new THREE.Group();
  private t = 0;
  private base = new THREE.Vector3();
  private dir = new THREE.Vector3(0, -1, 0);

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffc233, toneMapped: false, depthTest: false, transparent: true });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 20), mat);
    cone.rotation.x = Math.PI;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 12), mat);
    stem.position.y = 0.3;
    const outline = new THREE.Mesh(
      new THREE.ConeGeometry(0.27, 0.48, 20),
      new THREE.MeshBasicMaterial({ color: 0x6a3d00, toneMapped: false, depthTest: false, transparent: true, opacity: 0.7 }),
    );
    outline.rotation.x = Math.PI;
    outline.position.y = 0.02;
    outline.renderOrder = 20;
    cone.renderOrder = 21;
    stem.renderOrder = 21;
    this.obj.add(outline, cone, stem);
    this.obj.visible = false;
  }

  /** Point at `p` from the side `dir` points away from (default: from above). */
  show(p: THREE.Vector3, dir = new THREE.Vector3(0, -1, 0)) {
    this.base.copy(p);
    this.dir.copy(dir).normalize();
    this.obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), this.dir);
    this.obj.visible = true;
    this.t = 0;
  }

  hide() {
    this.obj.visible = false;
  }

  update(dt: number) {
    if (!this.obj.visible) return;
    this.t += dt;
    const bob = 0.18 + Math.sin(this.t * 7) * 0.12;
    this.obj.position.copy(this.base).addScaledVector(this.dir, -bob - 0.2);
  }
}

/** A short burst of glittering points. */
export class Sparkles {
  readonly obj: THREE.Points;
  private vel: Float32Array;
  private life = 0;
  private n: number;

  constructor(n = 90, color = 0xffd36b) {
    this.n = n;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.vel = new Float32Array(n * 3);
    this.obj = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color, size: 0.16, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }),
    );
    this.obj.frustumCulled = false;
  }

  burst(at: THREE.Vector3, spread = 1) {
    const p = this.obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.n; i++) {
      p.setXYZ(i, at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.5) * spread * 0.5, at.z + (Math.random() - 0.5) * 0.4);
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 4;
      this.vel[i * 3] = Math.cos(a) * s;
      this.vel[i * 3 + 1] = Math.sin(a) * s * 0.8 + 3;
      this.vel[i * 3 + 2] = (Math.random() - 0.2) * 2;
    }
    p.needsUpdate = true;
    this.life = 1.4;
  }

  update(dt: number) {
    const m = this.obj.material as THREE.PointsMaterial;
    if (this.life <= 0) {
      m.opacity = 0;
      return;
    }
    this.life -= dt;
    m.opacity = Math.min(1, this.life * 1.5);
    const p = this.obj.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.n; i++) {
      this.vel[i * 3 + 1] -= 9 * dt;
      p.setXYZ(i, p.getX(i) + this.vel[i * 3] * dt, p.getY(i) + this.vel[i * 3 + 1] * dt, p.getZ(i) + this.vel[i * 3 + 2] * dt);
    }
    p.needsUpdate = true;
  }
}
