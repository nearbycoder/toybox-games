import { SaveStore } from '@core/save';
import { ALL, parOf, type LevelDef } from './levels/levels';

export interface LevelSave {
  stars: number; // best stars, 0 if never solved
  bricks?: number; // fewest bricks in a solving program
  steps?: number; // fewest steps in a solving run
  prog?: string; // the program as last edited
}

export interface SaveData {
  v: 1;
  sfx: boolean;
  music: boolean;
  speed: number;
  levels: Record<string, LevelSave>;
  last?: string;
}

const fresh = (): SaveData => ({ v: 1, sfx: true, music: true, speed: 1, levels: {} });

export class Progress {
  private store = new SaveStore<SaveData>('assemblyarm.v1', fresh);
  d: SaveData = fresh();

  load() {
    this.d = this.store.load();
    return this.d;
  }

  save(immediate = false) {
    this.store.update(() => {}, immediate);
  }

  lv(id: string): LevelSave {
    return (this.d.levels[id] ??= { stars: 0 });
  }

  solved(id: string) {
    return (this.d.levels[id]?.stars ?? 0) > 0;
  }

  get solvedCount() {
    return ALL.filter((d) => this.solved(d.id)).length;
  }

  get starCount() {
    return ALL.reduce((n, d) => n + (this.d.levels[d.id]?.stars ?? 0), 0);
  }

  /** Open if all but at most two of the earlier levels are solved. */
  unlocked(i: number) {
    let unsolved = 0;
    for (let j = 0; j < i; j++) if (!this.solved(ALL[j].id)) unsolved++;
    return unsolved <= 2;
  }

  /** The level to continue with: the first unsolved open one, else the last played. */
  nextLevel(): number {
    const i = ALL.findIndex((d, k) => !this.solved(d.id) && this.unlocked(k));
    if (i >= 0) return i;
    const last = ALL.findIndex((d) => d.id === this.d.last);
    return last >= 0 ? last : 0;
  }

  setProgram(id: string, prog: string) {
    this.lv(id).prog = prog;
    this.save();
  }

  /** Record a solve. Returns the stars earned this time and whether anything improved. */
  record(def: LevelDef, bricks: number, steps: number) {
    const par = parOf(def);
    const stars = 1 + (bricks <= par.bricks ? 1 : 0) + (steps <= par.steps ? 1 : 0);
    const s = this.lv(def.id);
    const before = { ...s };
    s.stars = Math.max(s.stars, stars);
    s.bricks = Math.min(s.bricks ?? Infinity, bricks);
    s.steps = Math.min(s.steps ?? Infinity, steps);
    this.save(true);
    return { stars, firstSolve: before.stars === 0, moreStars: stars > before.stars, par };
  }
}
