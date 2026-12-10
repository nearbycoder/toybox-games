import * as THREE from 'three';
import { Stage } from '../render/stage.ts';
import { Assets, CORE_MODELS } from '../render/assets.ts';
import { SculptureView, glowTexture } from '../render/sculptureView.ts';
import { Flyers } from '../render/flyers.ts';
import { Bins } from '../render/bins.ts';
import { HelpersView } from '../render/helpersView.ts';
import { Fx } from '../render/fx.ts';
import { renderThumbs } from '../render/thumbs.ts';
import { Game, type GameEvent, type SaveState } from '../sim/game.ts';
import { HOLD_INTERVAL, SCULPTURES, DEFS, TRACKS, helperInterval, type Track } from '../sim/econ.ts';
import { SCULPTURE_DATA } from '../data/sculptures.ts';
import type { GameAudio } from '../audio.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SessionHost {
  audio: GameAudio;
  /** Pixel rects: where the sculpture should sit, and the bins strip (null hides bins). */
  rects(): { safe: Rect; bins: Rect | null };
  onEvent(e: GameEvent): void;
  /** A bin paid out: animate coins from (x, y) on screen. */
  onCoins(x: number, y: number, coins: number): void;
  onFirstPops(): void;
}

const PITCH = 0.3;

/** Catches shadows on a unit disc, fading out towards its rim. */
function discShadowMaterial(): THREE.ShadowMaterial {
  const m = new THREE.ShadowMaterial({ opacity: 0.18, transparent: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDisc = position.xy;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDisc;')
      .replace(
        'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );',
        'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) * smoothstep( 1.0, 0.6, length( vDisc ) ) );',
      );
  };
  return m;
}
/** Fastest separate taps can pop (seconds); a held finger pops every HOLD_INTERVAL. */
const TAP_GAP = 0.2;

/**
 * The 3D side of a run: the sculpture, flying bricks, bins, helper robots,
 * camera and input. Drives the game rules (Game) every frame and turns its
 * events into pops, tumbles and sounds.
 */
export class Session {
  readonly stage: Stage;
  game: Game;
  readonly assets: Assets;
  view!: SculptureView;
  readonly flyers = new Flyers(720);
  readonly bins: Bins;
  readonly bots: HelpersView;
  readonly fx: Fx;
  private glowTex = glowTexture();
  private host: SessionHost;
  private lowPoly: boolean;
  /** Input and the HUD are live. */
  playing = false;
  angle = 0;
  private spinVel = 0;
  private spinIdle = 0;
  private cam = { dist: 60, y: 10, wantDist: 60, wantY: 10, r: 10 };
  private boundsT = 0;
  private core: THREE.Group | null = null;
  private coreRest = new THREE.Vector3();
  private coreScale = 1;
  private magnetObj: THREE.Group;
  private magnetT = -1;
  private magnetSize = 2.6;
  private magnetAt = new THREE.Vector3();
  private scoopAt = new THREE.Vector3();
  private revealT = -1;
  private shake = 0;
  private pointer: { id: number; x: number; y: number; mode: 'pop' | 'spin'; lastX: number; lastFire: number; moved: number } | null = null;
  private lastFireAt = -10;
  /** A tap that came too soon after the last pop; it fires when the gap is up. */
  private pendingTap: { x: number; y: number } | null = null;
  private keyAim = { x: 0, y: 0, on: false, firing: false, lastFire: 0 };
  private keys = new Set<string>();
  private pops = 0;
  private ray = new THREE.Raycaster();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  /** Hatch sequence for the ending (seconds since start, or -1). */
  hatchT = -1;
  private hatchling: THREE.Group | null = null;
  private onHatched: (() => void) | null = null;
  readonly reticle: HTMLElement;
  private ground: THREE.Mesh;
  private binsShown = false;

  constructor(canvas: HTMLCanvasElement, assets: Assets, host: SessionHost) {
    this.stage = new Stage(canvas);
    this.assets = assets;
    this.host = host;
    this.lowPoly = this.stage.quality === 'low';
    this.game = new Game(SCULPTURE_DATA, (Date.now() & 0xffff) + 1);
    this.bins = new Bins(this.stage.camera);
    this.bots = new HelpersView(assets);
    this.fx = new Fx(this.glowTex);
    this.magnetObj = assets.clone('magnet').obj;
    this.magnetObj.visible = false;
    this.reticle = document.createElement('div');
    this.reticle.className = 'reticle';
    this.stage.onFrame = (dt) => this.frame(dt);
    // Ground shadow catcher under the turntable.
    // Only around the turntable, so flying robots never shadow the painted backdrop.
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48), discShadowMaterial());
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.3;
    ground.receiveShadow = true;
    this.ground = ground;
    this.stage.scene.add(ground);
    this.mountSculpture(false);
  }

  // ---------- sculpture ----------

  /** Build the 3D for the game's current sculpture. */
  mountSculpture(buildIn: boolean) {
    const g = this.game;
    if (this.view) {
      this.view.group.remove(this.flyers.mesh, this.bots.group, this.fx.group, this.magnetObj);
      this.view.dispose();
    }
    this.flyers.clear();
    const data = SCULPTURE_DATA[g.sculpture];
    this.view = new SculptureView(g.grid, data, this.lowPoly, this.glowTex);
    this.view.group.add(this.flyers.mesh, this.bots.group, this.fx.group, this.magnetObj);
    // Each sculpture arrives in its best pose (side on).
    this.angle = 0;
    this.spinVel = 0;
    this.spinIdle = 0;
    this.view.group.rotation.y = this.angle;
    this.stage.scene.add(this.view.group);
    this.ground.scale.setScalar(this.view.radius * 1.5);
    // The treasure.
    const { obj, size } = this.assets.clone(CORE_MODELS[g.sculpture]);
    const fit = Math.min(data.core.size[0] / size.x, data.core.size[1] / size.y, data.core.size[2] / size.z) * 0.95;
    obj.scale.setScalar(fit);
    this.coreScale = fit;
    this.coreRest.set(...data.core.centre);
    obj.position.copy(this.coreRest);
    this.core = obj;
    this.view.coreHolder.add(obj);
    this.view.glow.visible = true;
    // A treasure already found (restored from a save) shows up front.
    this.revealT = g.phase === 'found' || g.phase === 'done' ? 5 : -1;
    this.hatchT = -1;
    if (this.hatchling) {
      this.hatchling.removeFromParent();
      this.hatchling = null;
    }
    this.fx.hideRays();
    if (buildIn) this.view.startBuild();
    // Bins in this sculpture's colours.
    this.bins.setColours(data.palette.map((_, i) => this.view.colourOf(i)));
    this.relayout();
    const b = this.view.bounds();
    this.stage.fitShadow(this.view.radius, b.y1);
    this.frameNow();
    this.bots.clear();
    this.bots.size = THREE.MathUtils.clamp(this.view.radius / 12, 1, 1.9);
    this.bots.sync(g.levels.helpers, new THREE.Vector3(0, b.y1, 0));
    this.view.bricks.castShadow = !buildIn;
  }

  /** Recompute the bins and camera offset for the current layout. */
  relayout() {
    const W = this.stage.width;
    const H = this.stage.height;
    const { safe, bins } = this.host.rects();
    const cam = this.stage.camera;
    const cx = safe.x + safe.w / 2;
    const cy = safe.y + safe.h / 2;
    cam.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
    cam.updateProjectionMatrix();
    if (bins) this.bins.layout(bins.x, bins.y, bins.w, bins.h, W, H);
    this.binsShown = !!bins;
    this.fx.setScreen(H);
  }

  resize(w: number, h: number) {
    this.stage.resize(w, h);
    this.relayout();
  }

  /** Camera framing for what is standing (or the treasure during a reveal). */
  private wantFrame() {
    const { safe } = this.host.rects();
    const H = this.stage.height;
    const k = (2 * Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov) / 2)) / H;
    let r: number;
    let y0: number;
    let y1: number;
    if (this.revealT >= 0 || this.game.phase === 'found' || this.game.phase === 'done') {
      const s = Math.max(...this.view.data.core.size) * 1.7;
      const cy = this.coreDisplayY();
      r = Math.max(4.5, s);
      y0 = cy - r * 0.9;
      y1 = cy + r * 0.9;
    } else if (this.view.building || this.game.grid.bricks === this.game.grid.total) {
      const [X, Y, Z] = this.view.data.dims;
      r = Math.max(X, Z) * 0.55;
      y0 = -1;
      y1 = Y;
    } else {
      const b = this.view.bounds();
      r = Math.max(4, b.r);
      y0 = Math.min(b.y0, 0);
      y1 = Math.max(b.y1, y0 + 6);
    }
    const hh = (y1 - y0) * Math.cos(PITCH) + 2 * r * Math.sin(PITCH);
    const dW = (2 * r * 1.08) / (safe.w * k) + r * 0.7;
    const dH = (hh * 1.06) / (safe.h * k) + r * 0.7;
    this.cam.wantDist = Math.max(12, dW, dH);
    this.cam.wantY = (y0 + y1) / 2;
    this.cam.r = r;
  }

  frameNow() {
    this.wantFrame();
    this.cam.dist = this.cam.wantDist;
    this.cam.y = this.cam.wantY;
    this.placeCamera();
  }

  private placeCamera() {
    const cam = this.stage.camera;
    const c = this.cam;
    cam.position.set(0, c.y + Math.sin(PITCH) * c.dist, Math.cos(PITCH) * c.dist);
    cam.lookAt(0, c.y, 0);
    // The bins hang 12 units in front of the camera: keep the near plane well short of them.
    cam.near = Math.min(4, Math.max(0.5, c.dist * 0.05));
    cam.far = c.dist * 6 + 200;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  private coreDisplayY(): number {
    return Math.max(this.coreRest.y, Math.max(...this.view.data.core.size) * 0.9 + 1.2);
  }

  // ---------- frame ----------

  private frame(dt: number) {
    const g = this.game;
    const live = this.playing;
    // Rules (only while playing; the title shows the sculpture standing still in time).
    if (live) {
      g.update(dt);
      this.handleKeys(dt);
      this.firePointer();
    }
    const events = g.events;
    g.events = [];
    for (const e of events) this.onEvent(e);

    // Turntable: slow drift, drag to spin with inertia, still during a reveal.
    this.spinIdle += dt;
    const auto = this.revealT >= 0 || g.phase === 'found' ? 0 : this.pointer?.mode === 'spin' ? 0 : 0.11 * Math.min(1, Math.max(0, this.spinIdle - 1.5));
    if (!this.pointer || this.pointer.mode !== 'spin') {
      this.angle += this.spinVel * dt;
      this.spinVel *= Math.pow(0.04, dt);
    }
    this.angle += auto * dt;
    if (this.revealT >= 0 || g.phase === 'found') {
      // Ease to face the camera squarely.
      const k = Math.round(this.angle / (Math.PI * 2)) * Math.PI * 2;
      this.angle += (k - this.angle) * Math.min(1, dt * 1.5);
    }
    this.view.group.rotation.y = this.angle;
    this.view.group.updateMatrixWorld();

    // Camera.
    this.boundsT -= dt;
    if (this.boundsT <= 0) {
      this.boundsT = 0.35;
      this.wantFrame();
      this.bots.idleY = Math.max(this.cam.wantY + this.cam.r * 0.3, this.view.bounds().y1 + 1);
    }
    const ease = Math.min(1, dt * 2.2);
    this.cam.dist += (this.cam.wantDist - this.cam.dist) * ease;
    this.cam.y += (this.cam.wantY - this.cam.y) * ease;
    this.placeCamera();

    // Treasure: turns slowly inside; rises and glows when found.
    this.updateCore(dt);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.view.update(dt, this.shake);
    if (!this.view.building && !this.view.bricks.castShadow) this.view.bricks.castShadow = true;

    const camWorld = this.stage.camera.position;
    this.flyers.update(dt, g.t, {
      view: this.view,
      binMouth: (i, out) => this.bins.mouth(i, out),
      binBrickScale: () => this.bins.brickScale(),
      onBounce: (sp) => this.host.audio.play('clack', { gain: Math.min(0.25, sp / 80), rate: 0.8 + Math.random() * 0.4, minGapMs: 60 }),
    });
    this.bins.group.visible = this.binsShown && this.hatchT < 0 && g.phase !== 'done';
    this.bins.update(
      dt,
      g.bins.map((b) => b.count / b.cap),
    );
    this.bots.group.visible = g.phase === 'play' && this.revealT < 0 && this.hatchT < 0;
    this.bots.update(dt, g.helpers, this.view, camWorld, live && g.phase === 'play');
    this.fx.update(dt, camWorld);
    this.updateMagnet(dt);
    this.updateHatch(dt);
  }

  private updateCore(dt: number) {
    const core = this.core;
    if (!core) return;
    const glow = this.view.glow;
    if (!this.hatchling) core.visible = !this.view.building;
    glow.visible = core.visible || !!this.hatchling;
    if (this.revealT >= 0) this.revealT += dt;
    if (this.revealT >= 0 || this.game.phase === 'found' || this.game.phase === 'done') {
      const t = Math.max(0, this.revealT);
      const k = Math.min(1, t / 1.4);
      const e = 1 - Math.pow(1 - k, 3);
      const display = this.tmp.set(0, this.coreDisplayY(), 0);
      core.position.lerpVectors(this.coreRest, display, e);
      core.position.y += Math.sin(t * 2.2) * 0.25 * e;
      core.scale.setScalar(this.coreScale * (1 + 0.45 * e + Math.sin(Math.min(1, t / 0.5) * Math.PI) * 0.15));
      if (this.hatchT < 0) core.rotation.y += dt * (0.6 + 2.5 * (1 - e));
      glow.position.copy(core.position);
      const s = Math.max(...this.view.data.core.size) * (2.4 + 1.6 * e);
      glow.scale.set(s, s, 1);
      (glow.material as THREE.SpriteMaterial).opacity = this.hatchling ? 0.35 : 0.9;
      glow.renderOrder = 2;
      (glow.material as THREE.SpriteMaterial).depthTest = e < 0.5;
    } else {
      core.rotation.y += dt * 0.5;
      core.position.copy(this.coreRest);
      core.position.y += Math.sin(this.game.t * 1.6) * 0.08;
      glow.position.copy(core.position);
      (glow.material as THREE.SpriteMaterial).opacity = 0.55 + Math.sin(this.game.t * 2.4) * 0.15;
      (glow.material as THREE.SpriteMaterial).depthTest = true;
    }
  }

  private updateMagnet(dt: number) {
    if (this.magnetT < 0) return;
    this.magnetT += dt;
    const t = this.magnetT;
    const m = this.magnetObj;
    m.visible = true;
    const s = Math.max(2.6, this.magnetSize);
    const pop = t < 0.18 ? (t / 0.18) * 1.15 : t < 0.3 ? 1.15 - ((t - 0.18) / 0.12) * 0.15 : 1;
    const leave = t > 0.85 ? Math.min(1, (t - 0.85) / 0.35) : 0;
    m.position.copy(this.magnetAt);
    m.position.y += Math.sin(t * 18) * 0.12 * (1 - leave) + leave * leave * 14;
    // Face the camera whatever the turntable angle.
    m.rotation.set(0, -this.angle, Math.sin(t * 9) * 0.08);
    m.scale.setScalar(s * pop * (1 - leave * 0.6));
    if (t > 1.25) {
      m.visible = false;
      this.magnetT = -1;
    }
  }

  // ---------- events -> visuals and sound ----------

  private onEvent(e: GameEvent) {
    const a = this.host.audio;
    const v = this.view;
    switch (e.t) {
      case 'scoop': {
        const [x, y, z] = e.at;
        const [ox, oy, oz] = v.data.origin;
        this.scoopAt.set(x + ox, y + oy, z + oz);
        this.fx.ring(this.scoopAt, e.reach * (e.magnet ? 1.3 : 1.1), e.magnet ? 0xff5a4a : 0xffffff, this.stage.camera.position, v.group);
        if (e.magnet) {
          this.magnetSize = Math.max(e.reach * 1.1, this.cam.dist * 0.05);
          this.magnetAt.copy(this.scoopAt).add(this.tmp.set(0, e.reach + this.magnetSize * 0.6, 0));
          this.magnetT = 0;
          a.play('magnet', { minGapMs: 200 });
          this.shake = Math.min(1, this.shake + 0.35);
        } else {
          a.pop(0, 1);
          if (e.count >= 6) window.setTimeout(() => a.pop(1, 0.7), 45);
        }
        break;
      }
      case 'pop': {
        const pos = v.cellLocal(e.cell, this.tmp);
        const col = v.colourOf(e.colour);
        const away = this.tmp2;
        if (e.src === 'scoop' || e.src === 'magnet') away.copy(pos).sub(this.scoopAt);
        else if (e.src === 'burst') away.copy(pos).sub(this.coreRest);
        else away.set(pos.x, 0, pos.z);
        if (away.lengthSq() < 0.01) away.set(pos.x, 0.5, pos.z);
        away.normalize();
        this.flyers.spawn({
          pos,
          colour: col,
          bin: e.colour,
          now: this.game.t,
          flight: e.flight,
          src: e.src,
          golden: e.golden,
          away,
          magnet: e.src === 'magnet' ? this.magnetAt : null,
        });
        if (e.src === 'chain') {
          a.pop(e.gen, 0.8);
          this.fx.burst(pos, 2, col, 4, 0.5, 0.35);
        } else if (e.src === 'helper') {
          a.play('zap', { minGapMs: 40, rate: 0.9 + Math.random() * 0.25 });
          a.pop(0, 0.45);
          this.bots.zap(e.helper, pos);
          this.fx.burst(pos, 3, 0x9ffff6, 3, 0.45, 0.3);
        } else if (e.src === 'scoop' && Math.random() < 0.5) this.fx.burst(pos, 2, col, 5, 0.55, 0.4);
        if (e.golden && Math.random() < 0.5) this.fx.burst(pos, 1, 0xffd34d, 3, 0.8, 0.5);
        this.pops++;
        if (this.pops === 10) this.host.onFirstPops();
        break;
      }
      case 'arrive':
        this.bins.bumpBin(e.bin);
        a.play('clack', { gain: 0.32, rate: 0.85 + Math.random() * 0.35, minGapMs: 45 });
        break;
      case 'binFull': {
        this.bins.payBin(e.bin);
        a.play('coins', { minGapMs: 90 });
        const p = this.bins.screenOf(e.bin);
        this.host.onCoins(p.x, p.y, e.coins);
        break;
      }
      case 'magnetReady':
        a.play('ready');
        break;
      case 'fall': {
        a.play('tumble', { minGapMs: 300, gain: Math.min(1, 0.4 + e.count / 60) });
        const [x, y, z] = e.at;
        const [ox, oy, oz] = v.data.origin;
        this.fx.burst(this.tmp.set(x + ox, y + oy, z + oz), Math.min(30, 6 + e.count), 0xffffff, 6, 0.7, 0.5);
        this.shake = Math.min(1, this.shake + Math.min(0.6, e.count / 80));
        break;
      }
      case 'reveal':
        this.revealT = 0;
        this.shake = 1;
        a.play('reveal');
        this.fx.burst(this.coreRest, 60, 0xffe08a, 14, 1.1, 1.2, 6);
        this.fx.showRays(this.tmp.set(0, this.coreDisplayY(), 0), Math.max(...v.data.core.size) * 5.5);
        this.boundsT = 0;
        break;
      case 'coreTap':
        a.play('tink', { minGapMs: 150 });
        if (this.core) this.fx.burst(this.core.position, 4, 0xffe08a, 3, 0.6, 0.5);
        break;
      case 'goldenStart':
        a.play('star');
        break;
      case 'goldenShow':
        a.play('balloon', { gain: 0.6 });
        break;
      case 'buy':
        a.play('chime', { minGapMs: 60 });
        if (e.track === 'helpers') {
          const b = this.view.bounds();
          this.bots.sync(this.game.levels.helpers, new THREE.Vector3(0, b.y1, 0));
        }
        break;
    }
    this.host.onEvent(e);
  }

  // ---------- input ----------

  /** Grid cell under a screen point (brick or core), or -1. */
  private pick(x: number, y: number, nearMissPx = 0): { cell: number; at: [number, number, number] } | null {
    const W = this.stage.width;
    const H = this.stage.height;
    const ndc = new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.stage.camera);
    const inv = new THREE.Matrix4().copy(this.view.group.matrixWorld).invert();
    const o = this.ray.ray.origin.clone().applyMatrix4(inv);
    const d = this.ray.ray.direction.clone().transformDirection(inv);
    const [ox, oy, oz] = this.view.data.origin;
    const g = this.game.grid;
    const cell = g.raycast(o.x - ox, o.y - oy, o.z - oz, d.x, d.y, d.z);
    if (cell >= 0) {
      const [i, j, k] = g.xyz(cell);
      return { cell, at: [i + 0.5 - d.x * 0.45, j + 0.5 - d.y * 0.45, k + 0.5 - d.z * 0.45] };
    }
    if (!nearMissPx) return null;
    // Fat fingers: the nearest visible brick on screen within reach.
    let best = -1;
    let bestD = nearMissPx * nearMissPx;
    const p = this.tmp;
    const cam = this.stage.camera;
    for (let q = 0; q < g.exposedCount; q++) {
      const c = g.exposedList[q];
      this.view.cellWorld(c, p).project(cam);
      if (p.z > 1) continue;
      const sx = ((p.x + 1) / 2) * W;
      const sy = ((1 - p.y) / 2) * H;
      const dd = (sx - x) * (sx - x) + (sy - y) * (sy - y);
      if (dd < bestD) {
        bestD = dd;
        best = c;
      }
    }
    if (best < 0) return null;
    const [fx, fy, fz] = g.faceOf(best);
    return { cell: best, at: [fx, fy, fz] };
  }

  private fireAt(x: number, y: number, nearMiss: number): boolean {
    const hit = this.pick(x, y, nearMiss);
    if (!hit) return false;
    this.lastFireAt = this.game.t;
    this.game.tap(hit.cell, hit.at);
    return true;
  }

  pointerDown(e: PointerEvent) {
    if (!this.playing || this.pointer) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    this.keyAim.on = false;
    this.reticle.classList.remove('on');
    let mode: 'pop' | 'spin' = 'spin';
    if (this.game.phase === 'play' && !this.view.building && this.pick(x, y, 34)) {
      // A fresh tap pops at once, or as soon as the tap gap allows.
      mode = 'pop';
      if (this.game.t - this.lastFireAt >= TAP_GAP) this.fireAt(x, y, 34);
      else this.pendingTap = { x, y };
    }
    this.pointer = { id: e.pointerId, x, y, mode, lastX: x, lastFire: this.game.t, moved: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    if (mode === 'spin') this.spinVel = 0;
  }

  pointerMove(e: PointerEvent) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    p.moved += Math.hypot(x - p.x, y - p.y);
    if (p.mode === 'spin') {
      const dx = x - p.lastX;
      const da = dx * 0.0085;
      this.angle += da;
      this.spinVel = this.spinVel * 0.6 + (da / Math.max(1 / 120, 1 / 60)) * 0.4;
      this.spinIdle = 0;
    }
    p.lastX = x;
    p.x = x;
    p.y = y;
  }

  pointerUp(e: PointerEvent) {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    if (p.mode === 'spin') this.spinIdle = 0;
    this.pointer = null;
  }

  /** A held finger keeps popping at a steady rhythm wherever it is. */
  private firePointer() {
    const q = this.pendingTap;
    if (q && this.game.t - this.lastFireAt >= TAP_GAP) {
      this.pendingTap = null;
      if (this.game.phase === 'play' && !this.view.building) this.fireAt(q.x, q.y, 34);
      if (this.pointer) this.pointer.lastFire = this.game.t;
    }
    const p = this.pointer;
    if (!p || p.mode !== 'pop' || this.game.phase !== 'play' || this.view.building) return;
    if (this.game.t - p.lastFire >= HOLD_INTERVAL) {
      p.lastFire = this.game.t;
      this.fireAt(p.x, p.y, 20);
    }
  }

  key(e: KeyboardEvent, down: boolean): boolean {
    const k = e.key.toLowerCase();
    if (!this.playing) return false;
    if (down) {
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd', ' ', 'enter', 'q', 'e'].includes(k)) {
        if (!this.keyAim.on) {
          this.keyAim.on = true;
          const { safe } = this.host.rects();
          if (!this.keyAim.x) {
            this.keyAim.x = safe.x + safe.w / 2;
            this.keyAim.y = safe.y + safe.h / 2;
          }
          this.reticle.classList.add('on');
        }
        if (!e.repeat && (k === ' ' || k === 'enter') && this.game.phase === 'play' && !this.view.building && this.game.t - this.lastFireAt >= TAP_GAP) {
          this.fireAt(this.keyAim.x, this.keyAim.y, 40);
          this.keyAim.lastFire = this.game.t;
        }
        this.keys.add(k);
        return true;
      }
      const n = Number(k);
      if (n >= 1 && n <= TRACKS.length) {
        this.buy(TRACKS[n - 1]);
        return true;
      }
      if (k === 'g') {
        this.game.tapGolden();
        return true;
      }
    } else this.keys.delete(k);
    return false;
  }

  private handleKeys(dt: number) {
    if (!this.keys.size) return;
    const sp = 380 * dt;
    const { safe } = this.host.rects();
    const a = this.keyAim;
    if (this.keys.has('arrowleft') || this.keys.has('a')) a.x -= sp;
    if (this.keys.has('arrowright') || this.keys.has('d')) a.x += sp;
    if (this.keys.has('arrowup') || this.keys.has('w')) a.y -= sp;
    if (this.keys.has('arrowdown') || this.keys.has('s')) a.y += sp;
    a.x = THREE.MathUtils.clamp(a.x, safe.x, safe.x + safe.w);
    a.y = THREE.MathUtils.clamp(a.y, safe.y, safe.y + safe.h);
    this.reticle.style.transform = `translate(${a.x}px, ${a.y}px)`;
    if (this.keys.has('q')) {
      this.angle -= dt * 1.6;
      this.spinIdle = 0;
    }
    if (this.keys.has('e')) {
      this.angle += dt * 1.6;
      this.spinIdle = 0;
    }
    if ((this.keys.has(' ') || this.keys.has('enter')) && this.game.t - a.lastFire >= HOLD_INTERVAL && this.game.phase === 'play' && !this.view.building) {
      a.lastFire = this.game.t;
      this.fireAt(a.x, a.y, 40);
    }
  }

  buy(t: Track): boolean {
    return this.game.buy(t);
  }

  // ---------- flow ----------

  /** Pick up a saved run. */
  restore(s: SaveState) {
    this.game.restore(s);
    this.mountSculpture(false);
  }

  /** A brand new run from the first sculpture. */
  reset() {
    this.game = new Game(SCULPTURE_DATA, (Date.now() & 0xffff) + 1);
    this.mountSculpture(true);
  }

  /** The finger is turning the turntable (not popping). */
  get spinning(): boolean {
    return this.pointer?.mode === 'spin' && this.pointer.moved > 12;
  }

  /** Next sculpture after a find. Returns false at the end of the arc. */
  next(): boolean {
    this.game.next();
    if (this.game.phase === 'done') return false;
    this.mountSculpture(true);
    return true;
  }

  /** Encore: unbuild sculpture `i` again with everything you own. */
  encore(i: number) {
    this.game.load(i);
    this.game.found = Math.max(this.game.found, SCULPTURES.length);
    this.mountSculpture(true);
  }

  /** The ending: the dragon egg wobbles, cracks and hatches. */
  hatch(done: () => void) {
    this.hatchT = 0;
    this.onHatched = done;
  }

  private updateHatch(dt: number) {
    if (this.hatchT < 0 || !this.core) return;
    const prev = this.hatchT;
    this.hatchT += dt;
    const t = this.hatchT;
    const a = this.host.audio;
    for (const at of [0.5, 1.05, 1.45]) if (prev < at && t >= at) a.play('crack');
    if (t < 1.8) {
      const w = Math.min(1, t / 1.6);
      this.core.rotation.z = Math.sin(t * (10 + w * 14)) * 0.18 * w;
      this.core.rotation.y += dt * 0.6;
    } else if (!this.hatchling) {
      const { obj, size } = this.assets.clone('hatchling');
      const s = (Math.max(...this.view.data.core.size) * 1.7) / Math.max(size.x, size.y, size.z);
      obj.scale.setScalar(s);
      obj.position.copy(this.core.position);
      this.core.visible = false;
      this.view.coreHolder.add(obj);
      this.hatchling = obj;
      this.fx.hideRays();
      a.play('reveal');
      a.play('star');
      this.fx.burst(obj.position, 70, 0xc9a7ff, 12, 1.0, 1.1, 5);
      this.fx.burst(obj.position, 40, 0xffe08a, 10, 0.9, 1.0, 5);
    } else {
      const h = this.hatchling;
      const u = t - 1.8;
      h.rotation.y = Math.sin(u * 1.2) * 0.6;
      h.position.y = this.core.position.y + Math.abs(Math.sin(u * 4)) * 0.6 * Math.max(0, 1 - u / 6);
      if (u > 1.2 && this.onHatched) {
        const cb = this.onHatched;
        this.onHatched = null;
        cb();
      }
    }
  }

  /** Coins the helpers would have made in `seconds` (half rate, capped at ten minutes). */
  awayCoins(seconds: number): number {
    const g = this.game;
    if (g.levels.helpers <= 0 || g.phase !== 'play') return 0;
    const s = Math.min(600, seconds);
    const rate = g.levels.helpers / helperInterval(g.levels.turbo);
    return Math.round(s * rate * g.info.value * 0.5);
  }

  /** Pictures of the six treasures for the HTML screens (may be empty). */
  treasureThumbs(): string[] {
    return renderThumbs(this.assets, CORE_MODELS);
  }

  /** Short descriptions for the unlock tips. */
  static unlockTip(t: Track): string {
    return `New upgrade: ${DEFS[t].name}. ${DEFS[t].blurb}.`;
  }
}
