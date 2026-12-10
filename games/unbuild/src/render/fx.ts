import * as THREE from 'three';

/**
 * Small effects in the sculpture's model space: sparkle particles, the
 * scoop ring, the reveal light rays. Pools only, nothing allocated per pop.
 */
const MAX_P = 700;

export class Fx {
  readonly group = new THREE.Group();
  private points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private baseSize: Float32Array;
  private grav: Float32Array;
  private next = 0;
  private rings: { mesh: THREE.Mesh; t: number; dur: number; size: number }[] = [];
  readonly rays: THREE.Mesh;
  private raysT = -1;
  private c = new THREE.Color();

  constructor(glowTex: THREE.Texture) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_P * 3);
    this.col = new Float32Array(MAX_P * 3);
    this.size = new Float32Array(MAX_P);
    this.alpha = new Float32Array(MAX_P);
    this.vel = new Float32Array(MAX_P * 3);
    this.life = new Float32Array(MAX_P);
    this.maxLife = new Float32Array(MAX_P);
    this.baseSize = new Float32Array(MAX_P);
    this.grav = new Float32Array(MAX_P);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTex }, scale: { value: 400 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb, t.a * vA); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // Reveal: soft light rays behind the treasure.
    const rc = document.createElement('canvas');
    rc.width = rc.height = 256;
    const x = rc.getContext('2d')!;
    x.translate(128, 128);
    for (let i = 0; i < 14; i++) {
      x.rotate((Math.PI * 2) / 14);
      const grad = x.createLinearGradient(0, 0, 0, -128);
      grad.addColorStop(0, 'rgba(255,240,190,0.9)');
      grad.addColorStop(1, 'rgba(255,240,190,0)');
      x.fillStyle = grad;
      x.beginPath();
      x.moveTo(-7, 0);
      x.lineTo(-18, -128);
      x.lineTo(18, -128);
      x.lineTo(7, 0);
      x.fill();
    }
    const tex = new THREE.CanvasTexture(rc);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.rays = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }),
    );
    this.rays.visible = false;
    this.group.add(this.rays);
  }

  /** Point size scale for the current screen height. */
  setScreen(h: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = h * 0.9;
  }

  burst(at: THREE.Vector3, n: number, colour: THREE.ColorRepresentation, speed = 6, size = 0.6, life = 0.6, gravity = 10) {
    this.c.set(colour);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX_P;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 2 - 1);
      const sp = speed * (0.4 + Math.random() * 0.6);
      this.pos[i * 3] = at.x;
      this.pos[i * 3 + 1] = at.y;
      this.pos[i * 3 + 2] = at.z;
      this.vel[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
      this.vel[i * 3 + 1] = Math.cos(ph) * sp + speed * 0.3;
      this.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
      this.col[i * 3] = this.c.r;
      this.col[i * 3 + 1] = this.c.g;
      this.col[i * 3 + 2] = this.c.b;
      this.maxLife[i] = this.life[i] = life * (0.6 + Math.random() * 0.6);
      this.baseSize[i] = size * (0.6 + Math.random() * 0.8);
      this.grav[i] = gravity;
    }
  }

  /** A quick expanding ring where a scoop landed, facing the camera. */
  ring(at: THREE.Vector3, size: number, colour: THREE.ColorRepresentation, camWorld: THREE.Vector3, parent: THREE.Object3D) {
    let r = this.rings.find((x) => x.t >= x.dur);
    if (!r) {
      if (this.rings.length >= 10) r = this.rings[0];
      else {
        const mesh = new THREE.Mesh(
          new THREE.RingGeometry(0.82, 1, 40),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide }),
        );
        mesh.renderOrder = 5;
        this.group.add(mesh);
        r = { mesh, t: 0, dur: 0.3, size: 1 };
        this.rings.push(r);
      }
    }
    r.t = 0;
    r.dur = 0.32;
    r.size = size;
    r.mesh.position.copy(at);
    (r.mesh.material as THREE.MeshBasicMaterial).color.set(colour);
    r.mesh.visible = true;
    const camLocal = parent.worldToLocal(camWorld.clone());
    r.mesh.lookAt(parent.localToWorld(camLocal));
  }

  showRays(at: THREE.Vector3, size: number) {
    this.rays.visible = true;
    this.rays.position.copy(at);
    this.rays.scale.setScalar(size);
    this.raysT = 0;
  }

  hideRays() {
    this.raysT = -1;
    this.rays.visible = false;
  }

  update(dt: number, camWorld: THREE.Vector3) {
    for (let i = 0; i < MAX_P; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) {
          this.alpha[i] = 0;
          this.size[i] = 0;
        }
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.vel[i * 3] *= 1 - dt * 1.5;
      this.vel[i * 3 + 2] *= 1 - dt * 1.5;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = Math.min(1, k * 2);
      this.size[i] = this.baseSize[i] * (0.4 + k * 0.6);
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    for (const r of this.rings) {
      if (r.t >= r.dur) {
        r.mesh.visible = false;
        continue;
      }
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.mesh.scale.setScalar(r.size * (0.35 + 0.75 * (1 - (1 - k) * (1 - k))));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
    }
    if (this.raysT >= 0) {
      this.raysT += dt;
      const m = this.rays.material as THREE.MeshBasicMaterial;
      m.opacity = Math.min(0.75, this.raysT * 1.5);
      const parent = this.rays.parent!;
      this.rays.lookAt(camWorld);
      this.rays.rotateZ(this.raysT * 0.35);
      void parent;
    }
  }
}
