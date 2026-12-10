// The hand-made levels: five sets, each built around one idea.
// Rows are top row first. '#' fill, '.' air, '=' fixed brick.
// Ground: '#' baseplate, '~' water (no studs). Every level is proved solvable
// by src/check.ts.
import { buildLevel, type Level, type LevelDef } from './model.ts';

export interface SetDef {
  name: string;
  /** One line on the set's new idea. */
  idea: string;
  bg: string;
  levels: LevelDef[];
}

export const SETS: SetDef[] = [
  {
    name: 'First Bricks',
    idea: 'Fill the outline. Every brick grips a stud below.',
    bg: 'bg_meadow.jpg',
    levels: [
      { name: 'Garden Wall', rows: ['####', '####'], tray: '4 2 2' },
      { name: 'Steps', rows: ['#...', '##..', '###.', '####'], tray: '1 2 3 4', tip: '{Tap} a placed brick to take it back.' },
      { name: 'Ledge', rows: ['####', '##..', '##..'], tray: '3 2 2 1', tip: 'A brick must grip at least one stud below it.' },
      { name: 'Mushroom', rows: ['#####', '.###.', '..#..', '..#..'], tray: '1 1 1 2 2 3' },
      { name: 'Duck', rows: ['.##....', '.###...', '..#####', '..####.'], tray: '2 2 3 3 4' },
      { name: 'Tree', rows: ['..##..', '.####.', '######', '.####.', '..##..', '..##..'], tray: '1 1 2 2 3 3 4 4' },
      { name: 'Sailboat', rows: ['...#...', '..##...', '.###...', '####...', '...#...', '#######', '.#####.'], tray: '1 1 2 3 3 4 4 5' },
      { name: 'Anvil', rows: ['########', '.######.', '...##...', '..####..'], tray: '1 1 3 3 3 4 5' },
    ],
  },
  {
    name: 'Ledges',
    idea: 'Long bricks reach out over the edge.',
    bg: 'bg_cliffs.jpg',
    levels: [
      { name: 'Diving Board', rows: ['#######', '###....', '###....', '###....'], tray: '2 3 3 3 5', tip: 'A long brick can reach far past its stud.' },
      { name: 'Lookout', rows: ['######', '#####.', '####..', '###...', '###...'], tray: '1 1 3 3 3 3 3 4' },
      { name: 'Signpost', rows: ['######..', '...##...', '...#####', '...##...', '...##...'], tray: '1 1 1 1 1 2 2 4 4' },
      { name: 'Crane', rows: ['##.......', '#########', '....##...', '....##...', '....##...', '...####..'], tray: '1 2 2 2 2 3 4 5' },
      { name: 'Goblet', rows: ['########', '.######.', '..####..', '...##...', '...##...', '..####..'], tray: '1 1 2 2 3 4 4 4 5' },
      { name: 'Big Tree', rows: ['...###...', '.#######.', '#########', '.#######.', '..#####..', '....#....', '....#....'], tray: '1 1 1 1 3 3 3 3 5 6 6' },
      { name: 'Overhang', rows: ['.#########', '.######...', '######....', '#####.....', '####......', '#####.....'], tray: '2 3 3 3 3 3 4 4 5 5' },
    ],
  },
  {
    name: 'Bridges',
    idea: 'Span gaps and water. Every brick must reach a stud.',
    bg: 'bg_canyon.jpg',
    levels: [
      { name: 'Plank', rows: ['######', '######'], ground: '##~~##', tray: '3 3 2 2 2', tip: 'Water has no studs. Reach across it!' },
      { name: 'Long Table', rows: ['#########', '#...#...#', '#...#...#'], tray: '1 1 1 1 1 1 5 2 2', tip: 'Every brick over a gap must reach a leg.' },
      { name: 'River Crossing', rows: ['..#####..', '#########'], ground: '###~~~###', tray: '1 2 2 3 3 3' },
      { name: 'Arch', rows: ['..####..', '.##..##.', '##....##', '##....##'], tray: '1 1 1 2 2 2 2 2 3' },
      { name: 'Castle Gate', rows: ['#.#.#.#', '#######', '##...##', '##...##', '##...##'], tray: '1 1 1 1 1 1 2 2 2 2 2 2 2 3' },
      { name: 'Aqueduct', rows: ['###########', '##.#####.##', '##..###..##'], ground: '#~~~###~~~#', tray: '1 2 2 2 2 3 3 3 4 5' },
      { name: 'Stone Bridge', rows: ['...#####...', '###########', '####...####', '###.....###'], ground: '##~~~~~~~##', tray: '2 3 3 3 3 4 4 4 4' },
    ],
  },
  {
    name: 'Smooth Tiles',
    idea: 'Tiles have no studs, so nothing can grip them.',
    bg: 'bg_sunset.jpg',
    levels: [
      { name: 'Smooth Top', rows: ['######', '######'], tray: '3 3 t2 t4', tip: 'Tiles have no studs on top, so nothing can grip them.' },
      { name: 'Layer Cake', rows: ['######', '######', '######'], tray: '2 2 2 3 t1 t2 t2 t2 t2', tip: 'A brick can sit over a tile if it grips a stud beside it.' },
      { name: 'Rooftops', rows: ['###.....', '###.####', '###.####', '########'], tray: '1 2 3 3 3 3 4 t3 t3' },
      { name: 'Bookshelf', rows: ['#######', '#.....#', '#######', '#.....#', '#######'], tray: '1 1 1 1 2 2 5 5 t3 t4' },
      { name: 'Chimney Stack', rows: ['..##..', '######', '.####.', '######', '..##..', '######'], tray: '2 3 4 6 6 t2 t3' },
      { name: 'Tile Bridge', rows: ['..#####..', '#########', '###...###'], ground: '##~~~~~##', tray: '2 3 3 3 3 t1 t2 t3' },
      { name: 'Sunset Tower', rows: ['..##..', '.####.', '######', '..##..', '######', '.####.', '..##..'], tray: '1 1 2 3 3 3 4 6 t1 t2' },
    ],
  },
  {
    name: 'Tall Bricks',
    idea: 'Tall bricks fill two rows at once.',
    bg: 'bg_night.jpg',
    levels: [
      { name: 'Gateway', rows: ['######', '#....#', '#....#'], tray: '1x2 1x2 3 3', tip: 'Tall bricks fill two rows at once.' },
      { name: 'Tower', rows: ['.##.', '.##.', '####', '####', '.##.', '.##.'], tray: '1 2 2 2x2 3 4' },
      { name: 'Castle', rows: ['#.##.#', '######', '##..##', '##..##'], tray: '1 1 1x2 1x2 2 2 2x2 2x2' },
      { name: 'Rocket', rows: ['..#..', '.###.', '.###.', '.###.', '#####', '##.##'], tray: '1 1x2 2 2 2x2 3 5' },
      { name: 'Robot', rows: ['.####.', '.#..#.', '.####.', '######', '.####.', '.#..#.', '.#..#.'], tray: '1 1 1 1 1x2 1x2 2 2 2x2 4 4' },
      { name: 'Clock Tower', rows: ['..##..', '.####.', '.####.', '######', '..##..', '..##..', '.####.'], tray: '2 2x2 2x2 4 6 t2 t2' },
      { name: 'Night Castle', rows: ['#.#....#.#', '####..####', '####..####', '##########', '###....###', '###....###'], ground: '##~~~~~~##', tray: '1 1x2 1x2 2 3 3 3 3x2 4 4 4 4 t1 t1 t2' },
    ],
  },
];

export interface LevelRef {
  id: string;
  set: number;
  index: number;
  def: LevelDef;
}

export const ALL: LevelRef[] = SETS.flatMap((s, si) => s.levels.map((def, li) => ({ id: `${si + 1}-${li + 1}`, set: si, index: li, def })));

const cache = new Map<string, Level>();
export function getLevel(id: string): Level | null {
  let l = cache.get(id);
  if (l) return l;
  const ref = ALL.find((r) => r.id === id);
  if (!ref) return null;
  l = buildLevel(id, ref.def);
  cache.set(id, l);
  return l;
}

export function refOf(id: string): LevelRef | null {
  return ALL.find((r) => r.id === id) ?? null;
}
