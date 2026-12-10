// Particles in world units: splashes, petals, sparkles, soil puffs, and a few
// butterflies once a level is solved. Fixed-size pool, no per-frame garbage.

export type FxKind = 'splash' | 'petal' | 'sparkle' | 'puff' | 'leaf' | 'ring';

interface P {
  on: boolean;
  kind: FxKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
}

interface Fly {
  x: number;
  y: number;
  t: number;
  phase: number;
  color: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  speed: number;
}

const POOL = 700;

export class Fx {
  private ps: P[] = Array.from({ length: POOL }, () => ({ on: false, kind: 'splash', x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 0.1, rot: 0, vr: 0, color: '#fff' }));
  private next = 0;
  flies: Fly[] = [];
  private seed = 12345;

  rnd() {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  clear() {
    for (const p of this.ps) p.on = false;
    this.flies = [];
  }

  add(kind: FxKind, x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, vr = 0) {
    const p = this.ps[this.next];
    this.next = (this.next + 1) % POOL;
    p.on = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.rot = this.rnd() * Math.PI * 2;
    p.vr = vr;
    p.color = color;
  }

  splash(x: number, y: number, n = 4, color = '#8fd6ff') {
    for (let i = 0; i < n; i++) this.add('splash', x, y - 0.02, (this.rnd() - 0.5) * 2.4, -1.2 - this.rnd() * 2.2, 0.35 + this.rnd() * 0.2, 0.035 + this.rnd() * 0.03, color);
  }
  puff(x: number, y: number, n = 6, color = '#b8875a') {
    for (let i = 0; i < n; i++) this.add('puff', x, y, (this.rnd() - 0.5) * 1.6, -0.4 - this.rnd() * 0.9, 0.5 + this.rnd() * 0.3, 0.08 + this.rnd() * 0.08, color);
  }
  bloom(x: number, y: number, colors: string[], n = 22) {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const s = 1.2 + this.rnd() * 2.6;
      this.add('petal', x, y, Math.cos(a) * s, Math.sin(a) * s - 2, 1.1 + this.rnd() * 0.6, 0.09 + this.rnd() * 0.07, colors[i % colors.length], (this.rnd() - 0.5) * 10);
    }
    for (let i = 0; i < 10; i++) {
      const a = this.rnd() * Math.PI * 2;
      this.add('sparkle', x + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3, Math.cos(a) * 1.4, Math.sin(a) * 1.4 - 0.6, 0.7 + this.rnd() * 0.4, 0.08 + this.rnd() * 0.08, '#fff6c8');
    }
    this.add('ring', x, y, 0, 0, 0.6, 0.2, '#ffffff');
  }
  sparkles(x: number, y: number, n = 6, color = '#fff6c8') {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const s = 0.5 + this.rnd() * 1.4;
      this.add('sparkle', x, y, Math.cos(a) * s, Math.sin(a) * s, 0.45 + this.rnd() * 0.3, 0.06 + this.rnd() * 0.06, color);
    }
  }
  ring(x: number, y: number, color = '#ffffff', size = 0.2) {
    this.add('ring', x, y, 0, 0, 0.45, size, color);
  }

  addFly(cx: number, cy: number, rx: number, ry: number, color: string) {
    if (this.flies.length >= 4) return;
    this.flies.push({ x: cx, y: cy, t: this.rnd() * 10, phase: this.rnd() * 6, color, cx, cy, rx, ry, speed: 0.35 + this.rnd() * 0.25 });
  }

  update(dt: number) {
    for (const p of this.ps) {
      if (!p.on) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.on = false;
        continue;
      }
      const grav = p.kind === 'splash' ? 14 : p.kind === 'petal' ? 3.2 : p.kind === 'leaf' ? 1.5 : p.kind === 'puff' ? -0.6 : 0;
      p.vy += grav * dt;
      if (p.kind === 'petal' || p.kind === 'leaf') {
        p.vx *= 1 - 1.6 * dt;
        p.vy *= 1 - 1.2 * dt;
      }
      if (p.kind === 'sparkle') {
        p.vx *= 1 - 3 * dt;
        p.vy *= 1 - 3 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (const f of this.flies) {
      f.t += dt * f.speed;
      f.x = f.cx + Math.sin(f.t * 1.3 + f.phase) * f.rx;
      f.y = f.cy + Math.sin(f.t * 2.1 + f.phase * 0.7) * f.ry;
    }
  }

  get active() {
    return this.ps.some((p) => p.on);
  }

  draw(ctx: CanvasRenderingContext2D, k: number, sx: (x: number) => number, sy: (y: number) => number, time: number) {
    for (const p of this.ps) {
      if (!p.on) continue;
      const u = p.age / p.life;
      const x = sx(p.x);
      const y = sy(p.y);
      const s = p.size * k;
      ctx.globalAlpha = p.kind === 'puff' ? 0.5 * (1 - u) : 1 - u * u;
      if (p.kind === 'splash') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(x, y, s, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'petal' || p.kind === 'leaf') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot * 1.7)));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, s, s * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'sparkle') {
        ctx.fillStyle = p.color;
        star(ctx, x, y, s * (1 - u * 0.5), p.rot);
      } else if (p.kind === 'puff') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(x, y, s * (1 + u * 1.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.5, 0.06 * k * (1 - u));
        ctx.beginPath();
        ctx.arc(x, y, (p.size + u * 0.9) * k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const f of this.flies) drawFly(ctx, sx(f.x), sy(f.y), k * 0.32, f.color, time * 14 + f.phase, Math.cos(f.t * 1.3 + f.phase));
  }
}

export function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i / 8) * Math.PI * 2;
    const rr = i % 2 ? r * 0.38 : r;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

function drawFly(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, flap: number, dir: number) {
  const w = Math.abs(Math.sin(flap)) * 0.8 + 0.2;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir >= 0 ? 1 : -1, 1);
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(60,40,30,.55)';
  ctx.lineWidth = Math.max(1, s * 0.08);
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(-s * 0.1, sgn * s * 0.05, s * 0.55 * w, s * 0.42, sgn * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#3d2b1f';
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.3, s * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
