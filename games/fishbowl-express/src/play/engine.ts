import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { App } from '../app';
import type { Course, PartKind, Placed } from '../sim/types';
import { PART_ORDER } from '../sim/types';
import { Stage } from '../render/stage';
import { Assets } from '../render/assets';
import { Fx } from '../render/fx';
import { CourseView, STYLES, type WorldStyle } from '../render/courseView';
import { CartView, partObject, wheelPair } from '../render/cartView';
import { buildGeom, surfaceAt } from '../sim/geom';
import { lowestPoint } from '../sim/run';
import { PARTS, PHYS } from '../sim/parts';
import { Session } from './session';

type Rapier = typeof RAPIER_NS;

/** The 3D side: one renderer, one course diorama at a time, physics on demand. */
export class Engine {
  readonly stage: Stage;
  readonly fx = new Fx();
  session: Session | null = null;
  thumbs: Partial<Record<PartKind, string>> = {};
  private canvas: HTMLCanvasElement;
  private rapier: Promise<Rapier> | null = null;
  private show: { view: CourseView; cart: CartView; t: number; anim: (dt: number) => boolean } | null = null;
  private bgStyle: WorldStyle | null = null;
  /** Painted backdrop, 40% wider than the screen so parallax never shows its edge. */
  private backdrop: HTMLDivElement;
  private parallaxMid = 0;

  static async create(app: App): Promise<Engine> {
    const assets = await Assets.load();
    return new Engine(app, assets);
  }

  private constructor(
    private app: App,
    readonly assets: Assets,
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'backdrop';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gl';
    app.stageEl.append(this.backdrop, this.canvas);
    this.stage = new Stage(this.canvas);
    this.stage.scene.add(this.fx.group);
    this.resize(window.innerWidth, window.innerHeight);
    this.thumbs = makeThumbs(assets);
  }

  /** Rapier (WASM) loads the first time a course needs it, not at boot. */
  physics(): Promise<Rapier> {
    if (!this.rapier) {
      this.rapier = import('@dimforge/rapier3d-compat').then(async (m) => {
        const R = (m as unknown as { default: Rapier }).default ?? (m as unknown as Rapier);
        await R.init();
        return R;
      });
    }
    return this.rapier;
  }

  resize(w: number, h: number) {
    this.stage.resize(w, h);
  }

  setBackdrop(st: WorldStyle) {
    if (this.bgStyle === st) return;
    this.bgStyle = st;
    this.app.stageEl.style.backgroundColor = st.bgColor;
    this.backdrop.style.backgroundImage = `url(${st.bg})`;
    this.stage.hemi.groundColor.set(st.hemiGround);
    this.stage.hemi.color.set(st.sky);
    this.stage.key.color.set(st.sun);
    this.stage.key.intensity = st.sunI;
  }

  /** Where the backdrop sits centred: the middle of the current course. */
  setParallaxMid(x: number) {
    this.parallaxMid = x;
  }

  /** Painted backdrop drifts slower than the course, clamped inside its 20% overhang. */
  parallax(x: number) {
    const W = this.stage.width || window.innerWidth;
    const lim = W * 0.19;
    const px = Math.max(-lim, Math.min(lim, -(x - this.parallaxMid) * Math.min(7, W / 180)));
    this.backdrop.style.transform = `translate3d(${px.toFixed(1)}px,0,0)`;
  }

  /** Title backdrop: a finished cart waiting at the start of a course. */
  showcase(course: Course) {
    this.endSession();
    this.endShowcase();
    const geom = buildGeom(course);
    const view = new CourseView(course, geom, this.assets, this.stage.quality === 'low');
    this.stage.scene.add(view.group);
    const parts: Placed[] = [...(course.fixed ?? []), ...course.solution];
    const cart = new CartView(this.assets, parts);
    this.stage.scene.add(cart.group);
    const low = lowestPoint(parts);
    cart.placeStatic({ x: geom.gridX, y: geom.gridY - low + 0.01 });
    this.setBackdrop(STYLES[course.world]);
    const cx = geom.gridX + course.grid.cols / 2 + 1.2;
    this.setParallaxMid(cx);
    const show = { view, cart, t: 0, anim: (dt: number) => false };
    show.anim = (dt: number) => {
      if (this.show !== show) return false;
      show.t += dt;
      cart.update(dt);
      const cam = this.stage.camera;
      const W = this.stage.width;
      const H = this.stage.height;
      const portrait = W < H;
      const ground = surfaceAt(geom, cx) ?? 0;
      let d = 13.5;
      // Landscape: the cart sits right of centre, clear of the menu on the left.
      let x = cx + Math.sin(show.t * 0.15) * 0.6 - 3.6;
      let y = 1.6 + ground;
      if (portrait) {
        // Phone: fit the whole cart into the gap between the logo and the
        // buttons. A fixed distance cropped its wheels and put the bowl behind
        // the logo.
        const band = this.titleBand(H, show.t);
        const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
        const fh = Math.max(0.18, (band[1] - band[0]) / H);
        d = Math.max((course.grid.rows + 3.4) / fh, (course.grid.cols + 2.6) / (0.92 * (W / H))) / (2 * tan);
        x = cx - 1.2 + Math.sin(show.t * 0.15) * 0.3;
        y = 1.6 + ground + ((band[0] + band[1]) / 2 / H - 0.5) * 2 * d * tan;
      }
      cam.position.set(x - d * (portrait ? 0.1 : 0.18), y + d * 0.16, d);
      cam.lookAt(x, y, 0);
      this.stage.followShadow(x, y);
      this.parallax(x);
      return true;
    };
    this.show = show;
    this.stage.add(show.anim);
  }

  private band: { at: number; v: [number, number] } | null = null;
  /** Screen rows (px) left free between the title's logo and its buttons; re-read twice a second. */
  private titleBand(H: number, t: number): [number, number] {
    if (this.band && t - this.band.at < 0.5 && t >= this.band.at) return this.band.v;
    const head = document.querySelector('.screen.title .head')?.getBoundingClientRect();
    const col = document.querySelector('.screen.title .col')?.getBoundingClientRect();
    const top = head && head.height > 0 ? head.bottom + 8 : H * 0.3;
    const bottom = col && col.height > 0 ? col.top - 8 : H * 0.72;
    const v: [number, number] = bottom - top > H * 0.12 ? [top, bottom] : [H * 0.3, H * 0.72];
    this.band = { at: t, v };
    return v;
  }

  endShowcase() {
    if (!this.show) return;
    this.stage.remove(this.show.anim);
    this.show.cart.dispose();
    this.show.view.dispose();
    this.show = null;
  }

  clearView() {
    this.endSession();
    this.endShowcase();
    this.stage.request();
  }

  play(course: Course, daily: boolean): Session {
    this.endSession();
    this.endShowcase();
    this.session = new Session(this.app, this, course, daily);
    this.session.start();
    return this.session;
  }

  endSession() {
    if (this.session) {
      this.session.destroy();
      this.session = null;
    }
  }
}

/** Tray-card pictures: each part rendered once in a throwaway context. */
function makeThumbs(assets: Assets): Partial<Record<PartKind, string>> {
  const out: Partial<Record<PartKind, string>> = {};
  let r: THREE.WebGLRenderer | null = null;
  try {
    const cv = document.createElement('canvas');
    r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(128, 128, false);
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb0c4d0, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-2, 4, 5);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    for (const k of PART_ORDER) {
      const p: Placed = { kind: k, c: 0, r: 0 };
      const g = new THREE.Group();
      if (PARTS[k].wheelR) {
        const w = wheelPair(assets, p);
        w.rotation.y = -0.5;
        g.add(w);
      } else {
        const o = partObject(assets, { ...p, c: 1, r: 1 });
        o.position.set(0, 0, 0);
        g.add(o);
        if (k === 'holder') {
          const bowl = assets.clone('bowl', { shadow: false });
          bowl.position.y = PHYS.bowlRise;
          g.add(bowl);
          const fish = assets.clone('goldfish', { shadow: false });
          fish.position.y = PHYS.bowlRise - 0.12;
          fish.rotation.y = -0.4;
          g.add(fish);
          const wm = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), new THREE.MeshStandardMaterial({ color: 0x47b4f2, transparent: true, opacity: 0.55 }));
          wm.position.y = PHYS.bowlRise;
          g.add(wm);
        }
        if (k === 'balloon') {
          const b = assets.clone('balloon', { tint: { balloon: 0xff5a5f } });
          b.position.y = 0.45;
          g.add(b);
        }
        g.rotation.y = -0.45;
        g.rotation.x = 0.12;
      }
      scene.add(g);
      const box = new THREE.Box3().setFromObject(g);
      const c = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3()).length();
      cam.position.set(c.x, c.y + size * 0.15, c.z + size * 1.75);
      cam.lookAt(c);
      r.render(scene, cam);
      out[k] = cv.toDataURL('image/png');
      scene.remove(g);
    }
  } catch (e) {
    console.warn('[thumbs]', e);
  } finally {
    r?.dispose();
    r?.forceContextLoss();
  }
  return out;
}
