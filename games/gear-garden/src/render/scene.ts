// Canvas renderer for one level. World units are lattice units; a static
// layer (bed, panel, pegs, rocks, device bodies) is cached and redrawn only
// on resize or when the garden's colour changes.
import type { LevelDef, GearSize } from '../levels/types';
import type { Board, Mech } from '../sim/board';
import { key } from '../sim/board';
import { frac, speedLabel, val, type Frac } from '../sim/frac';
import type { DropView, SeedView } from '../sim/physics';
import {
  BELT_UP,
  NOZZLE_UP,
  PANEL_PAD,
  POT_HALF,
  POT_RIM,
  SEED_R,
  TOOTH,
  WHEEL_R,
  beltEnds,
  goalsOf,
  ground,
  hopperX,
  nozzle,
  panelBottom,
  worldBounds,
  type Goal,
} from '../sim/layout';
import { BELT_COLOR, BELT_LIGHT, BRASS, FIXED_GEAR, GEAR_COLORS, WOOD, type GardenLook } from './palette';
import { beltTangents, drawGloss, gearSprite, pulleyR } from './gears';
import type { Fx } from './fx';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Highlight {
  valid: { x: number; y: number; mesh: boolean }[];
  ghost: { x: number; y: number; r: GearSize; ok: boolean } | null;
  cursor: { x: number; y: number } | null;
  beltFrom: string | null;
  beltTargets: string[];
  slots: number[];
  pulseAxles: boolean;
  picked: string | null;
}

export interface RunView {
  t: number;
  drops: DropView[];
  seeds: SeedView[];
  gateRise: number[];
  spin: number;
}

export interface GoalView {
  drink: number;
  bloom: number;
}

export interface Diag {
  dev: number;
  text: string;
  good: boolean;
}

export interface DrawState {
  board: Board;
  mech: Mech;
  run: RunView | null;
  /** Machine angle: every gear turns by its speed times this. */
  theta: number;
  goals: GoalView[];
  life: number;
  time: number;
  hl: Highlight;
  diag: Diag[] | null;
  fx: Fx;
  jamT: number;
}

const FONT = 'Fredoka, "Trebuchet MS", system-ui, sans-serif';
const TAU = Math.PI * 2;

function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `rgb(${r},${g},${bl})`;
}

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Scene {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  dpr = 1;
  W = 0;
  H = 0;
  k = 40;
  ox = 0;
  oy = 0;
  lv: LevelDef | null = null;
  look!: GardenLook;
  goals: Goal[] = [];
  private stat: HTMLCanvasElement;
  private statDirty = true;
  private statLife = -1;
  private statBoard = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'board-canvas';
    this.ctx = this.canvas.getContext('2d')!;
    this.stat = document.createElement('canvas');
  }

  setLevel(lv: LevelDef, look: GardenLook) {
    this.lv = lv;
    this.look = look;
    this.goals = goalsOf(lv);
    this.statDirty = true;
  }

  resize(w: number, h: number, dpr: number) {
    this.W = w;
    this.H = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.stat.width = this.canvas.width;
    this.stat.height = this.canvas.height;
    this.statDirty = true;
  }

  fit(ins: Insets) {
    if (!this.lv) return;
    const b = worldBounds(this.lv);
    // Portrait phones: a side margin so pots and blooms never touch the edge,
    // and spare height goes mostly above the machine, so it sits near the tray
    // and the thumb instead of floating mid-screen over a deep band of soil.
    const portrait = this.H > this.W;
    const side = portrait ? Math.max(8, this.W * 0.025) : 0;
    const aw = Math.max(50, this.W - ins.left - ins.right - 2 * side);
    const ah = Math.max(50, this.H - ins.top - ins.bottom);
    const k = Math.min(aw / (b.x1 - b.x0), ah / (b.y1 - b.y0), 96);
    this.k = k;
    this.ox = ins.left + side + (aw - (b.x1 - b.x0) * k) / 2 - b.x0 * k;
    // Sit the soil on the bottom of the area when there is spare height.
    this.oy = ins.top + Math.max(0, (ah - (b.y1 - b.y0) * k) * (portrait ? 0.8 : 0.55)) - b.y0 * k;
    this.statDirty = true;
  }

  sx = (x: number) => this.ox + x * this.k;
  sy = (y: number) => this.oy + y * this.k;
  wx = (px: number) => (px - this.ox) / this.k;
  wy = (py: number) => (py - this.oy) / this.k;

  /** Nearest lattice point to a screen position (CSS px). */
  pegNear(px: number, py: number): { x: number; y: number; d: number } | null {
    if (!this.lv) return null;
    const x = Math.round(this.wx(px));
    const y = Math.round(this.wy(py));
    if (x < 0 || y < 0 || x >= this.lv.w || y >= this.lv.h) return null;
    return { x, y, d: Math.hypot(this.wx(px) - x, this.wy(py) - y) };
  }

  // ---------- static layer ----------

  private drawStatic(st: DrawState) {
    const lv = this.lv!;
    const c = this.stat.getContext('2d')!;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    const k = this.k;
    const G = ground(lv);
    const gy = this.sy(G);
    const life = st.life;
    const L = this.look;
    // Soil
    const soil = c.createLinearGradient(0, gy, 0, this.H);
    soil.addColorStop(0, L.soil);
    soil.addColorStop(1, L.soilDark);
    c.fillStyle = soil;
    c.fillRect(0, gy, this.W, this.H - gy);
    const depth = this.H - gy;
    // Soil strata: a darker topsoil band and wavy layer lines
    c.fillStyle = 'rgba(40,22,10,.16)';
    c.fillRect(0, gy, this.W, Math.min(depth, 0.32 * k));
    for (let band = 1; band <= 3; band++) {
      const by = gy + band * Math.max(0.55 * k, depth / 4);
      if (by > this.H) break;
      c.strokeStyle = `rgba(255,225,180,${0.07 - band * 0.012})`;
      c.lineWidth = Math.max(1, 0.05 * k);
      c.beginPath();
      for (let x = 0; x <= this.W + 8; x += 8) {
        const y = by + Math.sin(x / (1.3 * k) + band * 1.7) * 0.07 * k;
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
    // Roots under the grass
    c.lineCap = 'round';
    for (let i = 0; i < Math.ceil(this.W / (0.9 * k)); i++) {
      const x = (i + hash(i + 300) * 0.8) * 0.9 * k;
      const len = (0.22 + hash(i + 310) * 0.3) * k;
      c.strokeStyle = 'rgba(214,170,110,.28)';
      c.lineWidth = Math.max(1, 0.035 * k);
      c.beginPath();
      c.moveTo(x, gy + 0.06 * k);
      c.quadraticCurveTo(x + (hash(i + 320) - 0.5) * 0.3 * k, gy + len * 0.6, x + (hash(i + 330) - 0.5) * 0.25 * k, gy + len);
      c.stroke();
    }
    // Stones with a lit top edge
    for (let i = 0; i < Math.ceil(this.W / (1.1 * k)); i++) {
      const x = (i + hash(i + 400)) * 1.1 * k;
      const y = gy + 0.45 * k + hash(i + 410) * Math.max(0.1 * k, depth - 0.7 * k);
      const rx = (0.09 + hash(i + 420) * 0.1) * k;
      const ry = rx * (0.55 + hash(i + 430) * 0.2);
      c.fillStyle = 'rgba(60,40,26,.55)';
      c.beginPath();
      c.ellipse(x, y + ry * 0.25, rx, ry, 0, 0, TAU);
      c.fill();
      c.fillStyle = i % 2 ? '#a08a72' : '#8f7a66';
      c.beginPath();
      c.ellipse(x, y, rx, ry, 0, 0, TAU);
      c.fill();
      c.fillStyle = 'rgba(255,245,225,.35)';
      c.beginPath();
      c.ellipse(x - rx * 0.2, y - ry * 0.35, rx * 0.55, ry * 0.35, 0, 0, TAU);
      c.fill();
    }
    for (let i = 0; i < 90; i++) {
      const x = hash(i) * this.W;
      const y = gy + 0.25 * k + hash(i + 50) * Math.max(4, this.H - gy - 0.3 * k);
      c.fillStyle = `rgba(40,22,10,${0.12 + hash(i + 9) * 0.12})`;
      c.beginPath();
      c.ellipse(x, y, (0.05 + hash(i + 3) * 0.08) * k, (0.03 + hash(i + 4) * 0.04) * k, 0, 0, TAU);
      c.fill();
    }
    // Ponds and the wheel's stream
    const waters: [number, number][] = [...(lv.ponds ?? [])];
    for (const s of lv.sources) if (s.kind === 'wheel') waters.push([s.x - WHEEL_R - 0.35, s.x + WHEEL_R + 0.35]);
    for (const [a, b] of waters) {
      const x0 = this.sx(a);
      const x1 = this.sx(b);
      const wg = c.createLinearGradient(0, gy - 0.1 * k, 0, gy + 0.9 * k);
      wg.addColorStop(0, L.water);
      wg.addColorStop(1, L.waterDeep);
      c.fillStyle = wg;
      c.beginPath();
      c.moveTo(x0, gy - 0.05 * k);
      c.lineTo(x1, gy - 0.05 * k);
      c.quadraticCurveTo(x1 - 0.1 * k, gy + 0.85 * k, (x0 + x1) / 2, gy + 0.9 * k);
      c.quadraticCurveTo(x0 + 0.1 * k, gy + 0.85 * k, x0, gy - 0.05 * k);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,.35)';
      c.fillRect(x0 + 0.1 * k, gy - 0.05 * k, x1 - x0 - 0.2 * k, Math.max(1, 0.05 * k));
    }
    // Grass fringe
    const grass = mix(L.grassDry, L.grass, life);
    c.fillStyle = grass;
    c.fillRect(0, gy - 0.08 * k, this.W, 0.2 * k);
    const blades = Math.ceil(this.W / (0.13 * k));
    for (let i = 0; i < blades; i++) {
      const x = i * 0.13 * k + hash(i) * 0.08 * k;
      const wx = this.wx(x);
      if (waters.some(([a, b]) => wx > a + 0.05 && wx < b - 0.05)) continue;
      const hgt = (0.14 + hash(i + 7) * 0.2) * k * (0.6 + 0.4 * life);
      c.fillStyle = i % 3 ? grass : mix(L.grassDry, L.grass, life * 0.8);
      c.beginPath();
      c.moveTo(x - 0.04 * k, gy + 0.05 * k);
      c.quadraticCurveTo(x + (hash(i + 2) - 0.5) * 0.15 * k, gy - hgt * 0.6, x + (hash(i + 5) - 0.5) * 0.1 * k, gy - hgt);
      c.quadraticCurveTo(x + 0.02 * k, gy - hgt * 0.5, x + 0.05 * k, gy + 0.05 * k);
      c.fill();
    }
    // Lily pads on ponds
    if (lv.garden === 'pond' || lv.garden === 'daily')
      for (const [a, b] of lv.ponds ?? []) {
        for (let i = 0; i < Math.floor((b - a) / 0.9); i++) {
          const x = this.sx(a + 0.45 + i * 0.9 + hash(i) * 0.2);
          c.fillStyle = '#3f9a55';
          c.beginPath();
          c.ellipse(x, gy + 0.02 * k, 0.28 * k, 0.07 * k, 0, 0.3, TAU - 0.1);
          c.lineTo(x, gy + 0.02 * k);
          c.fill();
        }
      }
    // Easel legs from the panel to the ground
    const pb = panelBottom(lv);
    const left = -PANEL_PAD + 0.35;
    const right = lv.w - 1 + PANEL_PAD - 0.35;
    for (const lx of [left, right]) {
      const legX = this.sx(lx);
      c.fillStyle = WOOD.dark;
      c.fillRect(legX - 0.11 * k, this.sy(pb) - 0.2 * k, 0.22 * k, gy - this.sy(pb) + 0.3 * k);
      c.fillStyle = WOOD.mid;
      c.fillRect(legX - 0.08 * k, this.sy(pb) - 0.2 * k, 0.1 * k, gy - this.sy(pb) + 0.3 * k);
    }
    // Device bodies
    lv.devices.forEach((d) => {
      if (d.kind === 'pump') this.pumpBody(c, d.x, d.face);
      if (d.kind === 'conveyor') this.conveyorFrame(c, d.x, d.face, d.hopper !== false);
      if (d.kind === 'gate') this.gatePosts(c, d.x, d.gx);
    });
    for (const h of lv.hoppers ?? []) this.hopper(c, h.x);
    // Panel
    this.panel(c);
    // Pegs and rocks
    const b = st.board;
    for (let y = 0; y < lv.h; y++)
      for (let x = 0; x < lv.w; x++) {
        if (b.isRock(x, y)) this.rock(c, x, y);
        else if (b.hasPeg(x, y) && !b.isAxle(x, y)) this.hole(c, x, y);
      }
    // Lever slot pins
    (lv.slots ?? []).forEach((s) => {
      const x = this.sx(s.x);
      const y = this.sy(G - s.up);
      c.fillStyle = WOOD.dark;
      c.fillRect(x - 0.05 * k, y, 0.1 * k, gy - y);
      c.fillStyle = BRASS.mid;
      c.beginPath();
      c.arc(x, y, 0.13 * k, 0, TAU);
      c.fill();
      c.strokeStyle = BRASS.dark;
      c.lineWidth = Math.max(1, 0.04 * k);
      c.stroke();
    });
  }

  private panel(c: CanvasRenderingContext2D) {
    const lv = this.lv!;
    const k = this.k;
    const x0 = this.sx(-PANEL_PAD);
    const y0 = this.sy(-PANEL_PAD);
    const x1 = this.sx(lv.w - 1 + PANEL_PAD);
    const y1 = this.sy(lv.h - 1 + PANEL_PAD);
    const rad = 0.45 * k;
    c.save();
    c.shadowColor = 'rgba(50,30,10,.35)';
    c.shadowBlur = 0.5 * k;
    c.shadowOffsetY = 0.18 * k;
    c.fillStyle = WOOD.dark;
    c.beginPath();
    c.roundRect(x0, y0, x1 - x0, y1 - y0, rad);
    c.fill();
    c.restore();
    const g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, this.look.panel[0]);
    g.addColorStop(1, this.look.panel[1]);
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(x0 + 0.09 * k, y0 + 0.07 * k, x1 - x0 - 0.18 * k, y1 - y0 - 0.2 * k, rad * 0.8);
    c.fill();
    // Grain
    c.save();
    c.beginPath();
    c.roundRect(x0 + 0.09 * k, y0 + 0.07 * k, x1 - x0 - 0.18 * k, y1 - y0 - 0.2 * k, rad * 0.8);
    c.clip();
    c.strokeStyle = 'rgba(140,90,40,.16)';
    c.lineWidth = Math.max(1, 0.035 * k);
    const rows = Math.ceil((y1 - y0) / (0.33 * k));
    for (let i = 0; i < rows; i++) {
      const yy = y0 + (i + 0.5) * 0.33 * k;
      c.beginPath();
      c.moveTo(x0, yy);
      for (let x = x0; x <= x1; x += 0.5 * k) c.lineTo(x, yy + Math.sin(x * 0.02 + i * 1.7) * 0.06 * k + (hash(i * 13 + x) - 0.5) * 0.02 * k);
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,.22)';
    c.fillRect(x0, y0 + 0.07 * k, x1 - x0, 0.08 * k);
    c.restore();
  }

  private hole(c: CanvasRenderingContext2D, x: number, y: number) {
    const k = this.k;
    const px = this.sx(x);
    const py = this.sy(y);
    c.fillStyle = 'rgba(255,240,210,.55)';
    c.beginPath();
    c.arc(px + 0.02 * k, py + 0.025 * k, 0.12 * k, 0, TAU);
    c.fill();
    c.fillStyle = '#6b4321';
    c.beginPath();
    c.arc(px, py, 0.105 * k, 0, TAU);
    c.fill();
    c.fillStyle = '#3d2410';
    c.beginPath();
    c.arc(px - 0.015 * k, py - 0.02 * k, 0.075 * k, 0, TAU);
    c.fill();
  }

  private rock(c: CanvasRenderingContext2D, x: number, y: number) {
    const k = this.k;
    const px = this.sx(x);
    const py = this.sy(y);
    c.save();
    c.translate(px, py);
    c.fillStyle = 'rgba(60,40,20,.3)';
    c.beginPath();
    c.ellipse(0.06 * k, 0.12 * k, 0.48 * k, 0.36 * k, 0, 0, TAU);
    c.fill();
    const g = c.createRadialGradient(-0.15 * k, -0.18 * k, 0.05 * k, 0, 0, 0.5 * k);
    g.addColorStop(0, '#c9c3b8');
    g.addColorStop(1, '#7d776d');
    c.fillStyle = g;
    c.beginPath();
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const r = (0.42 + hash(x * 7 + y * 13 + i) * 0.08) * k;
      const pxr = Math.cos(a) * r;
      const pyr = Math.sin(a) * r * 0.85;
      if (i === 0) c.moveTo(pxr, pyr);
      else c.lineTo(pxr, pyr);
    }
    c.closePath();
    c.fill();
    c.strokeStyle = '#5e594f';
    c.lineWidth = Math.max(1, 0.04 * k);
    c.stroke();
    c.fillStyle = '#7fae4a';
    c.beginPath();
    c.ellipse(-0.1 * k, -0.3 * k, 0.22 * k, 0.09 * k, -0.2, 0, TAU);
    c.fill();
    c.restore();
  }

  private pumpBody(c: CanvasRenderingContext2D, x: number, face: number) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const top = this.sy(panelBottom(lv) - 0.15);
    const bot = this.sy(G);
    const px = this.sx(x);
    const w = 0.84 * k;
    // shaft
    c.fillStyle = '#5b6470';
    c.fillRect(px - 0.06 * k, this.sy(lv.h - 1), 0.12 * k, top - this.sy(lv.h - 1) + 0.2 * k);
    const g = c.createLinearGradient(px - w / 2, 0, px + w / 2, 0);
    g.addColorStop(0, '#2f7d5b');
    g.addColorStop(0.45, '#46a77b');
    g.addColorStop(1, '#245f45');
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(px - w / 2, top, w, bot - top, 0.16 * k);
    c.fill();
    c.strokeStyle = '#1c4a35';
    c.lineWidth = Math.max(1, 0.05 * k);
    c.stroke();
    for (const yy of [top + 0.25 * k, bot - 0.3 * k]) {
      c.fillStyle = BRASS.mid;
      c.fillRect(px - w / 2 - 0.04 * k, yy, w + 0.08 * k, 0.12 * k);
    }
    // spout
    const n = nozzle(lv, { x, face } as never);
    const ny = this.sy(n.y);
    c.fillStyle = BRASS.mid;
    c.strokeStyle = BRASS.dark;
    c.beginPath();
    c.roundRect(Math.min(px, this.sx(n.x)) - (face < 0 ? 0.1 * k : 0), ny - 0.11 * k, Math.abs(this.sx(n.x) - px) + 0.1 * k, 0.22 * k, 0.08 * k);
    c.fill();
    c.stroke();
    c.beginPath();
    c.ellipse(this.sx(n.x), ny, 0.07 * k, 0.15 * k, 0, 0, TAU);
    c.fillStyle = BRASS.light;
    c.fill();
    c.stroke();
    void NOZZLE_UP;
  }

  private conveyorFrame(c: CanvasRenderingContext2D, x: number, face: number, hop: boolean) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const e = beltEnds({ x, face } as never);
    const top = this.sy(G - BELT_UP);
    const a = this.sx(Math.min(e.back, e.front));
    const b = this.sx(Math.max(e.back, e.front));
    // shaft from axle to drive roller
    c.fillStyle = '#5b6470';
    c.fillRect(this.sx(x) - 0.06 * k, this.sy(lv.h - 1), 0.12 * k, top - this.sy(lv.h - 1));
    // legs
    c.fillStyle = WOOD.dark;
    for (const lx of [a + 0.25 * k, b - 0.25 * k]) c.fillRect(lx - 0.07 * k, top + 0.25 * k, 0.14 * k, this.sy(G) - top - 0.25 * k);
    c.fillStyle = WOOD.mid;
    c.beginPath();
    c.roundRect(a, top + 0.18 * k, b - a, 0.22 * k, 0.1 * k);
    c.fill();
    if (hop) this.hopper(c, hopperX({ x, face } as never));
  }

  private hopper(c: CanvasRenderingContext2D, x: number) {
    const lv = this.lv!;
    const k = this.k;
    const top = this.sy(panelBottom(lv) - 0.2);
    const px = this.sx(x);
    c.fillStyle = '#c9a36b';
    c.strokeStyle = '#7a5a2e';
    c.lineWidth = Math.max(1, 0.04 * k);
    c.beginPath();
    c.moveTo(px - 0.42 * k, top);
    c.lineTo(px + 0.42 * k, top);
    c.lineTo(px + 0.16 * k, top + 0.55 * k);
    c.lineTo(px - 0.16 * k, top + 0.55 * k);
    c.closePath();
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(122,90,46,.5)';
    for (let i = 1; i < 4; i++) {
      c.beginPath();
      c.moveTo(px - 0.42 * k + i * 0.21 * k, top);
      c.lineTo(px - 0.16 * k + i * 0.08 * k, top + 0.55 * k);
      c.stroke();
    }
  }

  private gatePosts(c: CanvasRenderingContext2D, x: number, gx: number) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const px = this.sx(gx);
    // rope from the winch axle down to the gate
    c.strokeStyle = '#a07a45';
    c.lineWidth = Math.max(1, 0.05 * k);
    c.beginPath();
    c.moveTo(this.sx(x), this.sy(lv.h - 1));
    c.lineTo(this.sx(x), this.sy(panelBottom(lv)) + 0.1 * k);
    c.lineTo(px, this.sy(panelBottom(lv)) + 0.1 * k);
    c.stroke();
    c.fillStyle = WOOD.dark;
    for (const s of [-1, 1]) c.fillRect(px + s * 0.2 * k - 0.05 * k, this.sy(G - 2.8), 0.1 * k, 2.8 * k);
  }

  // ---------- dynamic ----------

  draw(st: DrawState) {
    const lv = this.lv;
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!lv) return;
    const enc = st.board.encode();
    if (this.statDirty || Math.abs(this.statLife - st.life) > 0.01 || enc !== this.statBoard) {
      this.drawStatic(st);
      this.statDirty = false;
      this.statLife = st.life;
      this.statBoard = enc;
    }
    c.drawImage(this.stat, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const k = this.k;
    const run = st.run;
    const theta = st.theta;
    // sources
    for (const s of lv.sources) {
      if (s.kind === 'wheel') this.waterWheel(c, s.x, s.y, theta * s.dir * 0.7, run != null);
      else this.windmill(c, s.x, s.y, theta * s.dir);
    }
    // gates
    lv.devices.forEach((d, i) => {
      if (d.kind === 'gate') this.gateDoor(c, d.gx, run?.gateRise[i] ?? 0);
      if (d.kind === 'conveyor') this.conveyorBelt(c, d.x, d.face, this.devOmega(st, i) * d.dir, theta);
    });
    // empty axles
    for (const s of [...lv.sources, ...lv.devices]) {
      if (st.board.gears.has(key(s.x, s.y))) continue;
      this.axleHub(c, s.x, s.y, st.hl.pulseAxles, st.time);
    }
    // valid peg highlights
    for (const v of st.hl.valid) {
      const px = this.sx(v.x);
      const py = this.sy(v.y);
      const pulse = 0.5 + 0.5 * Math.sin(st.time * 5 + v.x + v.y);
      c.fillStyle = v.mesh ? `rgba(255,236,120,${0.55 + 0.35 * pulse})` : 'rgba(255,255,255,.55)';
      c.beginPath();
      c.arc(px, py, (v.mesh ? 0.2 + 0.05 * pulse : 0.15) * k, 0, TAU);
      c.fill();
      if (v.mesh) {
        c.strokeStyle = 'rgba(255,170,0,.9)';
        c.lineWidth = Math.max(1.5, 0.05 * k);
        c.stroke();
      }
    }
    // lever slot highlights
    for (const i of st.hl.slots) {
      const s = lv.slots![i];
      const px = this.sx(s.x);
      const py = this.sy(ground(lv) - s.up);
      c.strokeStyle = `rgba(255,236,120,${0.6 + 0.3 * Math.sin(st.time * 5)})`;
      c.lineWidth = Math.max(2, 0.07 * k);
      c.setLineDash([0.15 * k, 0.12 * k]);
      c.beginPath();
      c.arc(px, py, 0.8 * k, 0, TAU);
      c.stroke();
      c.setLineDash([]);
    }
    // gears
    const jam = st.mech.jammed;
    for (const [gk, g] of st.board.gears) {
      const w = st.mech.omega.get(gk);
      let a = g.angle;
      if (w) a += val(w) * theta;
      if (jam.has(gk) && st.jamT > 0) a += Math.sin(st.time * 60) * 0.05 * Math.min(1, st.jamT);
      const pk = st.hl.picked === gk;
      this.gear(c, g.x, g.y, g.r, a, g.fixed, jam.has(gk) && st.jamT > 0, pk, st.time);
    }
    // belts on top, with pulleys
    for (const b of st.board.belts) {
      const ga = st.board.gears.get(b.a)!;
      const gb = st.board.gears.get(b.b)!;
      const w = st.mech.omega.get(b.a);
      const shift = w ? val(w) * theta * pulleyR(ga.r) : 0;
      this.belt(c, ga.x, ga.y, ga.r, gb.x, gb.y, gb.r, b.crossed, shift, st.hl.picked === `belt:${b.a}|${b.b}`, !run);
    }
    if (st.hl.beltFrom) {
      const g = st.board.gears.get(st.hl.beltFrom);
      if (g) {
        c.strokeStyle = 'rgba(255,236,120,.95)';
        c.lineWidth = Math.max(2, 0.08 * k);
        c.beginPath();
        c.arc(this.sx(g.x), this.sy(g.y), (g.r + TOOTH + 0.12) * k, 0, TAU);
        c.stroke();
      }
      for (const t of st.hl.beltTargets) {
        const g2 = st.board.gears.get(t);
        if (!g2) continue;
        c.strokeStyle = `rgba(255,255,255,${0.5 + 0.4 * Math.sin(st.time * 6)})`;
        c.lineWidth = Math.max(1.5, 0.05 * k);
        c.setLineDash([0.12 * k, 0.1 * k]);
        c.beginPath();
        c.arc(this.sx(g2.x), this.sy(g2.y), (g2.r + TOOTH + 0.1) * k, 0, TAU);
        c.stroke();
        c.setLineDash([]);
      }
    }
    // levers
    for (const [i, tilt] of st.board.levers) {
      const s = lv.slots![i];
      this.lever(c, s.x, ground(lv) - s.up, tilt, st.hl.picked === `lever:${i}`);
    }
    // goals
    this.goals.forEach((g, i) => {
      const gv = st.goals[i] ?? { drink: 0, bloom: 0 };
      if (g.kind === 'flower') this.flower(c, g.x, ground(lv), gv, i, st.time);
      else this.pot(c, g.x, ground(lv), gv, i, st.time);
      if (!run && gv.bloom < 0.05) this.thirsty(c, g.x, ground(lv) - (g.kind === 'pot' ? POT_RIM + 0.9 : 2.05), g.kind, st.time + i);
    });
    // water and seeds
    if (run) {
      for (const d of run.drops) this.drop(c, d);
      for (const s of run.seeds) this.seed(c, s.x, s.y, s.a);
    }
    st.fx.draw(c, k, this.sx, this.sy, st.time);
    // requirement badges
    lv.devices.forEach((_, i) => this.badge(c, i, st));
    if (st.diag) for (const dg of st.diag) this.diagBubble(c, dg);
    // ghost
    const gh = st.hl.ghost;
    if (gh) {
      c.globalAlpha = gh.ok ? 0.55 : 0.35;
      this.gear(c, gh.x, gh.y, gh.r, 0, false, !gh.ok, false, st.time);
      c.globalAlpha = 1;
    }
    if (st.hl.cursor) {
      const px = this.sx(st.hl.cursor.x);
      const py = this.sy(st.hl.cursor.y);
      c.strokeStyle = '#ffffff';
      c.lineWidth = Math.max(2, 0.07 * k);
      c.setLineDash([0.12 * k, 0.08 * k]);
      c.beginPath();
      c.arc(px, py, 0.4 * k, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      c.strokeStyle = '#2b2419';
      c.lineWidth = Math.max(1, 0.03 * k);
      c.beginPath();
      c.arc(px, py, 0.46 * k, 0, TAU);
      c.stroke();
    }
  }

  private devOmega(st: DrawState, i: number): number {
    const o = st.mech.devices[i]?.omega;
    return o ? val(o) : 0;
  }

  gear(c: CanvasRenderingContext2D, x: number, y: number, r: GearSize, a: number, fixed: boolean, bad: boolean, picked: boolean, time: number) {
    const k = this.k;
    const px = this.sx(x);
    const py = this.sy(y);
    const paint = fixed ? FIXED_GEAR : GEAR_COLORS[r];
    const spr = gearSprite(r, bad ? { fill: '#e2685e', dark: '#7d1f18', light: '#ffb3a8' } : paint, k, this.dpr, fixed);
    // soft shadow
    const R = (r + TOOTH) * k;
    const sg = c.createRadialGradient(px + 0.12 * k, py + 0.18 * k, R * 0.6, px + 0.12 * k, py + 0.18 * k, R * 1.08);
    sg.addColorStop(0, 'rgba(60,35,10,.32)');
    sg.addColorStop(1, 'rgba(60,35,10,0)');
    c.fillStyle = sg;
    c.beginPath();
    c.arc(px + 0.12 * k, py + 0.18 * k, R * 1.08, 0, TAU);
    c.fill();
    c.save();
    c.translate(px, py);
    c.rotate(a);
    const s = spr.width / this.dpr;
    c.drawImage(spr, -s / 2, -s / 2, s, s);
    c.restore();
    drawGloss(c, px, py, r, k);
    if (picked) {
      c.strokeStyle = `rgba(255,255,255,${0.7 + 0.3 * Math.sin(time * 8)})`;
      c.lineWidth = Math.max(2, 0.08 * k);
      c.beginPath();
      c.arc(px, py, R + 0.1 * k, 0, TAU);
      c.stroke();
    }
  }

  private belt(c: CanvasRenderingContext2D, x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, crossed: boolean, shift: number, picked: boolean, knob = false) {
    const k = this.k;
    const p1 = pulleyR(r1);
    const p2 = pulleyR(r2);
    const a = { x: this.sx(x1), y: this.sy(y1) };
    const b = { x: this.sx(x2), y: this.sy(y2) };
    const tg = beltTangents(a.x, a.y, p1 * k, b.x, b.y, p2 * k, crossed);
    // pulleys
    for (const [p, r] of [
      [a, p1],
      [b, p2],
    ] as const) {
      c.fillStyle = '#5a4a3a';
      c.beginPath();
      c.arc(p.x, p.y, r * k + 0.07 * k, 0, TAU);
      c.fill();
    }
    c.strokeStyle = picked ? '#ffe07a' : BELT_COLOR;
    c.lineWidth = Math.max(3, 0.16 * k);
    c.lineCap = 'round';
    for (const [ax, ay, bx, by] of tg) {
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
    }
    for (const [p, r] of [
      [a, p1],
      [b, p2],
    ] as const) {
      c.beginPath();
      c.arc(p.x, p.y, r * k, 0, TAU);
      c.stroke();
    }
    // moving tread marks
    c.strokeStyle = BELT_LIGHT;
    c.lineWidth = Math.max(1, 0.06 * k);
    c.setLineDash([0.12 * k, 0.22 * k]);
    tg.forEach(([ax, ay, bx, by], i) => {
      c.lineDashOffset = (i === 0 ? -1 : 1) * shift * k;
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
    });
    c.setLineDash([]);
    c.lineDashOffset = 0;
    for (const [p, r] of [
      [a, p1],
      [b, p2],
    ] as const) {
      c.fillStyle = '#d9c7a8';
      c.beginPath();
      c.arc(p.x, p.y, r * k - 0.08 * k, 0, TAU);
      c.fill();
      c.fillStyle = '#7a6a55';
      c.beginPath();
      c.arc(p.x, p.y, 0.08 * k, 0, TAU);
      c.fill();
    }
    // The knob players tap to twist or remove a belt. Shown while editing on
    // every belt (so a straight belt has something to tap), and on
    // a twisted belt always. Its mark shows the state: = straight, × twisted.
    if (crossed || knob) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const R = (knob ? 0.21 : 0.16) * k;
      c.fillStyle = '#ffffff';
      c.strokeStyle = BELT_COLOR;
      c.lineWidth = Math.max(1, 0.045 * k);
      c.beginPath();
      c.arc(mx, my, R, 0, TAU);
      c.fill();
      c.stroke();
      if (knob) {
        const m = R * 0.45;
        c.lineWidth = Math.max(1.5, 0.05 * k);
        c.lineCap = 'round';
        c.beginPath();
        if (crossed) {
          c.moveTo(mx - m, my - m);
          c.lineTo(mx + m, my + m);
          c.moveTo(mx + m, my - m);
          c.lineTo(mx - m, my + m);
        } else {
          c.moveTo(mx - m, my - m * 0.5);
          c.lineTo(mx + m, my - m * 0.5);
          c.moveTo(mx - m, my + m * 0.5);
          c.lineTo(mx + m, my + m * 0.5);
        }
        c.stroke();
      }
    }
    c.lineCap = 'butt';
  }

  /** Where a belt's knob sits (CSS px), for taps. */
  beltKnob(board: Board, i: number) {
    const b = board.belts[i];
    const ga = board.gears.get(b.a)!;
    const gb = board.gears.get(b.b)!;
    return { x: (this.sx(ga.x) + this.sx(gb.x)) / 2, y: (this.sy(ga.y) + this.sy(gb.y)) / 2 };
  }

  private axleHub(c: CanvasRenderingContext2D, x: number, y: number, pulse: boolean, time: number) {
    const k = this.k;
    const px = this.sx(x);
    const py = this.sy(y);
    const p = pulse ? 0.5 + 0.5 * Math.sin(time * 4) : 0;
    c.strokeStyle = `rgba(255,255,255,${0.45 + 0.4 * p})`;
    c.lineWidth = Math.max(1.5, 0.06 * k);
    c.setLineDash([0.14 * k, 0.1 * k]);
    c.beginPath();
    c.arc(px, py, (0.62 + 0.08 * p) * k, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = BRASS.mid;
    c.beginPath();
    c.arc(px, py, 0.22 * k, 0, TAU);
    c.fill();
    c.strokeStyle = BRASS.dark;
    c.lineWidth = Math.max(1, 0.05 * k);
    c.stroke();
    c.fillStyle = BRASS.dark;
    c.fillRect(px - 0.11 * k, py - 0.035 * k, 0.22 * k, 0.07 * k);
    c.fillRect(px - 0.035 * k, py - 0.11 * k, 0.07 * k, 0.22 * k);
  }

  private waterWheel(c: CanvasRenderingContext2D, x: number, y: number, a: number, running: boolean) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const cx = this.sx(x);
    const cy = this.sy(G - 0.5);
    const R = WHEEL_R * k;
    // drive band up to the axle peg
    c.strokeStyle = '#4a3a2a';
    c.lineWidth = Math.max(2, 0.09 * k);
    c.beginPath();
    c.moveTo(cx - 0.18 * k, cy);
    c.lineTo(cx - 0.18 * k, this.sy(y));
    c.moveTo(cx + 0.18 * k, cy);
    c.lineTo(cx + 0.18 * k, this.sy(y));
    c.stroke();
    c.save();
    c.translate(cx, cy);
    c.rotate(a);
    c.strokeStyle = WOOD.dark;
    c.lineWidth = Math.max(2, 0.12 * k);
    c.beginPath();
    c.arc(0, 0, R * 0.82, 0, TAU);
    c.stroke();
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * TAU;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(an) * R * 0.82, Math.sin(an) * R * 0.82);
      c.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const an = (i / 12) * TAU;
      c.save();
      c.rotate(an);
      c.fillStyle = i % 2 ? WOOD.mid : WOOD.light;
      c.fillRect(R * 0.7, -0.09 * k, R * 0.32, 0.18 * k);
      c.restore();
    }
    c.restore();
    c.fillStyle = BRASS.mid;
    c.beginPath();
    c.arc(cx, cy, 0.2 * k, 0, TAU);
    c.fill();
    // churning water at the bottom
    if (running) {
      c.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 5; i++) {
        const xx = cx + (hash(i + Math.floor(a * 3)) - 0.5) * R * 1.4;
        c.beginPath();
        c.arc(xx, this.sy(G) - 0.02 * k, (0.05 + hash(i * 3 + Math.floor(a * 5)) * 0.07) * k, 0, TAU);
        c.fill();
      }
    }
  }

  private windmill(c: CanvasRenderingContext2D, x: number, y: number, a: number) {
    const k = this.k;
    const cx = this.sx(x);
    const cy = this.sy(y - 1.9);
    c.fillStyle = WOOD.dark;
    c.fillRect(cx - 0.12 * k, cy, 0.24 * k, this.sy(y) - cy);
    c.save();
    c.translate(cx, cy);
    c.rotate(a);
    for (let i = 0; i < 4; i++) {
      c.save();
      c.rotate((i / 4) * TAU);
      c.fillStyle = '#fff7e6';
      c.strokeStyle = WOOD.dark;
      c.lineWidth = Math.max(1, 0.04 * k);
      c.beginPath();
      c.moveTo(0.15 * k, -0.06 * k);
      c.lineTo(1.5 * k, -0.06 * k);
      c.lineTo(1.5 * k, -0.42 * k);
      c.lineTo(0.35 * k, -0.32 * k);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = WOOD.mid;
      c.fillRect(0, -0.05 * k, 1.55 * k, 0.1 * k);
      c.restore();
    }
    c.restore();
    c.fillStyle = BRASS.mid;
    c.beginPath();
    c.arc(cx, cy, 0.18 * k, 0, TAU);
    c.fill();
  }

  private gateDoor(c: CanvasRenderingContext2D, gx: number, rise: number) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const px = this.sx(gx);
    const top = this.sy(G - 2.7 - rise);
    const h = 2.7 * k;
    c.save();
    c.beginPath();
    c.rect(px - 0.4 * k, this.sy(panelBottom(lv)), 0.8 * k, this.sy(G) - this.sy(panelBottom(lv)));
    c.clip();
    for (let i = 0; i < 3; i++) {
      c.fillStyle = i % 2 ? WOOD.light : WOOD.mid;
      c.fillRect(px - 0.16 * k + i * 0.107 * k, top, 0.1 * k, h);
    }
    c.fillStyle = WOOD.dark;
    c.fillRect(px - 0.18 * k, top + 0.3 * k, 0.36 * k, 0.12 * k);
    c.fillRect(px - 0.18 * k, top + h - 0.45 * k, 0.36 * k, 0.12 * k);
    c.restore();
  }

  private conveyorBelt(c: CanvasRenderingContext2D, x: number, face: number, w: number, t: number) {
    const lv = this.lv!;
    const k = this.k;
    const G = ground(lv);
    const e = beltEnds({ x, face } as never);
    const a = this.sx(Math.min(e.back, e.front));
    const b = this.sx(Math.max(e.back, e.front));
    const top = this.sy(G - BELT_UP);
    c.fillStyle = '#3c3a36';
    c.beginPath();
    c.roundRect(a - 0.05 * k, top, b - a + 0.1 * k, 0.3 * k, 0.15 * k);
    c.fill();
    c.strokeStyle = '#8b877d';
    c.lineWidth = Math.max(1, 0.05 * k);
    const step = 0.35 * k;
    const off = ((t * w * face * 0.45 * k) % step + step) % step;
    for (let xx = a + off; xx < b; xx += step) {
      c.beginPath();
      c.moveTo(xx, top + 0.04 * k);
      c.lineTo(xx, top + 0.12 * k);
      c.stroke();
    }
    for (const rx of [a + 0.15 * k, b - 0.15 * k, this.sx(x)]) {
      c.fillStyle = '#b9b4a8';
      c.beginPath();
      c.arc(rx, top + 0.15 * k, 0.1 * k, 0, TAU);
      c.fill();
    }
  }

  private lever(c: CanvasRenderingContext2D, x: number, y: number, tilt: number, picked: boolean) {
    const k = this.k;
    c.save();
    c.translate(this.sx(x), this.sy(y));
    c.rotate(tilt * 0.42);
    c.fillStyle = 'rgba(60,35,10,.25)';
    c.fillRect(-0.8 * k + 0.05 * k, -0.07 * k + 0.08 * k, 1.6 * k, 0.14 * k);
    const g = c.createLinearGradient(0, -0.09 * k, 0, 0.09 * k);
    g.addColorStop(0, WOOD.light);
    g.addColorStop(1, WOOD.mid);
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(-0.82 * k, -0.08 * k, 1.64 * k, 0.16 * k, 0.07 * k);
    c.fill();
    c.strokeStyle = picked ? '#ffe07a' : WOOD.dark;
    c.lineWidth = Math.max(1, (picked ? 0.08 : 0.04) * k);
    c.stroke();
    c.restore();
    c.fillStyle = BRASS.light;
    c.beginPath();
    c.arc(this.sx(x), this.sy(y), 0.08 * k, 0, TAU);
    c.fill();
  }

  /** A little thought bubble over a goal still waiting: a drop, or a seed. */
  private thirsty(c: CanvasRenderingContext2D, x: number, y: number, kind: string, time: number) {
    const k = this.k;
    const px = this.sx(x);
    const py = this.sy(y) + Math.sin(time * 2.2) * 0.06 * k;
    const r = Math.max(13, 0.3 * k);
    c.fillStyle = 'rgba(255,255,255,.92)';
    c.strokeStyle = 'rgba(43,36,25,.25)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(px, py, r, 0, TAU);
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(px + r * 0.25, py + r * 1.35, r * 0.22, 0, TAU);
    c.fill();
    if (kind === 'flower') {
      c.fillStyle = '#3d9be0';
      c.beginPath();
      c.moveTo(px, py - r * 0.62);
      c.bezierCurveTo(px + r * 0.15, py - r * 0.3, px + r * 0.48, py, px + r * 0.48, py + r * 0.18);
      c.arc(px, py + r * 0.18, r * 0.48, 0, Math.PI);
      c.bezierCurveTo(px - r * 0.48, py, px - r * 0.15, py - r * 0.3, px, py - r * 0.62);
      c.fill();
    } else {
      c.fillStyle = '#c98a3a';
      c.beginPath();
      c.ellipse(px, py, r * 0.42, r * 0.36, -0.4, 0, TAU);
      c.fill();
    }
  }

  flower(c: CanvasRenderingContext2D, x: number, g: number, gv: GoalView, i: number, time: number) {
    const px0 = this.sx(x);
    const gy0 = this.sy(g);
    c.save();
    c.translate(px0, gy0);
    c.scale(1.5, 1.5);
    c.translate(-px0, -gy0);
    this.flowerBody(c, x, g, gv, i, time);
    c.restore();
  }

  private flowerBody(c: CanvasRenderingContext2D, x: number, g: number, gv: GoalView, i: number, time: number) {
    const k = this.k;
    const px = this.sx(x);
    const gy = this.sy(g);
    const b = Math.max(gv.bloom, gv.drink * 0.45);
    const colors = this.look.petals;
    const col = colors[i % colors.length];
    const droop = (1 - b) * 0.9;
    const sway = Math.sin(time * 1.6 + i) * 0.04 * (0.3 + b);
    const stemH = (0.75 + 0.25 * b) * k;
    const ang = droop + sway;
    // dry bed patch
    c.fillStyle = `rgba(90,55,25,${0.35 * (1 - gv.bloom)})`;
    c.beginPath();
    c.ellipse(px, gy + 0.03 * k, 0.45 * k, 0.07 * k, 0, 0, TAU);
    c.fill();
    const hx = px + Math.sin(ang) * stemH * 0.9;
    const hy = gy - Math.cos(ang) * stemH;
    c.strokeStyle = mix('#8a8a58', '#3f9b3b', b);
    c.lineWidth = Math.max(2, 0.08 * k);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(px, gy);
    c.quadraticCurveTo(px, gy - stemH * 0.6, hx, hy);
    c.stroke();
    c.fillStyle = mix('#9c9a62', '#4caf50', b);
    for (const s of [-1, 1]) {
      c.save();
      c.translate(px, gy - stemH * 0.3);
      c.rotate(s * (0.9 - 0.3 * b) + droop * 0.4);
      c.beginPath();
      c.ellipse(s * 0.2 * k, 0, 0.22 * k, 0.08 * k, 0, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(20,60,20,.35)';
      c.lineWidth = Math.max(1, 0.025 * k);
      c.beginPath();
      c.moveTo(s * 0.02 * k, 0);
      c.lineTo(s * 0.38 * k, 0);
      c.stroke();
      c.restore();
    }
    // head
    const open = b;
    const petalN = 7;
    const pr = (0.13 + 0.17 * open) * k;
    c.save();
    c.translate(hx, hy);
    c.rotate(ang * 0.8 + time * 0.15 * gv.bloom);
    for (let p = 0; p < petalN; p++) {
      c.save();
      c.rotate((p / petalN) * TAU);
      c.fillStyle = mix('#a69a7c', col, open);
      c.beginPath();
      c.ellipse(pr * 0.9, 0, pr, pr * 0.5, 0, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(70,30,40,.28)';
      c.lineWidth = Math.max(1, 0.022 * k);
      c.stroke();
      c.fillStyle = `rgba(255,255,255,${0.12 + 0.2 * open})`;
      c.beginPath();
      c.ellipse(pr * 1.05, -pr * 0.12, pr * 0.55, pr * 0.2, 0, 0, TAU);
      c.fill();
      c.restore();
    }
    const cr = (0.09 + 0.05 * open) * k;
    c.fillStyle = mix('#7d6a4a', '#ffcf3a', open);
    c.beginPath();
    c.arc(0, 0, cr, 0, TAU);
    c.fill();
    c.fillStyle = `rgba(150,80,10,${0.25 + 0.3 * open})`;
    for (let d = 0; d < 6; d++) {
      const a = (d / 6) * TAU;
      c.beginPath();
      c.arc(Math.cos(a) * cr * 0.55, Math.sin(a) * cr * 0.55, Math.max(0.8, cr * 0.14), 0, TAU);
      c.fill();
    }
    c.fillStyle = 'rgba(255,255,255,.45)';
    c.beginPath();
    c.arc(-cr * 0.3, -cr * 0.35, cr * 0.28, 0, TAU);
    c.fill();
    c.restore();
    c.lineCap = 'butt';
  }

  private pot(c: CanvasRenderingContext2D, x: number, g: number, gv: GoalView, i: number, time: number) {
    const k = this.k;
    const px = this.sx(x);
    const gy = this.sy(g);
    const top = this.sy(g - POT_RIM);
    const w = POT_HALF * k;
    if (gv.bloom > 0) {
      c.save();
      const s = Math.min(1, gv.bloom);
      c.translate(px, top);
      c.scale(s, s);
      c.translate(-px, -top);
      this.flower(c, x, g - POT_RIM + 0.05, { bloom: gv.bloom, drink: 1 }, i + 2, time);
      c.restore();
    }
    const grd = c.createLinearGradient(px - w, 0, px + w, 0);
    grd.addColorStop(0, '#c4612f');
    grd.addColorStop(0.5, '#e07b45');
    grd.addColorStop(1, '#a84f24');
    c.fillStyle = grd;
    c.beginPath();
    c.moveTo(px - w, top + 0.12 * k);
    c.lineTo(px + w, top + 0.12 * k);
    c.lineTo(px + w * 0.72, gy);
    c.lineTo(px - w * 0.72, gy);
    c.closePath();
    c.fill();
    c.fillStyle = '#d06a38';
    c.beginPath();
    c.roundRect(px - w - 0.06 * k, top, 2 * w + 0.12 * k, 0.2 * k, 0.06 * k);
    c.fill();
    c.strokeStyle = '#8a3d1a';
    c.lineWidth = Math.max(1, 0.035 * k);
    c.stroke();
    c.fillStyle = '#4a2c16';
    c.beginPath();
    c.ellipse(px, top + 0.06 * k, w * 0.9, 0.06 * k, 0, 0, TAU);
    c.fill();
  }

  private drop(c: CanvasRenderingContext2D, d: DropView) {
    const k = this.k;
    const sp = Math.hypot(d.vx, d.vy) || 1;
    const ux = d.vx / sp;
    const uy = d.vy / sp;
    const x = this.sx(d.x);
    const y = this.sy(d.y);
    const r = Math.max(3, 0.115 * k);
    const len = Math.min(2.2, 0.25 + sp * 0.06) * r;
    // Soft halo first, so a jet reads as one thick stream rather than beads.
    c.fillStyle = 'rgba(150,210,250,.35)';
    c.beginPath();
    c.arc(x - ux * len * 0.4, y - uy * len * 0.4, r * 1.75, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(52,146,222,.97)';
    c.beginPath();
    c.moveTo(x - ux * (r + len) , y - uy * (r + len));
    c.lineTo(x - uy * r, y + ux * r);
    c.arc(x, y, r, Math.atan2(ux, -uy), Math.atan2(ux, -uy) + Math.PI, true);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(230,248,255,.95)';
    c.beginPath();
    c.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, TAU);
    c.fill();
  }

  private seed(c: CanvasRenderingContext2D, x: number, y: number, a: number) {
    const k = this.k;
    c.save();
    c.translate(this.sx(x), this.sy(y));
    c.rotate(a);
    const r = SEED_R * k;
    const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    g.addColorStop(0, '#f2c46d');
    g.addColorStop(1, '#a86a22');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, r, r * 0.92, 0, 0, TAU);
    c.fill();
    c.strokeStyle = '#6e4314';
    c.lineWidth = Math.max(1, 0.04 * k);
    c.stroke();
    c.beginPath();
    c.moveTo(-r * 0.6, 0);
    c.quadraticCurveTo(0, -r * 0.3, r * 0.6, 0);
    c.stroke();
    c.restore();
  }

  // ---------- labels ----------

  fontPx(scale = 0.42) {
    return Math.max(13, Math.min(22, scale * this.k));
  }

  /** Requirement badge on each device: arrow + speed. */
  private badge(c: CanvasRenderingContext2D, i: number, st: DrawState) {
    const lv = this.lv!;
    const d = lv.devices[i];
    const G = ground(lv);
    const fs = this.fontPx();
    const text = d.kind === 'gate' ? '' : speedLabel(frac(d.speed[0], d.speed[1]));
    c.font = `600 ${fs}px ${FONT}`;
    const tw = text ? c.measureText(text).width : 0;
    const iw = fs * 1.15;
    const pad = fs * 0.35;
    const w = iw + (text ? tw + pad * 0.6 : 0) + pad * 2;
    const h = fs * 1.55;
    let cx: number;
    let cy: number;
    if (d.kind === 'pump') {
      cx = this.sx(d.x);
      cy = (this.sy(panelBottom(lv)) + this.sy(G - NOZZLE_UP)) / 2 + 0.1 * this.k;
    } else if (d.kind === 'conveyor') {
      const e = beltEnds(d);
      cx = this.sx((e.back + e.front) / 2);
      cy = this.sy(G - BELT_UP) + 0.3 * this.k + h * 0.55 + 0.1 * this.k;
    } else {
      cx = this.sx(d.gx);
      cy = this.sy(G - 1.3);
    }
    const st0 = st.mech.devices[i];
    const okNow = st.diag != null && st0?.ok;
    c.fillStyle = okNow ? '#e8ffe0' : '#fff8e6';
    c.strokeStyle = okNow ? '#2f8f3a' : '#6b4a22';
    c.lineWidth = Math.max(1.5, fs * 0.1);
    c.beginPath();
    c.roundRect(cx - w / 2, cy - h / 2, w, h, h * 0.4);
    c.fill();
    c.stroke();
    const ix = cx - w / 2 + pad + iw / 2;
    this.dirIcon(c, ix, cy, iw * 0.42, d.dir, '#2b2419');
    if (text) {
      c.fillStyle = '#2b2419';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillText(text, ix + iw / 2 + pad * 0.6, cy + fs * 0.04);
    }
  }

  /** Curved arrow: clockwise (+1) or counter-clockwise (-1). */
  dirIcon(c: CanvasRenderingContext2D, x: number, y: number, r: number, dir: number, color: string) {
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = Math.max(2, r * 0.32);
    c.lineCap = 'round';
    const a0 = -Math.PI * 0.85;
    const a1 = Math.PI * 0.55;
    c.beginPath();
    if (dir > 0) c.arc(x, y, r, a0, a1, false);
    else c.arc(x, y, r, Math.PI - a0, Math.PI - a1, true);
    c.stroke();
    const end = dir > 0 ? a1 : Math.PI - a1;
    const ex = x + Math.cos(end) * r;
    const ey = y + Math.sin(end) * r;
    const tang = end + (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    const hl = r * 0.75;
    c.beginPath();
    c.moveTo(ex + Math.cos(tang) * hl * 0.6, ey + Math.sin(tang) * hl * 0.6);
    c.lineTo(ex + Math.cos(tang + 2.4) * hl, ey + Math.sin(tang + 2.4) * hl);
    c.lineTo(ex + Math.cos(tang - 2.4) * hl, ey + Math.sin(tang - 2.4) * hl);
    c.closePath();
    c.fill();
    c.lineCap = 'butt';
  }

  private diagBubble(c: CanvasRenderingContext2D, dg: Diag) {
    const lv = this.lv!;
    const d = lv.devices[dg.dev];
    const fs = this.fontPx(0.4);
    c.font = `600 ${fs}px ${FONT}`;
    const tw = c.measureText(dg.text).width;
    const w = tw + fs * 1.2;
    const h = fs * 1.6;
    const gx = d.kind === 'gate' ? d.gx : d.x;
    const cx = Math.max(w / 2 + 4, Math.min(this.W - w / 2 - 4, this.sx(gx)));
    const cy = this.sy(ground(lv)) + 0.5 * this.k + h / 2;
    c.fillStyle = dg.good ? '#3aa655' : '#e2574c';
    c.beginPath();
    c.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
    c.fill();
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(dg.text, cx, cy + fs * 0.04);
  }

  /** CSS-pixel centre of a peg. */
  pegXY(x: number, y: number) {
    return { x: this.sx(x), y: this.sy(y) };
  }
  slotXY(i: number) {
    const s = this.lv!.slots![i];
    return { x: this.sx(s.x), y: this.sy(ground(this.lv!) - s.up) };
  }
}

export type { Frac };
