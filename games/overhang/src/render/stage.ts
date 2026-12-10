// One full-window canvas behind the DOM UI. Layers draw in order; the canvas
// is only repainted when a layer asks for it (something changed or moves).

export interface Layer {
  /** Draw in CSS pixels. Return true while animating (repaint next frame). */
  draw(ctx: CanvasRenderingContext2D, now: number): boolean;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  layers: Layer[] = [];
  private dirty = true;
  private running = false;

  constructor(parent: HTMLElement, cls = "stage-canvas") {
    this.canvas = document.createElement('canvas');
    this.canvas.className = cls;
    parent.append(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    this.ctx = ctx;
  }

  resize(w: number, h: number) {
    // Cap the backing store on very dense screens (phones at DPR 3).
    this.dpr = Math.min(window.devicePixelRatio || 1, w * h > 600000 ? 2 : 2.5);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = (t: number) => {
      if (this.dirty) this.paint(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private paint(now: number) {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    let again = false;
    for (const l of this.layers) {
      ctx.save();
      if (l.draw(ctx, now)) again = true;
      ctx.restore();
    }
    this.dirty = again;
  }
}
