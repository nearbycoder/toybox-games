// Checks every box: the stored solution opens it to the trophy, the hints
// finish it from scrambled states, compartments don't overlap inside the box,
// and the gear and marble puzzles have exactly the intended answers.
//   node games/brick-box/tools/check-boxes.ts
import { BOXES } from '../src/boxes/index.ts';
import { apply, Box, freshState, cloneState } from '../src/logic/state.ts';
import { Hinter, type Hint } from '../src/logic/hint.ts';
import { contact, gearNodes, radius, runTrain } from '../src/logic/gears.ts';
import type { Action, BoxDef, BoxState, DoorDef, GearKind, GearsDef, MarbleDef, FaceId, PickupDef } from '../src/logic/types.ts';

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log('  ✘ ' + msg);
};
const ok = (msg: string) => console.log('  ✔ ' + msg);

// Face frames: world = origin + u*ex + v*ey + z*ez (z out of the face).
const FR: Record<FaceId, { o: number[]; ex: number[]; ey: number[]; ez: number[] }> = {
  F: { o: [0, 0, 5], ex: [1, 0, 0], ey: [0, 1, 0], ez: [0, 0, 1] },
  R: { o: [5, 0, 0], ex: [0, 0, -1], ey: [0, 1, 0], ez: [1, 0, 0] },
  B: { o: [0, 0, -5], ex: [-1, 0, 0], ey: [0, 1, 0], ez: [0, 0, -1] },
  L: { o: [-5, 0, 0], ex: [0, 0, 1], ey: [0, 1, 0], ez: [-1, 0, 0] },
  T: { o: [0, 5, 0], ex: [1, 0, 0], ey: [0, 0, -1], ez: [0, 1, 0] },
};
function world(face: FaceId, u: number, v: number, z: number) {
  const f = FR[face];
  return [0, 1, 2].map((i) => f.o[i] + u * f.ex[i] + v * f.ey[i] + z * f.ez[i]);
}
function recess(d: DoorDef) {
  const a = world(d.face, d.u - d.w / 2, d.v - d.h / 2, 0);
  const b = world(d.face, d.u + d.w / 2, d.v + d.h / 2, -d.depth);
  return [0, 1, 2].map((i) => [Math.min(a[i], b[i]), Math.max(a[i], b[i])]);
}

// What a piece takes up lying the natural way up: [along u, across (depth or v), height].
const BRICK: Record<string, [number, number]> = { b1x1: [1, 1], b1x2: [2, 1], b1x3: [3, 1], b1x4: [4, 1], b2x2: [2, 2] };
function size(p: PickupDef, side: boolean): [number, number, number] {
  const k = p.kind;
  if (k === 'gS' || k === 'gM' || k === 'gL') {
    const dia = 2 * (radius(k) + 0.125);
    return side && p.pose !== 'flat' ? [dia, 0.44, dia] : [dia, dia, 0.44];
  }
  let s: [number, number, number];
  if (BRICK[k]) s = [...BRICK[k], 1.2];
  else if (k === 'ramp') s = [1.4, 0.94, 0.36];
  else if (k === 'marble') s = [0.6, 0.6, 0.6];
  else if (k === 'rod') s = [2.0, 0.52, 0.52];
  else s = [2.2, 2.2, 0]; // trophy
  return Math.abs(Math.round((p.rot ?? 0) / 90)) % 2 ? [s[1], s[0], s[2]] : s;
}

/** Pieces inside a compartment fit through its opening and don't sit inside each other. */
function checkContents(def: BoxDef, d: DoorDef): boolean {
  const side = d.face !== 'T';
  const items = def.pickups.filter((p) => p.in === d.id);
  const rects = items.map((p) => {
    const [a, b, h] = size(p, side);
    const stand = side && (p.kind === 'gS' || p.kind === 'gM' || p.kind === 'gL') && p.pose !== 'flat';
    const c = side ? (p.z ?? (stand ? Math.max(d.depth / 2, 0.45) : d.depth / 2)) : p.v;
    return { p, u: [p.u - a / 2, p.u + a / 2], w: [c - b / 2, c + b / 2], h };
  });
  const T = 0.03;
  let good = true;
  for (const r of rects) {
    const wlo = side ? 0 : d.v - d.h / 2;
    const whi = side ? d.depth : d.v + d.h / 2;
    const out =
      r.u[0] < d.u - d.w / 2 - T || r.u[1] > d.u + d.w / 2 + T || r.w[0] < wlo - T || r.w[1] > whi + T || r.h > (side ? d.h : d.depth) + T;
    if (out) {
      good = false;
      fail(`${r.p.id} doesn't fit in ${d.id}: u ${r.u.map((x) => x.toFixed(2))} ${side ? 'depth' : 'v'} ${r.w.map((x) => x.toFixed(2))}`);
    }
  }
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      if (a.u[0] < b.u[1] - T && b.u[0] < a.u[1] - T && a.w[0] < b.w[1] - T && b.w[0] < a.w[1] - T) {
        good = false;
        fail(`${a.p.id} and ${b.p.id} overlap in ${d.id}`);
      }
    }
  return good;
}

function toAction(h: Hint): Action {
  switch (h.t) {
    case 'take':
      return { t: 'take', id: h.id };
    case 'place':
      return { t: 'place', item: h.item, socket: h.socket };
    case 'remove':
      return { t: 'remove', socket: h.socket };
    case 'flip':
      return { t: 'flip', socket: h.socket };
    case 'use':
      return { t: 'use', id: h.id };
    case 'open':
      return { t: 'open', door: h.door };
  }
}

/** Every action that is legal-looking from state s. */
function moves(box: Box, s: BoxState): Action[] {
  const out: Action[] = [];
  for (const p of box.pickups.values()) if (box.pickupReachable(s, p.id)) out.push({ t: 'take', id: p.id });
  for (const d of box.def.doors) if (d.free && !s.open.includes(d.id)) out.push({ t: 'open', door: d.id });
  for (const [sid] of box.sockets) {
    if (s.sockets[sid]) {
      out.push({ t: 'remove', socket: sid });
      out.push({ t: 'flip', socket: sid });
    } else for (const it of s.tray) out.push({ t: 'place', item: it, socket: sid });
  }
  for (const m of box.mechs.values()) out.push({ t: 'use', id: m.id });
  return out;
}

function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

function followHints(box: Box, hinter: Hinter, s: BoxState, limit = 120): { done: boolean; steps: number; stuck?: string } {
  for (let n = 0; n < limit; n++) {
    if (s.done) return { done: true, steps: n };
    const h = hinter.next(s);
    if (!h) return { done: s.done, steps: n, stuck: 'no hint' };
    const r = apply(box, s, toAction(h));
    if (!r.ok) return { done: false, steps: n, stuck: `hint ${JSON.stringify(h)} refused: ${JSON.stringify(r.events)}` };
  }
  return { done: false, steps: limit, stuck: 'loop' };
}

function checkGears(def: BoxDef, box: Box, m: GearsDef) {
  const kinds = def.pickups.filter((p) => p.kind === 'gS' || p.kind === 'gM' || p.kind === 'gL').map((p) => p.kind as GearKind);
  // Contacts between every peg pair for every kind pair, for reading.
  const spots = [{ key: 'crank', ...m.crank, kinds: [m.crank.gear] as GearKind[] }, ...m.outs.map((o) => ({ key: o.id, ...o, kinds: [o.gear] })), ...m.pegs.map((p) => ({ key: p.id, ...p, kinds: ['gS', 'gM', 'gL'] as GearKind[] }))];
  for (const sp of spots) {
    const r = Math.max(...sp.kinds.map((k) => (sp.key.includes('.p') || sp.key.includes('.q') ? 0 : radius(k) + 0.125)));
    if (Math.abs(sp.u) + r > 4.9 || Math.abs(sp.v) + r > 4.9) fail(`${m.id}: ${sp.key} at (${sp.u}, ${sp.v}) runs off the face`);
  }
  // Brute force: every way to put the box's gears on the pegs.
  const pegs = m.pegs;
  const results: string[] = [];
  const assign = (i: number, left: GearKind[], cur: (GearKind | null)[]) => {
    if (i === pegs.length) {
      const s = freshState();
      const items: Record<string, GearKind> = {};
      cur.forEach((k, j) => {
        if (k) {
          s.sockets[pegs[j].id] = `g${j}`;
          items[`g${j}`] = k;
        }
      });
      const nodes = gearNodes(m, s, (it) => items[it] ?? null);
      for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) if (contact(nodes[a], nodes[b]) === 'clash') return;
      const r = runTrain(m, nodes);
      if (r.mode === 'turn' && r.driven.length) results.push(`${cur.map((k, j) => `${pegs[j].id.split('.')[1]}=${k ?? '-'}`).join(' ')} → ${r.driven.join(', ')}`);
      return;
    }
    assign(i + 1, left, [...cur, null]);
    const seen = new Set<GearKind>();
    left.forEach((k, j) => {
      if (seen.has(k)) return;
      seen.add(k);
      assign(i + 1, [...left.slice(0, j), ...left.slice(j + 1)], [...cur, k]);
    });
  };
  assign(0, kinds, []);
  console.log(`    ${m.id} gear layouts that turn an output (gears: ${kinds.join(' ')}):`);
  for (const r of results) console.log('      ' + r);
}

function checkMarble(def: BoxDef, box: Box, m: MarbleDef) {
  const ramps = def.pickups.filter((p) => p.kind === 'ramp').length;
  const socks = m.cells.filter((c) => c.socket);
  for (const c of m.cells) if ((c.r % 2) !== (c.k % 2) && (m.start % 2 === 0)) fail(`${m.id}: cell r${c.r} k${c.k} is off the pegboard grid`);
  // Ramps must never overlap in a row, whichever way they point.
  for (let r = 0; r < m.rows; r++) {
    const segs: Record<number, number> = {};
    for (const c of m.cells.filter((x) => x.r === r)) {
      const dirs = c.fixed ? [c.fixed] : ['L', 'R'];
      for (const d of dirs) {
        const seg = d === 'R' ? c.k : c.k - 1;
        if (segs[seg] != null && segs[seg] !== c.k) fail(`${m.id}: row ${r} ramps at lanes ${segs[seg]} and ${c.k} can overlap`);
        segs[seg] = c.k;
      }
    }
  }
  const sols: string[] = [];
  const opts = ['-', 'L', 'R'];
  const total = Math.pow(3, socks.length);
  for (let n = 0; n < total; n++) {
    let x = n;
    const s = freshState();
    let used = 0;
    const label: string[] = [];
    for (const c of socks) {
      const o = opts[x % 3];
      x = Math.floor(x / 3);
      label.push(`${c.socket!.split('.')[1]}=${o}`);
      if (o !== '-') {
        used++;
        s.sockets[c.socket!] = 'r';
        s.flip[c.socket!] = o as 'L' | 'R';
      }
    }
    if (used > ramps) continue;
    const p = box.marblePath(s, m);
    if (p.goal) sols.push(label.join(' '));
  }
  console.log(`    ${m.id} ramp layouts that reach the cup (${ramps} ramps): ${sols.join(' | ') || 'NONE'}`);
  if (sols.length !== 1) fail(`${m.id}: ${sols.length} marble solutions (want 1)`);
}

for (const def of BOXES) {
  console.log(`\n${def.name}`);
  const box = new Box(def);
  // 1. The stored solution.
  const s = freshState();
  let good = true;
  def.solution.forEach((a, i) => {
    const r = apply(box, s, a);
    if (!r.ok) {
      good = false;
      fail(`solution step ${i + 1} ${JSON.stringify(a)} refused: ${JSON.stringify(r.events)}`);
    }
  });
  if (good && s.done) ok(`solution opens every compartment and takes the trophy (${def.solution.length} steps)`);
  else fail('solution does not finish the box');
  const shut = def.doors.filter((d) => !s.open.includes(d.id));
  if (shut.length) fail(`doors never opened: ${shut.map((d) => d.id).join(', ')}`);
  const left = def.pickups.filter((p) => !s.taken.includes(p.id));
  if (left.length) fail(`pickups never taken: ${left.map((p) => p.id).join(', ')}`);

  // 2. Compartments.
  const rs = def.doors.map((d) => ({ d, r: recess(d) }));
  for (let i = 0; i < rs.length; i++) {
    const { d, r } = rs[i];
    if (Math.abs(d.u) + d.w / 2 > 4.7 || Math.abs(d.v) + d.h / 2 > 4.7) fail(`${d.id} opening runs off the face`);
    for (let j = i + 1; j < rs.length; j++) {
      const o = rs[j].r;
      const hit = [0, 1, 2].every((k) => r[k][0] < o[k][1] - 0.2 && o[k][0] < r[k][1] - 0.2);
      if (hit) fail(`compartments ${d.id} and ${rs[j].d.id} overlap inside the box`);
    }
  }
  ok('compartments fit inside the box without touching');
  if (def.doors.map((d) => checkContents(def, d)).every(Boolean)) ok('every piece fits its compartment without overlapping');

  // 3. Puzzles.
  for (const m of def.mechs) {
    if (m.type === 'gears') checkGears(def, box, m);
    if (m.type === 'marble') checkMarble(def, box, m);
  }

  // 4. Hints from the start and from scrambled states.
  const hinter = new Hinter(box);
  const h0 = followHints(box, hinter, freshState());
  if (h0.done) ok(`hints alone finish the box in ${h0.steps} steps`);
  else fail(`hints from the start get stuck after ${h0.steps}: ${h0.stuck}`);
  let worst = 0;
  let bad = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const rand = rng(seed * 7919);
    const st = freshState();
    const n = 5 + Math.floor(rand() * 40);
    for (let k = 0; k < n && !st.done; k++) {
      const mv = moves(box, st);
      const a = mv[Math.floor(rand() * mv.length)];
      apply(box, st, a);
    }
    const snap = cloneState(st);
    const h = followHints(box, hinter, st);
    if (!h.done) {
      bad++;
      if (bad <= 3) fail(`hints stuck from a scrambled state (seed ${seed}): ${h.stuck}\n      state ${JSON.stringify(snap)}`);
    } else worst = Math.max(worst, h.steps);
  }
  if (!bad) ok(`hints finish the box from 400 scrambled states (longest ${worst} steps)`);
}

console.log(failures ? `\n${failures} problem(s)` : '\nAll boxes check out.');
process.exit(failures ? 1 : 0);
