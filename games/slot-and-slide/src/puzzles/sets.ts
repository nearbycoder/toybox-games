import type { PuzzleDef } from '../logic/puzzle.ts';
import { CUT } from './cut.ts';

// Layers run bottom to top. Each layer lists its rows back to front, joined
// by '/'. '#' is the grey frame, '.' is open air, letters are pieces and 'k'
// is the gold key, which always goes in last. tools/check.ts proves every
// puzzle can be finished.

export interface SetDef {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  puzzles: PuzzleDef[];
}

const pick = (...ids: string[]): PuzzleDef[] => ids.map((id) => CUT[id]);

export const SET_DEFS: SetDef[] = [
  {
    id: 'bench',
    name: 'Workbench',
    tagline: 'Learn the slide',
    accent: '#e8473d',
    puzzles: [
      { id: 'b1', name: 'First Click', key: 'k', layers: ['#####/#aak#/#aak#'] },
      { id: 'b2', name: 'Under the Roof', key: 'k', layers: ['#####/#bbb#/#aak#', '#####/#####/#...#'] },
      { id: 'b3', name: 'Side Door', key: 'k', layers: ['#####/.aab./#ccb./#####', '#####/#####/##k##/#####'] },
      ...pick('b4', 'b5', 'b6', 'b7'),
    ],
  },
  {
    id: 'joinery',
    name: 'Joinery',
    tagline: 'Lids, doors and beams',
    accent: '#2f7fe0',
    puzzles: pick('j4', 'j1', 'j2', 'j3', 'j7', 'j5', 'j6'),
  },
  {
    id: 'towers',
    name: 'Towers',
    tagline: 'Think three floors up',
    accent: '#34b65a',
    puzzles: pick('t1', 't2', 't5', 't3', 't6', 't4', 't7'),
  },
  {
    id: 'master',
    name: 'Master Locks',
    tagline: 'Big blocks, deep traps',
    accent: '#8a5cf0',
    puzzles: pick('m1', 'm2', 'm3', 'm4', 'm5', 'm7', 'm6'),
  },
];
