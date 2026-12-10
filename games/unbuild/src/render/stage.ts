import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type Quality = 'high' | 'low';

/**
 * Renderer, scene, lights and the camera. Draws every frame while the game
 * runs. Steps quality down while frames stay slow: no shadows at 1x pixels,
 * then 0.75x and 0.5x resolution. Software WebGL starts at the bottom.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
  readonly key: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  quality: Quality = 'high';
  width = 1;
  height = 1;
  /** Per-frame hook: dt in seconds (capped). */
  onFrame: ((dt: number, now: number) => void) | null = null;
  onQualityChange: ((q: Quality) => void) | null = null;
  running = false;
  private raf = 0;
  private last = 0;
  private slowWindow: number[] = [];
  private slowSum = 0;
  private forced: Quality | null;
  private scale = 1;
  /** Frame times (ms) of the last few seconds, for the debug readout. */
  readonly frameTimes: number[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xc9b79a, 1.15);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff1dc, 2.1);
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.04;
    this.scene.add(this.key, this.key.target);
    this.scene.add(this.camera);

    const q = new URLSearchParams(location.search).get('quality');
    this.forced = q === 'low' || q === 'high' ? q : null;
    if (!this.forced && this.softwareGl()) {
      this.scale = 0.5;
      this.setQuality('low');
    } else this.setQuality(this.forced ?? 'high');
  }

  /** Point the sun at a box around the sculpture so its shadow fits. */
  fitShadow(radius: number, height: number) {
    const r = Math.max(radius, 4) + 2;
    const sc = this.key.shadow.camera;
    sc.left = -r * 1.2;
    sc.right = r * 1.2;
    sc.top = height + 4;
    sc.bottom = -r;
    sc.near = 1;
    sc.far = r * 6 + height * 3;
    sc.updateProjectionMatrix();
    this.key.target.position.set(0, height * 0.35, 0);
    this.key.position.set(-r * 1.1, height + r * 2.2, r * 1.6);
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

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.running = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
  }

  private tick = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    if (this.last) this.trackFrame(now - this.last);
    this.last = now;
    try {
      this.onFrame?.(dt, now);
    } catch (e) {
      console.error(e);
    }
    this.renderer.render(this.scene, this.camera);
    if (this.running) this.raf = requestAnimationFrame(this.tick);
  };

  private trackFrame(ms: number) {
    if (ms > 1000) return;
    this.frameTimes.push(ms);
    if (this.frameTimes.length > 240) this.frameTimes.shift();
    if (this.forced || document.hidden || (this.quality === 'low' && this.scale <= 0.5)) return;
    this.slowWindow.push(ms);
    this.slowSum += ms;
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
