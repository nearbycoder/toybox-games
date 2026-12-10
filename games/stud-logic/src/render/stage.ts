import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Return true to keep animating. */
export type Animator = (dt: number, now: number) => boolean;

/**
 * Renderer + scene with render-on-demand: frames are drawn only while
 * something animates or after request(). Drops to low quality when the
 * frame rate stays under 40 fps.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  readonly key: THREE.DirectionalLight;
  quality: 'high' | 'low' = 'high';
  width = 1;
  height = 1;
  onBeforeRender: (() => void) | null = null;
  onQualityChange: ((q: 'high' | 'low') => void) | null = null;

  private anims = new Set<Animator>();
  private raf = 0;
  private last = 0;
  private slowWindow: number[] = [];
  private forced: 'high' | 'low' | null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xcfe0d8, 0.9));
    this.key = new THREE.DirectionalLight(0xffffff, 1.6);
    this.key.position.set(-6, 14, 9);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 3;
    this.scene.add(this.key);
    this.scene.add(this.key.target);

    const q = new URLSearchParams(location.search).get('quality');
    this.forced = q === 'low' || q === 'high' ? q : null;
    this.setQuality(this.forced ?? 'high');
  }

  setQuality(q: 'high' | 'low') {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1));
    this.renderer.shadowMap.enabled = q === 'high';
    this.key.castShadow = q === 'high';
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
    this.resize(this.width, this.height);
    this.onQualityChange?.(q);
  }

  /** Fit the shadow camera to a board of the given half extent. */
  fitShadow(center: THREE.Vector3, radius: number) {
    const cam = this.key.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 0.5;
    cam.far = 60;
    cam.updateProjectionMatrix();
    this.key.target.position.copy(center);
    this.key.position.copy(center).add(new THREE.Vector3(-6, 14, 9));
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.request();
  }

  request() {
    this.schedule();
  }

  add(a: Animator) {
    this.anims.add(a);
    this.schedule();
  }

  get animating() {
    return this.anims.size > 0;
  }

  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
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
    this.onBeforeRender?.();
    this.renderer.render(this.scene, this.camera);
    if (this.anims.size) this.schedule();
    else this.last = 0;
  };

  private trackFrame(ms: number) {
    if (this.forced || this.quality === 'low' || document.hidden) return;
    this.slowWindow.push(ms);
    if (this.slowWindow.length < 90) return;
    const avg = this.slowWindow.reduce((a, b) => a + b, 0) / this.slowWindow.length;
    this.slowWindow = [];
    if (avg > 1000 / 40) this.setQuality('low');
  }
}
