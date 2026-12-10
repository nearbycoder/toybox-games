import * as THREE from 'three';
import type { Stage } from './stage.ts';

const MAX = 240;

function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Little bursts of light where pieces land. */
export class Sparks {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private vel: THREE.Vector3[] = [];
  private life = new Float32Array(MAX);
  private base: THREE.Color[] = [];
  private next = 0;
  private running = false;

  constructor(private stage: Stage) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({
      size: 0.22,
      map: dotTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    for (let i = 0; i < MAX; i++) {
      this.vel.push(new THREE.Vector3());
      this.base.push(new THREE.Color());
      this.pos[i * 3 + 1] = -999;
    }
  }

  emit(at: THREE.Vector3[], dir: THREE.Vector3, n: number, color: THREE.Color, speed = 1) {
    if (!at.length) return;
    const tint = color.clone().lerp(new THREE.Color(0xffffff), 0.55);
    for (let i = 0; i < n; i++) {
      const j = this.next;
      this.next = (this.next + 1) % MAX;
      const p = at[i % at.length];
      this.pos[j * 3] = p.x + (Math.random() - 0.5) * 0.6;
      this.pos[j * 3 + 1] = p.y + (Math.random() - 0.5) * 0.6;
      this.pos[j * 3 + 2] = p.z + (Math.random() - 0.5) * 0.6;
      // Spray sideways off the contact face, a little backward.
      const r = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      r.addScaledVector(dir, -r.dot(dir) - 0.3);
      this.vel[j].copy(r.normalize().multiplyScalar((1.4 + Math.random() * 1.6) * speed));
      this.life[j] = 0.45 + Math.random() * 0.3;
      this.base[j].copy(tint);
    }
    if (!this.running) {
      this.running = true;
      this.stage.add((dt) => this.step(dt));
    }
  }

  private step(dt: number): boolean {
    let alive = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const v = this.vel[i];
      v.multiplyScalar(Math.pow(0.04, dt));
      v.y -= dt * 2.2;
      this.pos[i * 3] += v.x * dt;
      this.pos[i * 3 + 1] += v.y * dt;
      this.pos[i * 3 + 2] += v.z * dt;
      const k = Math.max(0, Math.min(1, this.life[i] / 0.35));
      this.col[i * 3] = this.base[i].r * k;
      this.col[i * 3 + 1] = this.base[i].g * k;
      this.col[i * 3 + 2] = this.base[i].b * k;
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -999;
      else alive = true;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    this.running = alive;
    return alive;
  }
}
