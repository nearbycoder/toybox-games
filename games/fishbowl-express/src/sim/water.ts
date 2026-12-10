/**
 * Water in the bowl: a damped pendulum (the slosh angle) plus a vertical heave
 * spring, both driven by the bowl's real acceleration each physics step.
 * Water spills while either goes past the rim margin; the margin grows as the
 * bowl empties, so spilling limits itself. Units: angles in radians, heave in
 * bowl radii, velocities in units/s.
 */
export const WATER = {
  pendulumLen: 0.34,
  slosDamp: 2.4,
  heaveW2: 90,
  heaveDamp: 3.6,
  /** Heave kick per unit of downward squeeze (landings, bumps). */
  heaveKick: 0.5,
  /** Gentle float in low gravity (free fall). */
  heaveFloat: 0.05,
  marginA0: 0.3,
  marginA1: 1.25,
  marginH0: 0.16,
  marginH1: 1.0,
  spillA: 1.5,
  spillH: 2.6,
  dumpRate: 1.6,
  /** Spring mount under the bowl (both axes), per unit mass. */
  springTau: 0.2,
  springVis: 0.004,
  springDown: 0.26,
  springUp: 0.14,
  springSide: 0.18,
};

export class Water {
  fill = 1;
  psi = 0; // slosh angle relative to the bowl's up axis
  omega = 0;
  h = 0; // heave
  hv = 0;
  /** Water lost in the last step (for drops and sounds). */
  lastSpill = 0;
  /** Total impact squeeze seen last step (for the landing thud). */
  lastSqueeze = 0;
  /** Spring mount: offset along the cart's up (s) and right (q) axes. */
  sprung = false;
  /** Diagnostics: water lost to sloshing (angle) and heave. */
  lostA = 0;
  lostH = 0;
  s = 0;
  sv = 0;
  q = 0;
  qv = 0;
  private lpDown = 0;
  private lpSide = 0;
  private lpInit = false;
  private vPrev: { x: number; y: number } | null = null;

  /** Start moving without a kick (the plunger shove is smooth for the water). */
  prime(vx: number, vy: number) {
    this.vPrev = { x: vx, y: vy };
  }

  marginA() {
    return WATER.marginA0 + WATER.marginA1 * (1 - this.fill);
  }
  marginH() {
    return WATER.marginH0 + WATER.marginH1 * (1 - this.fill);
  }

  /**
   * One fixed step. v = bowl velocity (world), angle = bowl rotation about z,
   * g = gravity magnitude. Returns the fraction spilled this step.
   */
  step(dt: number, vx: number, vy: number, angle: number, g: number): number {
    const prev = this.vPrev ?? { x: vx, y: vy };
    this.vPrev = { x: vx, y: vy };
    const ax = (vx - prev.x) / dt;
    const ay = (vy - prev.y) / dt;
    // Effective gravity felt by the water, in world then bowl coordinates.
    const gx = -ax;
    const gy = -g - ay;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let lx = c * gx + s * gy; // along the bowl's right
    let down = -(-s * gx + c * gy); // squeeze toward the bowl's bottom
    if (this.sprung) {
      // Spring mount: the bowl feels a smoothed version of the cart's jolts
      // (first-order low-pass on both axes). s/q are the visible offsets.
      const W = WATER;
      const kf = Math.min(1, dt / W.springTau);
      if (!this.lpInit) {
        this.lpDown = down;
        this.lpSide = lx;
        this.lpInit = true;
      }
      this.lpDown += (down - this.lpDown) * kf;
      this.lpSide += (lx - this.lpSide) * kf;
      this.s = Math.max(-W.springDown, Math.min(W.springUp, -(down - this.lpDown) * W.springVis));
      this.q = Math.max(-W.springSide, Math.min(W.springSide, (lx - this.lpSide) * W.springVis));
      down = this.lpDown;
      lx = this.lpSide;
    }
    const ly = -down;
    const ge = Math.hypot(lx, ly);
    const target = Math.atan2(lx, Math.max(1e-3, down));
    // Slosh pendulum.
    const k = ge / WATER.pendulumLen;
    this.omega += (-k * Math.sin(this.psi - target) - WATER.slosDamp * this.omega) * dt;
    this.psi += this.omega * dt;
    if (Math.abs(this.psi) > 1.7) {
      this.psi = Math.sign(this.psi) * 1.7;
      this.omega = 0;
    }
    // Heave: pushed down hard by squeezes, floats gently in low gravity.
    const drive = down > g ? -(down - g) * WATER.heaveKick : (g - Math.max(0, down)) * WATER.heaveFloat;
    this.lastSqueeze = Math.max(0, down - g) * dt;
    this.hv += (drive - WATER.heaveW2 * this.h - WATER.heaveDamp * this.hv) * dt;
    this.h += this.hv * dt;
    // Spill past the margins.
    let rate = 0;
    const ea = Math.abs(this.psi) - this.marginA();
    if (ea > 0) {
      rate += WATER.spillA * ea;
      this.omega *= 1 - Math.min(0.5, 3 * dt);
    }
    const eh = this.h - this.marginH();
    if (eh > 0) {
      rate += WATER.spillH * eh;
      this.hv *= 1 - Math.min(0.5, 3 * dt);
    }
    // Upside down: it pours out.
    if (c < 0.1) rate += WATER.dumpRate * (0.1 - c);
    const lost = Math.min(this.fill, rate * dt);
    this.lostA += Math.min(lost, (ea > 0 ? WATER.spillA * ea : 0) * dt);
    this.lostH += Math.min(lost, (eh > 0 ? WATER.spillH * eh : 0) * dt);
    this.fill -= lost;
    this.lastSpill = lost;
    return lost;
  }
}
