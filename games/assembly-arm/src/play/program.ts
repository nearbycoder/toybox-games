// The player's program as a tree of bricks with stable ids, plus a caret
// (where the next brick goes). All edits go through here.
import { type Op, type Program, MAX_BRICKS, MAX_DEPTH, parseProgram, formatProgram } from '../sim/sim';

export type PNode = { id: number; op: Op } | { id: number; rep: number; body: PNode[] };
export type RepNode = { id: number; rep: number; body: PNode[] };

/** A gap in a list: parent 0 is the top level, otherwise a repeat's id. */
export interface Slot {
  parent: number;
  index: number;
}

let nextId = 1;
export const newId = () => nextId++;

export function isRep(n: PNode): n is RepNode {
  return 'rep' in n;
}

export function fromProgram(p: Program): PNode[] {
  return p.map((n) => ('op' in n ? { id: newId(), op: n.op } : { id: newId(), rep: n.rep, body: fromProgram(n.body) }));
}

export function toProgram(p: PNode[]): Program {
  return p.map((n) => (isRep(n) ? { rep: n.rep, body: toProgram(n.body) } : { op: n.op }));
}

export function serialize(p: PNode[]): string {
  return formatProgram(toProgram(p));
}

export function deserialize(s: string): PNode[] {
  try {
    return fromProgram(parseProgram(s));
  } catch {
    return [];
  }
}

export function countOf(p: PNode[]): number {
  let n = 0;
  for (const x of p) n += isRep(x) ? 1 + countOf(x.body) : 1;
  return n;
}

/** How deep repeats go inside this node (0 for a command, 1 for a flat repeat). */
export function heightOf(n: PNode): number {
  if (!isRep(n)) return 0;
  return 1 + Math.max(0, ...n.body.map(heightOf));
}

interface Found {
  node: PNode;
  list: PNode[];
  index: number;
  parent: number;
  depth: number; // repeats around the node
}

export class ProgramModel {
  root: PNode[] = [];
  caret: Slot = { parent: 0, index: 0 };
  selected: number | null = null;
  private undoStack: { prog: string; caret: Slot }[] = [];

  load(src: string) {
    this.root = deserialize(src);
    this.caret = { parent: 0, index: this.root.length };
    this.selected = null;
    this.undoStack = [];
  }

  get count() {
    return countOf(this.root);
  }

  get text() {
    return serialize(this.root);
  }

  find(id: number, list = this.root, parent = 0, depth = 0): Found | null {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.id === id) return { node: n, list, index: i, parent, depth };
      if (isRep(n)) {
        const f = this.find(id, n.body, n.id, depth + 1);
        if (f) return f;
      }
    }
    return null;
  }

  listOf(parent: number): PNode[] | null {
    if (parent === 0) return this.root;
    const f = this.find(parent);
    return f && isRep(f.node) ? f.node.body : null;
  }

  depthOf(parent: number): number {
    if (parent === 0) return 0;
    const f = this.find(parent);
    return f ? f.depth + 1 : 0;
  }

  /** Every slot, in reading order. */
  slots(list = this.root, parent = 0, out: Slot[] = []): Slot[] {
    for (let i = 0; i <= list.length; i++) {
      out.push({ parent, index: i });
      if (i < list.length) {
        const n = list[i];
        if (isRep(n)) this.slots(n.body, n.id, out);
      }
    }
    return out;
  }

  /** Is `parent` (a repeat id) the node itself or inside it? */
  private within(parent: number, nodeId: number): boolean {
    let p = parent;
    while (p !== 0) {
      if (p === nodeId) return true;
      const f = this.find(p);
      if (!f) return false;
      p = f.parent;
    }
    return false;
  }

  canPlace(n: PNode, slot: Slot): boolean {
    if (isRep(n) && this.within(slot.parent, n.id)) return false;
    return this.depthOf(slot.parent) + heightOf(n) <= MAX_DEPTH;
  }

  snapshot() {
    this.undoStack.push({ prog: this.text, caret: { ...this.caret } });
    if (this.undoStack.length > 80) this.undoStack.shift();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  undo(): boolean {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.root = deserialize(s.prog);
    const len = this.listOf(0)!.length;
    // ids changed: keep the caret at the top level, at the same index if it was there
    this.caret = s.caret.parent === 0 ? { parent: 0, index: Math.min(s.caret.index, len) } : { parent: 0, index: len };
    this.selected = null;
    return true;
  }

  clear() {
    if (!this.root.length) return;
    this.snapshot();
    this.root = [];
    this.caret = { parent: 0, index: 0 };
    this.selected = null;
  }

  /** Insert a new brick at the caret. Returns the new node, or why not. */
  insert(what: Op | 'rep'): PNode | 'full' | 'deep' {
    if (this.count >= MAX_BRICKS) return 'full';
    const node: PNode = what === 'rep' ? { id: newId(), rep: 2, body: [] } : { id: newId(), op: what };
    if (!this.listOf(this.caret.parent)) this.caret = { parent: 0, index: this.root.length };
    if (!this.canPlace(node, this.caret)) return 'deep';
    this.snapshot();
    const list = this.listOf(this.caret.parent)!;
    list.splice(this.caret.index, 0, node);
    this.caret = isRep(node) ? { parent: node.id, index: 0 } : { parent: this.caret.parent, index: this.caret.index + 1 };
    // a new repeat shows its count buttons right away; the caret waits inside it
    this.selected = isRep(node) ? node.id : null;
    return node;
  }

  /** Remove a brick. A repeat leaves its bricks behind. */
  remove(id: number): boolean {
    const f = this.find(id);
    if (!f) return false;
    this.snapshot();
    const kids = isRep(f.node) ? f.node.body : [];
    f.list.splice(f.index, 1, ...kids);
    this.caret = { parent: f.parent, index: f.index + kids.length };
    if (this.selected === id) this.selected = null;
    return true;
  }

  /** Backspace: remove the brick just before the caret (or step out of an empty repeat). */
  backspace(): number | null {
    const list = this.listOf(this.caret.parent);
    if (!list) return null;
    if (this.caret.index > 0) {
      const n = list[this.caret.index - 1];
      this.remove(n.id);
      return n.id;
    }
    if (this.caret.parent !== 0) {
      const id = this.caret.parent;
      this.remove(id);
      return id;
    }
    return null;
  }

  /** Move a brick one place earlier (-1) or later (+1), into and out of repeats. */
  shift(id: number, dir: -1 | 1): boolean {
    const f = this.find(id);
    if (!f) return false;
    const { list, index, parent } = f;
    const node = f.node;
    const edge = dir < 0 ? index === 0 : index === list.length - 1;
    let target: Slot | null = null;
    if (edge) {
      if (parent === 0) return false;
      const pf = this.find(parent)!;
      target = { parent: pf.parent, index: pf.index + (dir > 0 ? 1 : 0) };
      this.snapshot();
      list.splice(index, 1);
      this.listOf(target.parent)!.splice(target.index, 0, node);
    } else {
      const nb = list[index + dir];
      if (isRep(nb) && this.canPlace(node, { parent: nb.id, index: 0 })) {
        this.snapshot();
        list.splice(index, 1);
        if (dir > 0) nb.body.unshift(node);
        else nb.body.push(node);
        target = { parent: nb.id, index: dir > 0 ? 0 : nb.body.length - 1 };
      } else {
        this.snapshot();
        list.splice(index, 1);
        list.splice(index + dir, 0, node);
        target = { parent, index: index + dir };
      }
    }
    const nf = this.find(id)!;
    this.caret = isRep(node) ? { parent: node.id, index: node.body.length } : { parent: nf.parent, index: nf.index + 1 };
    void target;
    return true;
  }

  /** Drag-and-drop move to a slot. */
  moveTo(id: number, slot: Slot): boolean {
    const f = this.find(id);
    if (!f || !this.canPlace(f.node, slot)) return false;
    const dest = this.listOf(slot.parent);
    if (!dest) return false;
    this.snapshot();
    let idx = slot.index;
    if (dest === f.list && f.index < idx) idx--;
    f.list.splice(f.index, 1);
    dest.splice(idx, 0, f.node);
    this.caret = { parent: slot.parent, index: idx + 1 };
    this.selected = null;
    return true;
  }

  /** Drop a new brick from the tray at a slot. */
  insertAt(what: Op | 'rep', slot: Slot): PNode | 'full' | 'deep' {
    this.caret = { ...slot };
    return this.insert(what);
  }

  setRepeat(id: number, n: number): boolean {
    const f = this.find(id);
    if (!f || !isRep(f.node)) return false;
    const v = Math.max(2, Math.min(9, n));
    if (v === f.node.rep) return false;
    this.snapshot();
    f.node.rep = v;
    return true;
  }

  /** The repeat to adjust with +/-: the selected one, else the one around the caret. */
  activeRepeat(): RepNode | null {
    if (this.selected != null) {
      const f = this.find(this.selected);
      if (f && isRep(f.node)) return f.node;
    }
    if (this.caret.parent !== 0) {
      const f = this.find(this.caret.parent);
      if (f && isRep(f.node)) return f.node;
    }
    return null;
  }

  moveCaret(dir: -1 | 1) {
    const all = this.slots();
    const i = all.findIndex((s) => s.parent === this.caret.parent && s.index === this.caret.index);
    const j = Math.max(0, Math.min(all.length - 1, (i < 0 ? all.length - 1 : i) + dir));
    this.caret = { ...all[j] };
    this.selected = null;
  }

  /** The brick just before the caret, for keyboard selection. */
  beforeCaret(): PNode | null {
    const list = this.listOf(this.caret.parent);
    if (!list) return null;
    if (this.caret.index > 0) return list[this.caret.index - 1];
    return null;
  }

  /** Select a brick and put the caret right after it (inside, for a repeat). */
  select(id: number | null) {
    this.selected = id;
    if (id == null) return;
    const f = this.find(id);
    if (!f) return;
    this.caret = isRep(f.node) ? { parent: f.node.id, index: f.node.body.length } : { parent: f.parent, index: f.index + 1 };
  }
}
