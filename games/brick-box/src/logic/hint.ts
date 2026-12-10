import type { Action, BoxState, GearKind, ItemKind } from './types.ts';
import { MESH_TOL, radius } from './gears.ts';
import { apply, Box, cloneState, freshState } from './state.ts';

/** What the hint should point at. */
export type Hint =
  | { t: 'take'; id: string }
  | { t: 'place'; item: string; socket: string }
  | { t: 'remove'; socket: string }
  | { t: 'flip'; socket: string }
  | { t: 'use'; id: string }
  | { t: 'open'; door: string };

interface Step {
  a: Action;
  /** State right after this step in the stored solution. */
  after: BoxState;
  /** Latches this step released in the stored solution. */
  fires: string[];
}

/** Replays the stored solution once, then answers "what next?" for any state. */
export class Hinter {
  private steps: Step[] = [];
  private box: Box;

  constructor(box: Box) {
    this.box = box;
    const s = freshState();
    for (const a of box.def.solution) {
      const r = apply(box, s, a);
      const fires = r.events.flatMap((e) => (e.e === 'latch' ? [e.id] : []));
      this.steps.push({ a, after: cloneState(s), fires });
    }
  }

  private mechDone(s: BoxState, mech: string): boolean {
    const ls = [...this.box.latchMech.entries()].filter(([, m]) => m === mech).map(([l]) => l);
    return ls.length > 0 && ls.every((l) => s.fired.includes(l));
  }

  private kindIn(s: BoxState, socket: string): ItemKind | null {
    const it = s.sockets[socket];
    return it ? this.box.kind(it) : null;
  }

  /** Sockets in the same pan (or just the socket itself). */
  private family(socket: string): string[] {
    const g = this.box.sockets.get(socket)?.group;
    return g ? [...this.box.sockets.values()].filter((x) => x.group === g).map((x) => x.id) : [socket];
  }

  private satisfied(s: BoxState, st: Step, i: number): boolean {
    const a = st.a;
    switch (a.t) {
      case 'take':
        return s.taken.includes(a.id);
      case 'open':
        return s.open.includes(a.door);
      case 'use':
        return st.fires.length > 0 && st.fires.every((l) => s.fired.includes(l));
      case 'flip': {
        const m = this.box.sockets.get(a.socket)!.mech;
        if (this.mechDone(s, m)) return true;
        return s.sockets[a.socket] != null && s.flip[a.socket] === st.after.flip[a.socket];
      }
      case 'place': {
        const sid = this.box.resolveSocket(this.steps[i - 1]?.after ?? freshState(), a.socket) ?? a.socket;
        const m = this.box.sockets.get(sid)!.mech;
        if (this.mechDone(s, m)) return true;
        const want = this.box.kind(a.item);
        return this.family(sid).some((x) => this.kindIn(s, x) === want);
      }
      case 'remove': {
        if (!s.sockets[a.socket]) return true;
        // Done once the step that needed the freed piece is done.
        const item = (i > 0 ? this.steps[i - 1].after : freshState()).sockets[a.socket];
        const next = this.steps.slice(i + 1).find((x) => x.a.t === 'place' && x.a.item === item);
        if (!next) return false;
        const ni = this.steps.indexOf(next);
        return this.satisfied(s, next, ni);
      }
    }
  }

  /** The next thing to do from state `s`, or null when the box is done. */
  next(s: BoxState): Hint | null {
    if (s.done) return null;
    for (let i = 0; i < this.steps.length; i++) {
      const st = this.steps[i];
      if (this.satisfied(s, st, i)) continue;
      return this.fix(s, st, i);
    }
    return null;
  }

  private findItem(s: BoxState, kind: ItemKind, prefer: string): Hint | null {
    if (s.tray.includes(prefer)) return null;
    const inTray = s.tray.find((x) => this.box.kind(x) === kind);
    if (inTray) return null;
    // It's sitting in some socket: take it back out.
    const where = Object.keys(s.sockets).find((k) => s.sockets[k] === prefer) ?? Object.keys(s.sockets).find((k) => this.box.kind(s.sockets[k]) === kind);
    if (where) return { t: 'remove', socket: where };
    const loose = [...this.box.pickups.values()].find((p) => p.kind === kind && this.box.pickupReachable(s, p.id));
    if (loose) return { t: 'take', id: loose.id };
    return null;
  }

  private fix(s: BoxState, st: Step, i: number): Hint {
    const a = st.a;
    switch (a.t) {
      case 'take':
        return { t: 'take', id: a.id };
      case 'open':
        return { t: 'open', door: a.door };
      case 'flip':
        return { t: 'flip', socket: a.socket };
      case 'remove':
        return { t: 'remove', socket: a.socket };
      case 'place': {
        const kind = this.box.kind(a.item);
        const fam = this.family(this.box.resolveSocket(s, a.socket) ?? a.socket);
        // A wrong piece in the way (not in a pan: pans take anything).
        const target = fam.length === 1 ? fam[0] : (fam.find((x) => !s.sockets[x]) ?? fam[0]);
        if (fam.length === 1 && s.sockets[target] && this.kindIn(s, target) !== kind) return { t: 'remove', socket: target };
        const get = this.findItem(s, kind, a.item);
        if (get) return get;
        const item = s.tray.includes(a.item) ? a.item : s.tray.find((x) => this.box.kind(x) === kind)!;
        const socket = fam.length > 1 ? (this.box.sockets.get(fam[0])!.group ?? target) : target;
        // A gear on another peg in the way: take that one off first.
        const trial = apply(this.box, cloneState(s), { t: 'place', item, socket });
        if (!trial.ok) {
          const m = this.box.mechs.get(this.box.sockets.get(target)!.mech)!;
          if (m.type === 'gears') {
            const p = m.pegs.find((x) => x.id === target)!;
            const r = radius(kind as GearKind);
            const block = m.pegs.find((q) => {
              const it = s.sockets[q.id];
              if (!it || q.id === target) return false;
              const k = this.box.kind(it) as GearKind;
              return Math.hypot(q.u - p.u, q.v - p.v) < r + radius(k) - MESH_TOL;
            });
            if (block) return { t: 'remove', socket: block.id };
          }
        }
        return { t: 'place', item, socket };
      }
      case 'use': {
        // Before using it, clear any piece the solution doesn't have on this machine.
        const mech = a.id;
        const before = i > 0 ? this.steps[i - 1].after : freshState();
        for (const [sid, info] of this.box.sockets) {
          if (info.mech !== mech || info.group) continue;
          if (s.sockets[sid] && !before.sockets[sid]) return { t: 'remove', socket: sid };
        }
        for (const [sid, info] of this.box.sockets) {
          if (info.mech !== mech || info.accepts !== 'ramp') continue;
          if (s.sockets[sid] && before.sockets[sid] && s.flip[sid] !== before.flip[sid]) return { t: 'flip', socket: sid };
        }
        return { t: 'use', id: mech };
      }
    }
  }
}
