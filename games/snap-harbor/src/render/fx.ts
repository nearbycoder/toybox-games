import * as THREE from 'three';
import { softPoints } from './town';
import { palette } from './bricks';

// Particles: dust when bricks land, sparkles, flying bricks, confetti and fireworks.

interface P {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  life: number;
  size: number;
  c: THREE.Color;
  g: number;
  drag: number;
}

class Pool {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private i = 0;
  constructor(n: number, color: number, additive: boolean) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.points = new THREE.Points(g, softPoints(color, additive));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    for (let k = 0; k < n; k++) this.ps.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 1, life: 0, size: 0, c: new THREE.Color(), g: 0, drag: 0 });
  }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, c: THREE.Color | number, g = 0, drag = 0) {
    const q = this.ps[this.i++ % this.ps.length];
    q.p.copy(p);
    q.v.copy(v);
    q.t = 0;
    q.life = life;
    q.size = size;
    if (typeof c === 'number') q.c.set(c);
    else q.c.copy(c);
    q.g = g;
    q.drag = drag;
  }
  update(dt: number) {
    const g = this.points.geometry;
    const P = g.attributes.position as THREE.BufferAttribute;
    const S = g.attributes.aSize as THREE.BufferAttribute;
    const A = g.attributes.aAlpha as THREE.BufferAttribute;
    const C = g.attributes.aColor as THREE.BufferAttribute;
    this.ps.forEach((q, k) => {
      if (q.t >= q.life) {
        A.setX(k, 0);
        S.setX(k, 0);
        return;
      }
      q.t += dt;
      q.v.y -= q.g * dt;
      q.v.multiplyScalar(Math.max(0, 1 - q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      const f = Math.min(1, q.t / q.life);
      P.setXYZ(k, q.p.x, q.p.y, q.p.z);
      S.setX(k, q.size * (0.6 + f * 0.8));
      A.setX(k, (1 - f) * Math.min(1, q.t * 12));
      C.setXYZ(k, q.c.r, q.c.g, q.c.b);
    });
    P.needsUpdate = S.needsUpdate = A.needsUpdate = C.needsUpdate = true;
  }
}

interface Fly {
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  h: number;
  c: number;
  done: (() => void) | null;
  spin: THREE.Vector3;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Fx {
  readonly group = new THREE.Group();
  private dust = new Pool(260, 0xf3ead8, false);
  private spark = new Pool(320, 0xfff0a0, true);
  private flies: Fly[] = [];
  private flyMesh: THREE.InstancedMesh;
  private confetti: THREE.InstancedMesh;
  private conf: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Vector3; t: number; life: number }[] = [];
  private confI = 0;

  constructor(brickGeo: THREE.BufferGeometry, studMat: THREE.Material) {
    this.group.add(this.dust.points, this.spark.points);
    this.flyMesh = new THREE.InstancedMesh(brickGeo, studMat, 120);
    this.flyMesh.frustumCulled = false;
    this.flyMesh.castShadow = true;
    for (let i = 0; i < 120; i++) {
      this.flyMesh.setMatrixAt(i, ZERO);
      this.flyMesh.setColorAt(i, palette[2]);
    }
    this.group.add(this.flyMesh);
    const cg = new THREE.PlaneGeometry(0.35, 0.22);
    this.confetti = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 260);
    this.confetti.frustumCulled = false;
    for (let i = 0; i < 260; i++) {
      this.confetti.setMatrixAt(i, ZERO);
      this.confetti.setColorAt(i, palette[[2, 4, 6, 8, 15, 14, 7][i % 7]]);
      this.conf.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), t: 9, life: 0 });
    }
    this.group.add(this.confetti);
  }

  /** Dust ring where a brick lands. */
  land(p: THREE.Vector3, big = false) {
    const n = big ? 10 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random();
      const s = 1.2 + Math.random() * 1.2;
      this.dust.emit(tmpV.set(p.x, p.y - 0.3, p.z), new THREE.Vector3(Math.cos(a) * s, 0.4 + Math.random() * 0.5, Math.sin(a) * s), 0.55 + Math.random() * 0.25, 0.9 + Math.random() * 0.5, 0xf6efe0, -0.4, 3);
    }
    if (big) for (let i = 0; i < 4; i++) this.spark.emit(p, new THREE.Vector3((Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3), 0.5, 0.5, 0xfff2b0, 5, 1);
  }

  sparkle(p: THREE.Vector3, n = 24, spread = 4, color = 0xfff0a0) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.6 + 0.4, (Math.random() - 0.5) * 2).normalize().multiplyScalar(spread * (0.5 + Math.random() * 0.7));
      this.spark.emit(p, v, 0.8 + Math.random() * 0.6, 0.6 + Math.random() * 0.6, color, 3, 1.5);
    }
  }

  /** A brick that flies from a to b in an arc, then calls done. */
  fly(a: THREE.Vector3, b: THREE.Vector3, color: number, delay = 0, done: (() => void) | null = null) {
    if (this.flies.length >= 120) {
      done?.();
      return;
    }
    const d = a.distanceTo(b);
    this.flies.push({ from: a.clone(), to: b.clone(), t: -delay, dur: 0.55 + d * 0.012, h: 2 + d * 0.15, c: color, done, spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6) });
  }

  confettiBurst(p: THREE.Vector3, n = 80, up = 9) {
    for (let i = 0; i < n; i++) {
      const c = this.conf[this.confI++ % this.conf.length];
      c.p.copy(p);
      c.v.set((Math.random() - 0.5) * 9, up * (0.6 + Math.random() * 0.6), (Math.random() - 0.5) * 9);
      c.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      c.t = 0;
      c.life = 2.6 + Math.random() * 1.4;
    }
  }

  firework(p: THREE.Vector3) {
    const cols = [0xff6a5a, 0xffd34d, 0x6ad1ff, 0x9dff7a, 0xff8ae0, 0xffffff];
    const c = cols[Math.floor(Math.random() * cols.length)];
    for (let i = 0; i < 60; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(7 + Math.random() * 3);
      this.spark.emit(p, v, 1.3 + Math.random() * 0.6, 1.1, c, 3, 1.4);
    }
  }

  update(dt: number) {
    this.dust.update(dt);
    this.spark.update(dt);
    // Flying bricks.
    let k = 0;
    const keep: Fly[] = [];
    for (const f of this.flies) {
      f.t += dt;
      if (f.t >= f.dur) {
        f.done?.();
        continue;
      }
      keep.push(f);
      if (f.t < 0) {
        this.flyMesh.setMatrixAt(k++, ZERO);
        continue;
      }
      const u = f.t / f.dur;
      tmpV.lerpVectors(f.from, f.to, u);
      tmpV.y += Math.sin(u * Math.PI) * f.h;
      tmpQ.setFromEuler(tmpE.set(f.spin.x * u, f.spin.y * u, f.spin.z * u));
      const s = 0.55 * (u < 0.15 ? u / 0.15 : 1);
      tmpM.compose(tmpV, tmpQ, new THREE.Vector3(s, s, s));
      this.flyMesh.setMatrixAt(k, tmpM);
      this.flyMesh.setColorAt(k, palette[f.c]);
      k++;
    }
    this.flies = keep;
    for (let i = k; i < 120; i++) this.flyMesh.setMatrixAt(i, ZERO);
    this.flyMesh.instanceMatrix.needsUpdate = true;
    if (this.flyMesh.instanceColor) this.flyMesh.instanceColor.needsUpdate = true;
    // Confetti.
    this.conf.forEach((c, i) => {
      if (c.t >= c.life) {
        this.confetti.setMatrixAt(i, ZERO);
        return;
      }
      c.t += dt;
      c.v.y -= 9 * dt;
      c.v.multiplyScalar(1 - 1.8 * dt);
      if (c.v.y < -2.2) c.v.y = -2.2;
      c.p.addScaledVector(c.v, dt);
      c.p.x += Math.sin(c.t * 5 + i) * dt * 0.8;
      tmpQ.setFromEuler(tmpE.set(c.r.x + c.t * 5, c.r.y + c.t * 3, c.r.z));
      const s = c.t > c.life - 0.4 ? (c.life - c.t) / 0.4 : 1;
      tmpM.compose(c.p, tmpQ, new THREE.Vector3(s, s, s));
      this.confetti.setMatrixAt(i, tmpM);
    });
    this.confetti.instanceMatrix.needsUpdate = true;
  }
}
