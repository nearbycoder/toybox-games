import type {
  Accepts,
  Action,
  BalanceDef,
  BoxDef,
  BoxState,
  BrickKind,
  Ev,
  GearKind,
  GearsDef,
  ItemKind,
  MarbleDef,
  MechDef,
  PickupDef,
} from './types.ts';
import { clashes, gearNodes, runTrain } from './gears.ts';

export const WEIGHT: Record<BrickKind, number> = { b1x1: 1, b1x2: 2, b1x3: 3, b1x4: 4, b2x2: 4 };
const BRICKS = new Set<string>(['b1x1', 'b1x2', 'b1x3', 'b1x4', 'b2x2']);
const GEARS = new Set<string>(['gS', 'gM', 'gL']);
export const isBrick = (k: ItemKind): k is BrickKind => BRICKS.has(k);
export const isGear = (k: ItemKind): k is GearKind => GEARS.has(k);

export function freshState(): BoxState {
  return { taken: [], tray: [], sockets: {}, flip: {}, fired: [], open: [], cups: {}, done: false };
}

export function cloneState(s: BoxState): BoxState {
  return JSON.parse(JSON.stringify(s));
}

/** A socket on a mechanism: where it is is the view's business; this is what it takes. */
export interface SocketInfo {
  id: string;
  mech: string;
  accepts: Accepts;
  /** Balance pans: tap the pan, the brick goes in the first free slot. */
  group?: string;
}

/** Fast lookups over a box definition. */
export class Box {
  readonly pickups = new Map<string, PickupDef>();
  readonly mechs = new Map<string, MechDef>();
  readonly sockets = new Map<string, SocketInfo>();
  /** Door → latches that must all be released before it opens. */
  readonly latches = new Map<string, string[]>();
  /** Latch id → the mechanism that owns it. */
  readonly latchMech = new Map<string, string>();
  /** Latch id → doors it opens. */
  readonly latchOpens = new Map<string, string[]>();

  readonly def: BoxDef;

  constructor(def: BoxDef) {
    this.def = def;
    for (const p of def.pickups) this.pickups.set(p.id, p);
    for (const m of def.mechs) {
      this.mechs.set(m.id, m);
      const add = (id: string, accepts: Accepts, group?: string) => this.sockets.set(id, { id, mech: m.id, accepts, group });
      const latch = (id: string, opens: string[]) => {
        this.latchMech.set(id, m.id);
        this.latchOpens.set(id, opens);
        for (const d of opens) this.latches.set(d, [...(this.latches.get(d) ?? []), id]);
      };
      switch (m.type) {
        case 'lever':
        case 'winch':
          add(`${m.id}.handle`, m.handle);
          latch(m.id, m.opens);
          break;
        case 'gears':
          if (m.crank.handle) add(`${m.id}.handle`, m.crank.handle);
          for (const p of m.pegs) add(p.id, 'gear');
          for (const o of m.outs) latch(o.id, o.opens);
          break;
        case 'slider':
          for (const g of m.gaps) add(g.id, `b1x${g.len}` as BrickKind);
          latch(m.id, m.opens);
          break;
        case 'balance':
          for (let i = 0; i < m.slots; i++) add(`${m.id}.s${i}`, 'brick', `${m.id}.pan`);
          latch(m.id, m.opens);
          break;
        case 'marble':
          add(`${m.id}.holder`, 'marble');
          for (const c of m.cells) if (c.socket) add(c.socket, 'ramp');
          latch(m.id, m.opens);
          break;
        case 'rod':
          for (const g of m.gaps) add(g.id, 'rod');
          latch(m.id, m.opens);
          break;
      }
    }
  }

  kind(item: string): ItemKind {
    return this.pickups.get(item)!.kind;
  }

  door(id: string) {
    return this.def.doors.find((d) => d.id === id)!;
  }

  /** Can the player reach this pickup / mechanism right now? */
  reachable(s: BoxState, within?: string): boolean {
    return !within || s.open.includes(within);
  }

  pickupReachable(s: BoxState, id: string): boolean {
    const p = this.pickups.get(id);
    return !!p && !s.taken.includes(id) && this.reachable(s, p.in);
  }

  fits(accepts: Accepts, kind: ItemKind): boolean {
    if (accepts === 'brick') return isBrick(kind);
    if (accepts === 'gear') return isGear(kind);
    return accepts === kind;
  }

  /** The socket a tap on `target` with `item` should fill (pans pick a free slot). */
  resolveSocket(s: BoxState, target: string): string | null {
    const info = this.sockets.get(target);
    if (info) return info.id;
    // A pan group id: first free slot.
    for (const so of this.sockets.values()) if (so.group === target && !s.sockets[so.id]) return so.id;
    return null;
  }

  panWeight(s: BoxState, m: BalanceDef): number {
    let w = 0;
    for (let i = 0; i < m.slots; i++) {
      const it = s.sockets[`${m.id}.s${i}`];
      if (it) w += WEIGHT[this.kind(it) as BrickKind] ?? 0;
    }
    return w;
  }

  counterWeight(m: BalanceDef): number {
    return m.counter.reduce((a, k) => a + WEIGHT[k], 0);
  }

  balanceTilt(s: BoxState, m: BalanceDef): number {
    if (s.fired.includes(m.id)) return 1;
    const d = this.panWeight(s, m) - this.counterWeight(m);
    if (d > 0) return 1;
    return Math.max(-1, d / Math.max(1, this.counterWeight(m)));
  }

  gearKindOf = (item: string): GearKind | null => {
    const k = this.kind(item);
    return isGear(k) ? k : null;
  };

  /** Where a marble dropped now would go. */
  marblePath(s: BoxState, m: MarbleDef) {
    let col = m.start;
    const path: { r: number; from: number; to: number }[] = [];
    for (let r = 0; r < m.rows; r++) {
      const cell = m.cells.find((c) => c.r === r && c.k === col);
      let dir = 0;
      if (cell?.fixed) dir = cell.fixed === 'R' ? 1 : -1;
      else if (cell?.socket && s.sockets[cell.socket]) dir = (s.flip[cell.socket] ?? cell.dir ?? 'R') === 'R' ? 1 : -1;
      const to = Math.max(0, Math.min(m.lanes - 1, col + dir));
      path.push({ r, from: col, to });
      col = to;
    }
    return { path, end: col, goal: col === m.goal };
  }
}

export interface Result {
  ok: boolean;
  events: Ev[];
}

/** Apply one player action. Mutates `s`. */
export function apply(box: Box, s: BoxState, a: Action): Result {
  const ev: Ev[] = [];
  const fail = (why: Extract<Ev, { e: 'denied' }>['why'], target: string): Result => ({ ok: false, events: [{ e: 'denied', why, target }] });

  const fire = (latch: string) => {
    if (s.fired.includes(latch)) return;
    s.fired.push(latch);
    ev.push({ e: 'latch', id: latch, mech: box.latchMech.get(latch) ?? latch });
    for (const d of box.latchOpens.get(latch) ?? []) {
      const need = box.latches.get(d) ?? [];
      if (!s.open.includes(d) && need.every((l) => s.fired.includes(l))) {
        s.open.push(d);
        ev.push({ e: 'door', id: d });
      }
    }
  };

  const checkBalances = (touched: string) => {
    const m = box.mechs.get(touched);
    if (!m || m.type !== 'balance') return;
    const tilt = box.balanceTilt(s, m);
    const ok = tilt >= 1;
    ev.push({ e: 'balance', id: m.id, tilt, ok });
    if (ok) fire(m.id);
  };

  switch (a.t) {
    case 'take': {
      if (!box.pickupReachable(s, a.id)) return fail('reach', a.id);
      s.taken.push(a.id);
      ev.push({ e: 'take', id: a.id });
      if (box.kind(a.id) === 'trophy') {
        s.done = true;
        ev.push({ e: 'complete' });
      } else s.tray.push(a.id);
      return { ok: true, events: ev };
    }

    case 'place': {
      const sid = box.resolveSocket(s, a.socket);
      if (!sid) return fail('full', a.socket);
      const info = box.sockets.get(sid)!;
      const m = box.mechs.get(info.mech)!;
      if (!box.reachable(s, m.within)) return fail('reach', sid);
      if (!s.tray.includes(a.item)) return fail('reach', a.item);
      if (s.sockets[sid]) return fail('full', sid);
      const kind = box.kind(a.item);
      if (!box.fits(info.accepts, kind)) return fail('nofit', sid);
      if (m.type === 'gears' && isGear(kind)) {
        const c = clashes(m, gearNodes(m, s, box.gearKindOf), sid, kind);
        if (c) return fail('clash', sid);
      }
      if (m.type === 'marble' && s.fired.includes(m.id) && info.accepts === 'marble') return fail('full', sid);
      s.tray = s.tray.filter((x) => x !== a.item);
      s.sockets[sid] = a.item;
      if (info.accepts === 'ramp' && m.type === 'marble') {
        const cell = m.cells.find((c) => c.socket === sid);
        s.flip[sid] = cell?.dir ?? 'R';
      }
      ev.push({ e: 'place', item: a.item, socket: sid });
      checkBalances(m.id);
      return { ok: true, events: ev };
    }

    case 'remove': {
      const item = s.sockets[a.socket];
      const info = box.sockets.get(a.socket);
      if (!item || !info) return fail('reach', a.socket);
      const m = box.mechs.get(info.mech)!;
      if (!box.reachable(s, m.within)) return fail('reach', a.socket);
      delete s.sockets[a.socket];
      delete s.flip[a.socket];
      s.tray.push(item);
      ev.push({ e: 'remove', item, socket: a.socket });
      checkBalances(m.id);
      return { ok: true, events: ev };
    }

    case 'flip': {
      const info = box.sockets.get(a.socket);
      if (!info || info.accepts !== 'ramp' || !s.sockets[a.socket]) return fail('fixed', a.socket);
      const m = box.mechs.get(info.mech)!;
      if (!box.reachable(s, m.within)) return fail('reach', a.socket);
      const dir = s.flip[a.socket] === 'L' ? 'R' : 'L';
      s.flip[a.socket] = dir;
      ev.push({ e: 'flip', socket: a.socket, dir });
      return { ok: true, events: ev };
    }

    case 'open': {
      const d = box.def.doors.find((x) => x.id === a.door);
      if (!d) return fail('reach', a.door);
      if (s.open.includes(d.id)) return { ok: true, events: [] };
      if (!d.free) return fail('locked', d.id);
      s.open.push(d.id);
      ev.push({ e: 'door', id: d.id });
      return { ok: true, events: ev };
    }

    case 'use': {
      const m = box.mechs.get(a.id);
      if (!m) return fail('reach', a.id);
      if (!box.reachable(s, m.within)) return fail('reach', a.id);
      switch (m.type) {
        case 'lever':
        case 'winch': {
          const ok = !!s.sockets[`${m.id}.handle`];
          ev.push(m.type === 'lever' ? { e: 'lever', id: m.id, ok } : { e: 'winch', id: m.id, ok });
          if (ok) fire(m.id);
          return { ok: true, events: ev };
        }
        case 'gears':
          return { ok: true, events: [...useGears(box, s, m, fire), ...ev] };
        case 'slider': {
          const gaps = [...m.gaps].sort((x, y) => x.u - y.u);
          const open = gaps.find((g) => !s.sockets[g.id]);
          const ok = !open;
          ev.push({ e: 'slider', id: m.id, ok, stopAt: open ? open.u : m.u1 });
          if (ok) fire(m.id);
          return { ok: true, events: ev };
        }
        case 'rod': {
          const gaps = [...m.gaps].sort((x, y) => x.v - y.v);
          const open = gaps.find((g) => !s.sockets[g.id]);
          const ok = !open;
          ev.push({ e: 'rod', id: m.id, ok, stopAt: open ? open.v : m.v1 });
          if (ok) fire(m.id);
          return { ok: true, events: ev };
        }
        case 'marble': {
          const holder = `${m.id}.holder`;
          const marble = s.sockets[holder];
          if (!marble) {
            ev.push({ e: 'marble', id: m.id, result: 'empty', path: [], end: m.start });
            return { ok: true, events: ev };
          }
          const run = box.marblePath(s, m);
          delete s.sockets[holder];
          if (run.goal) {
            s.cups[m.id] = marble;
            ev.push({ e: 'marble', id: m.id, result: 'goal', path: run.path, end: run.end });
            fire(m.id);
          } else {
            s.tray.push(marble);
            ev.push({ e: 'marble', id: m.id, result: 'lost', path: run.path, end: run.end });
          }
          return { ok: true, events: ev };
        }
        case 'balance':
          checkBalances(m.id);
          return { ok: true, events: ev };
      }
    }
  }
  return { ok: false, events: [] };
}

function useGears(box: Box, s: BoxState, m: GearsDef, fire: (l: string) => void): Ev[] {
  if (m.crank.handle && !s.sockets[`${m.id}.handle`]) return [{ e: 'gears', id: m.id, mode: 'nohandle', omega: {} }];
  const nodes = gearNodes(m, s, box.gearKindOf);
  const r = runTrain(m, nodes);
  const ev: Ev[] = [{ e: 'gears', id: m.id, mode: r.mode, omega: r.omega, jamAt: r.jamAt }];
  if (r.mode === 'turn') for (const o of r.driven) fire(o);
  return ev;
}

/** Everything a pickup / socket / mechanism / door is "on", for the hint camera. */
export function faceOf(box: Box, target: string): string | null {
  const p = box.pickups.get(target);
  if (p) return p.face;
  const m = box.mechs.get(target) ?? box.mechs.get(box.sockets.get(target)?.mech ?? '') ?? box.mechs.get(box.latchMech.get(target) ?? '');
  if (m) return m.face;
  const d = box.def.doors.find((x) => x.id === target);
  return d ? d.face : null;
}

export type { Accepts };
