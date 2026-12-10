import { Stage, type Insets } from './render/stage.ts';
import { Board } from './render/board.ts';
import { Thumbs } from './render/thumbs.ts';
import { Session } from './play/session.ts';
import { Solver } from './logic/solver.ts';
import { byId, ALL } from './catalog.ts';
import type { App, PlayTarget } from './app.ts';

/** The 3D side of the game: stage, board, tray thumbnails, the play session and the title's demo. */
export class Engine {
  readonly stage: Stage;
  readonly board: Board;
  readonly thumbs: Thumbs;
  session: Session | null = null;
  private attractRun = 0;

  private constructor(readonly app: App) {
    const canvas = document.createElement('canvas');
    canvas.className = 'gl';
    app.stageEl.append(canvas);
    this.stage = new Stage(canvas);
    this.board = new Board(this.stage);
    this.thumbs = new Thumbs(160);
    this.stage.onCameraSettle = () => this.session?.onCameraSettle();
    this.stage.onCameraMove = () => this.session?.onCameraMove();
    this.resize(window.innerWidth, window.innerHeight);
    // Automated tests drive the game through this handle.
    if (new URLSearchParams(location.search).has('test')) (window as unknown as { __ss: Engine }).__ss = this;
  }

  static async create(app: App): Promise<Engine> {
    return new Engine(app);
  }

  resize(w: number, h: number) {
    this.stage.resize(w, h);
    this.session?.relayout();
  }

  // ---------- title demo ----------

  /** The title's backdrop: a puzzle that assembles itself, locks, and starts over. */
  attract(ins: Insets) {
    const run = ++this.attractRun;
    const entry = byId.get('j2') ?? ALL[Math.min(4, ALL.length - 1)];
    const p = entry.puzzle;
    const sol = new Solver(p).analyze().solution;
    this.board.load(p, 0);
    this.stage.setInsets(ins);
    this.stage.zoom = 1;
    this.stage.yaw = 0.62;
    this.stage.pitch = 0.55;
    this.stage.placeCamera();
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let yaw = this.stage.yaw;
    const drift = (dt: number) => {
      if (run !== this.attractRun) return false;
      yaw += dt * 0.12;
      this.stage.yaw = yaw;
      this.stage.placeCamera();
      return true;
    };
    this.stage.add(drift);
    void (async () => {
      while (run === this.attractRun) {
        await sleep(700);
        for (const m of sol) {
          if (run !== this.attractRun) return;
          await this.board.slideIn(m.piece, m.dir);
          await sleep(320);
        }
        if (run !== this.attractRun) return;
        await this.board.celebrate();
        await sleep(2400);
        if (run !== this.attractRun) return;
        this.board.stopSpin();
        this.board.load(p, 0);
        this.stage.setInsets(ins);
      }
    })();
  }

  stopAttract() {
    this.attractRun++;
    this.board.stopSpin();
    this.board.clear();
    this.stage.request();
  }

  // ---------- test hooks (used with ?test) ----------

  levelIds(): string[] {
    return ALL.map((e) => e.puzzle.id);
  }

  playId(id: string) {
    const e = byId.get(id);
    if (e) void this.app.play(e);
  }

  // ---------- play ----------

  startSession(t: PlayTarget) {
    this.stopAttract();
    this.endSession();
    this.session = new Session(this.app, this, t);
  }

  endSession() {
    this.session?.destroy();
    this.session = null;
  }
}
