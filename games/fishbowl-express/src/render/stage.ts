import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Return true to keep animating. */
export type Animator = (dt: number, now: number) => boolean;

export type Quality = 'high' | 'low';

/**
 * Renderer, scene and a perspective camera looking at the course from the
 * side. Frames are drawn while something animates (the fish always swims while
 * a course is open). Steps quality down while frames stay slow: no shadows at
 * 1× pixels, then 0.75× and 0.5× resolution. Software WebGL starts at the bottom.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.3, 300);
  readonly key: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  quality: Quality = 'high';
  width = 1;
  height = 1;
  onBeforeRender: ((dt: number) => void) | null = null;
  onQualityChange: ((q: Quality) => void) | null = null;
  /** Frame times are only counted while this is true (not while paused on a menu). */
  private anims = new Set<Animator>();
  private raf = 0;
  private last = 0;
  private slowWindow: number[] = [];
  private slowSum = 0;
  private forced: Quality | null;
  /** Resolution scale under 'low' (1, 0.75 or 0.5). */
  private scale = 1;
  private shadowCenter = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0x000000, 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb9d7a8, 1.0);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff4e0, 2.0);
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.03;
    const sc = this.key.shadow.camera;
    sc.left = -9;
    sc.right = 9;
    sc.top = 7;
    sc.bottom = -7;
    sc.near = 1;
    sc.far = 60;
    this.scene.add(this.key, this.key.target);

    const q = new URLSearchParams(location.search).get('quality');
    this.forced = q === 'low' || q === 'high' ? q : null;
    if (!this.forced && this.softwareGl()) {
      this.scale = 0.5;
      this.setQuality('low');
    } else this.setQuality(this.forced ?? 'high');
  }

  setQuality(q: Quality) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 1.75) : Math.min(dpr, 1) * this.scale);
    this.renderer.shadowMap.enabled = q === 'high';
    this.key.castShadow = q === 'high';
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
      else if (m) m.needsUpdate = true;
    });
    this.resize(this.width, this.height);
    this.onQualityChange?.(q);
  }

  /** Keep the sun's shadow box around what the camera looks at. */
  followShadow(x: number, y: number) {
    if (Math.abs(x - this.shadowCenter.x) < 1.5 && Math.abs(y - this.shadowCenter.y) < 1.5) return;
    this.shadowCenter.set(Math.round(x), Math.round(y), 0);
    this.key.target.position.copy(this.shadowCenter);
    this.key.position.copy(this.shadowCenter).add(new THREE.Vector3(-8, 16, 12));
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.request();
  }

  request() {
    this.schedule();
  }

  add(a: Animator) {
    this.anims.add(a);
    this.schedule();
  }

  remove(a: Animator) {
    this.anims.delete(a);
  }

  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    // Up to half a second per frame, so slow frames don't slow the game down.
    const dt = this.last ? Math.min(0.5, (now - this.last) / 1000) : 1 / 60;
    if (this.last && this.anims.size) this.trackFrame(now - this.last);
    this.last = now;
    for (const a of [...this.anims]) {
      let keep = false;
      try {
        keep = a(dt, now);
      } catch (e) {
        console.error(e);
      }
      if (!keep) this.anims.delete(a);
    }
    this.onBeforeRender?.(dt);
    this.renderer.render(this.scene, this.camera);
    if (this.anims.size) this.schedule();
    else this.last = 0;
  };

  private trackFrame(ms: number) {
    if (this.forced || document.hidden || (this.quality === 'low' && this.scale <= 0.5)) return;
    // A long gap is a stall or a tab switch, not the frame rate.
    if (ms > 2000) return;
    this.slowWindow.push(ms);
    this.slowSum += ms;
    // Check about every second and a half (at least 8 frames), so a slow
    // machine is helped within seconds, not after a minute.
    if (this.slowWindow.length < 8 || this.slowSum < 1500) return;
    const sorted = [...this.slowWindow].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.slowWindow = [];
    this.slowSum = 0;
    if (median > 1000 / 36) this.stepDown();
  }

  private stepDown() {
    if (this.quality === 'high') return this.setQuality('low');
    this.scale = this.scale > 0.75 ? 0.75 : 0.5;
    this.setQuality('low');
  }

  /** WebGL drawn by the CPU (no GPU): start at the lightest setting. */
  private softwareGl(): boolean {
    try {
      const gl = this.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      return /swiftshader|llvmpipe|softpipe|software/i.test(name);
    } catch {
      return false;
    }
  }
}
