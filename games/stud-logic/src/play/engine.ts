import type { App } from '../app';
import type { Puzzle } from '../catalog';
import { Stage } from '../render/stage';
import { loadBricks, type BrickAssets } from '../render/assets';
import { BoardView, type Insets } from '../render/boardView';
import { ClueLayer } from '../render/clueLayer';
import { Session } from './session';

/** The 3D side: one renderer for the whole game, one board view at a time. */
export class Engine {
  readonly stage: Stage;
  readonly clue: ClueLayer;
  view: BoardView | null = null;
  session: Session | null = null;
  private canvas: HTMLCanvasElement;
  private orbit: { x: number; y: number; id: number } | null = null;

  static async create(app: App): Promise<Engine> {
    const assets = await loadBricks('./models/plate_1x1.glb');
    return new Engine(app, assets);
  }

  private constructor(
    private app: App,
    private assets: BrickAssets,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'gl';
    app.stageEl.append(this.canvas);
    this.stage = new Stage(this.canvas);
    this.clue = new ClueLayer(app.stageEl);
    this.stage.onBeforeRender = () => this.beforeRender();
    this.resize(window.innerWidth, window.innerHeight);

    // Drag to orbit any finished relief (title backdrop or solved puzzle).
    app.stageEl.addEventListener('pointerdown', (e) => {
      if (!this.view?.inShowcase || this.session?.wantsPointer) return;
      this.orbit = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.orbit || e.pointerId !== this.orbit.id || !this.view) return;
      this.view.dragOrbit(e.clientX - this.orbit.x, e.clientY - this.orbit.y);
      this.orbit.x = e.clientX;
      this.orbit.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (this.orbit?.id === e.pointerId) this.orbit = null;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  private beforeRender() {
    const v = this.view;
    if (!v) {
      this.clue.clear();
      return;
    }
    v.updateCamera();
    const s = this.session;
    if (s) this.clue.draw(v, s.board, v.inShowcase ? null : s.hoverCell);
    else this.clue.clear();
  }

  resize(w: number, h: number) {
    this.stage.resize(w, h);
    this.clue.resize(w, h);
  }

  private setView(p: Puzzle): BoardView {
    this.view?.dispose();
    this.view = new BoardView(this.stage, this.assets, p);
    this.stage.request();
    return this.view;
  }

  /** The finished relief behind the title. */
  backdrop(p: Puzzle) {
    this.endSession();
    const v = this.setView(p);
    v.presentSolved();
    this.canvas.classList.add('backdrop');
  }

  setBackdropInsets(ins: Insets) {
    this.view?.setInsets(ins);
  }

  clearView() {
    this.endSession();
    this.view?.dispose();
    this.view = null;
    this.stage.request();
  }

  play(p: Puzzle, daily: boolean): Session {
    this.endSession();
    this.canvas.classList.remove('backdrop');
    const v = this.setView(p);
    this.session = new Session(this.app, this, v, p, daily);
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
