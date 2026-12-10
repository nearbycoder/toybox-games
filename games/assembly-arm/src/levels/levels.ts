// The hand-made levels. Benches are drawn as text, rows top to bottom:
//   .  empty        r y b g w o  a 1x1 brick of that colour
//   R= or R==  a long brick lying to the right      |/|| above R  a standing one
// Every level stores a solution; scripts/verify-levels.ts replays each one
// through the simulator and checks it builds the blueprint.
import { parseBench, benchKey, parseProgram, countBricks, run, type Level, type Op } from '../sim/sim.ts';

export type Tool = Op | 'rep';

export interface LevelDef {
  id: string;
  name: string;
  w: number;
  h: number;
  arm?: number;
  start: string[];
  goal: string[];
  tools: Tool[];
  sol: string;
  /** One short line shown when the level opens. */
  tip: string;
  /** The idea this level introduces, shown as a "New!" badge on the brick. */
  fresh?: Tool[];
  /** A (broken) program already in place when the level opens. */
  given?: string;
}

export interface Workshop {
  id: string;
  name: string;
  blurb: string;
  levels: LevelDef[];
}

const BASIC: Tool[] = ['G', 'D', 'L', 'R'];
const LOOP: Tool[] = [...BASIC, 'rep'];
const TURN: Tool[] = [...LOOP, 'T'];

export const WORKSHOPS: Workshop[] = [
  {
    id: 'warmup',
    name: 'Warm-Up',
    blurb: 'Grab, move, drop',
    levels: [
      {
        id: 'first-brick',
        name: 'First Brick',
        w: 3,
        h: 3,
        start: ['r..'],
        goal: ['.r.'],
        tools: ['G', 'R', 'D'],
        sol: 'G R D',
        tip: 'Grab the brick, move right, drop it on the outline. Then press Run.',
        fresh: ['G', 'R', 'D'],
      },
      {
        id: 'back-left',
        name: 'Over and Back',
        w: 3,
        h: 3,
        start: ['..y'],
        goal: ['y..'],
        tools: BASIC,
        sol: 'R R G L L D',
        tip: 'The arm can go left too.',
        fresh: ['L'],
      },
      {
        id: 'stack-it',
        name: 'Stack It',
        w: 3,
        h: 3,
        start: ['r.y'],
        goal: ['.y.', '.r.'],
        tools: BASIC,
        sol: 'G R D R G L D',
        tip: 'Drop a brick over another one and it stacks on top.',
      },
      {
        id: 'flip',
        name: 'Flip Flop',
        w: 3,
        h: 3,
        start: ['y..', 'r..'],
        goal: ['.r.', '.y.'],
        tools: BASIC,
        sol: 'G R D L G R D',
        tip: 'The claw always takes the top brick.',
      },
      {
        id: 'order',
        name: 'Bottom First',
        w: 3,
        h: 3,
        start: ['yr.'],
        goal: ['..y', '..r'],
        tools: BASIC,
        sol: 'R G R D L L G R R D',
        tip: 'Which brick has to go down first?',
      },
    ],
  },
  {
    id: 'loops',
    name: 'Loops',
    blurb: 'Do it again',
    levels: [
      {
        id: 'loop-it',
        name: 'Loop It',
        w: 2,
        h: 5,
        start: ['g.', 'b.', 'y.', 'r.'],
        goal: ['.r', '.y', '.b', '.g'],
        tools: LOOP,
        sol: '4(G R D L)',
        tip: 'Too many commands? Put the moves inside a Repeat and set it to ×4.',
        fresh: ['rep'],
      },
      {
        id: 'fix-it',
        name: 'Fix It',
        w: 3,
        h: 4,
        start: ['b..', 'y..', 'r..'],
        goal: ['..r', '..y', '..b'],
        tools: LOOP,
        given: '3(G R R D L)',
        sol: '3(G R R D L L)',
        tip: 'This program has a bug. Press Step to watch it one move at a time.',
      },
      {
        id: 'long-reach',
        name: 'Long Reach',
        w: 8,
        h: 3,
        start: ['.......b'],
        goal: ['b.......'],
        tools: LOOP,
        sol: '7(R) G 7(L) D',
        tip: 'A Repeat can hold just one move. Tap just past its end to add commands after it.',
      },
      {
        id: 'every-other',
        name: 'Every Other',
        w: 8,
        h: 3,
        start: ['r.y.b.g.'],
        goal: ['.r.y.b.g'],
        tools: LOOP,
        sol: '4(G R D R)',
        tip: 'The arm doesn’t have to come back. Let the loop walk.',
      },
      {
        id: 'zipper',
        name: 'Zipper',
        w: 3,
        h: 6,
        start: ['r.b', 'r.b', 'r.b'],
        goal: ['.b.', '.r.', '.b.', '.r.', '.b.', '.r.'],
        tools: LOOP,
        sol: '3(G R D R G L D L)',
        tip: 'One red, one blue, and again.',
      },
      {
        id: 'far-stack',
        name: 'Far Stack',
        w: 6,
        h: 4,
        start: ['b.....', 'y.....', 'r.....'],
        goal: ['.....r', '.....y', '.....b'],
        tools: LOOP,
        sol: '3(G 5(R) D 5(L))',
        tip: 'A Repeat can go inside another Repeat.',
      },
      {
        id: 'shift',
        name: 'Slide Over',
        w: 6,
        h: 3,
        start: ['yyyy..'],
        goal: ['..yyyy'],
        tools: LOOP,
        sol: '2(G 4(R) D 3(L))',
        tip: 'Every brick here is yellow. Do they all have to move?',
      },
      {
        id: 'relay',
        name: 'Relay',
        w: 5,
        h: 4,
        start: ['b....', 'y....', 'r....'],
        goal: ['....b', '....y', '....r'],
        tools: LOOP,
        sol: '2(3(G R R D L L) R R)',
        tip: 'Moving a stack flips it. Flip it twice.',
      },
    ],
  },
  {
    id: 'turns',
    name: 'Long Bricks',
    blurb: 'Stand them up, lay them down',
    levels: [
      {
        id: 'lay-down',
        name: 'Lay It Down',
        w: 3,
        h: 3,
        start: ['|..', 'R..'],
        goal: ['.R='],
        tools: TURN,
        sol: 'G R T D',
        tip: 'Turn tips a standing brick over to the right. Turn again to stand it back up.',
        fresh: ['T'],
      },
      {
        id: 'lamp-post',
        name: 'Lamp Post',
        w: 4,
        h: 4,
        start: ['B=y.'],
        goal: ['.y..', '.|..', '.B..'],
        tools: TURN,
        sol: 'R G T D R G L D',
        tip: 'Stand the blue brick up, then put the yellow lamp on top.',
      },
      {
        id: 'posts',
        name: 'Two Posts',
        w: 4,
        h: 3,
        start: ['Y=..', 'Y=..'],
        goal: ['..||', '..YY'],
        tools: TURN,
        sol: '2(G T 2(R) D L)',
        tip: 'The claw can grab a long brick by either end.',
      },
      {
        id: 'fence',
        name: 'Fence',
        w: 6,
        h: 3,
        start: ['R=Y=B='],
        goal: ['|.|.|.', 'R.Y.B.'],
        tools: TURN,
        sol: '3(G T D R R)',
        tip: 'Stand every brick up right where it lies.',
      },
      {
        id: 'bridge',
        name: 'Bridge',
        w: 6,
        h: 4,
        start: ['|.....', 'O.....', '|w..w.', 'Ow..w.'],
        goal: ['......', '.O=O=.', '.w..w.', '.w..w.'],
        tools: TURN,
        sol: 'G T R D L G T 3(R) D',
        tip: 'Bricks hold on by their studs, so a plank can stick out over a gap.',
      },
      {
        id: 'gate',
        name: 'Gate',
        w: 6,
        h: 4,
        arm: 4,
        start: ['......', '|.....', '||....', 'RY..Y='],
        goal: ['......', '.R==..', '.|.|..', '.Y.Y..'],
        tools: TURN,
        sol: 'G T L D 3(L) G R T D',
        tip: 'Stand the lying yellow up as the second post, then lay the red beam across.',
      },
    ],
  },
  {
    id: 'smart',
    name: 'Smart Moves',
    blurb: 'Glide and seek',
    levels: [
      {
        id: 'end-to-end',
        name: 'End to End',
        w: 8,
        h: 5,
        start: ['g.......', 'b.......', 'y.......', 'r.......'],
        goal: ['.......r', '.......y', '.......b', '.......g'],
        tools: [...LOOP, 'H', 'E'],
        sol: '4(G E D H)',
        tip: 'Home zooms the arm to the left end of the rail. End zooms it to the right end.',
        fresh: ['H', 'E'],
      },
      {
        id: 'collect',
        name: 'Collector',
        w: 8,
        h: 5,
        start: ['..ry.b.g'],
        goal: ['g.......', 'b.......', 'y.......', 'r.......'],
        tools: [...LOOP, 'H', 'E', 'S'],
        sol: '4(S G H D)',
        tip: 'Seek glides right until it finds a brick.',
        fresh: ['S'],
      },
      {
        id: 'sort',
        name: 'Sorting Day',
        w: 8,
        h: 6,
        start: ['y.......', 'r.......', 'b.......', 'y.......', 'b.......', 'r..r.y.b'],
        goal: ['........', '........', '........', '...r.y.b', '...r.y.b', '...r.y.b'],
        tools: [...LOOP, 'H', 'E', 'S'],
        sol: '6(G S D H)',
        tip: 'Holding a brick, Seek looks for the same colour.',
      },
      {
        id: 'spread',
        name: 'Spread Out',
        w: 5,
        h: 4,
        start: ['y....', 'y....', 'y....', 'y....'],
        goal: ['yyyy.'],
        tools: [...LOOP, 'H', 'E', 'S'],
        sol: '3(G S L D H)',
        tip: 'No yellow to find? Seek glides all the way to the end.',
      },
      {
        id: 'signposts',
        name: 'Signposts',
        w: 8,
        h: 5,
        start: ['........', '|.......', 'B.......', '|.r..b..', 'R.r..b..'],
        goal: ['........', '........', '..R=.B=.', '..r..b..', '..r..b..'],
        tools: [...TURN, 'H', 'E', 'S'],
        sol: '2(G T S D H)',
        tip: 'Each sign goes on the post of its own colour.',
      },
      {
        id: 'split',
        name: 'Split',
        w: 7,
        h: 5,
        arm: 3,
        start: ['...r...', '...b...', '...r...', '...b...'],
        goal: ['r.....b', 'r.....b'],
        tools: [...LOOP, 'H', 'E'],
        sol: '2(G H D 3(R) G E D 3(L))',
        tip: 'Reds to the left end, blues to the right end.',
      },
      {
        id: 'pick-sort',
        name: 'Pick and Sort',
        w: 8,
        h: 4,
        start: ['.yg.....', '.bb.....', '.ry.rybg'],
        goal: ['.....yb.', '....rybg', '....rybg'],
        tools: [...LOOP, 'H', 'E', 'S'],
        sol: '6(S G S D H)',
        tip: 'Seek once to find a brick, and again to find its colour.',
      },
    ],
  },
];

export const ALL: LevelDef[] = WORKSHOPS.flatMap((w) => w.levels);

export function buildLevel(d: LevelDef): Level {
  const start = parseBench(d.start, d.h);
  const goal = parseBench(d.goal, d.h);
  for (const set of [d.start, d.goal]) {
    if (set.some((r) => r.length !== d.w)) throw new Error(`${d.id}: rows must be ${d.w} wide`);
  }
  return { id: d.id, name: d.name, w: d.w, h: d.h, arm: d.arm ?? 0, start, goal, goalKey: benchKey(goal) };
}

export interface Par {
  bricks: number;
  steps: number;
}

const parCache = new Map<string, Par>();
/** The stored solution's brick and step counts: the targets for the 2nd and 3rd star. */
export function parOf(d: LevelDef): Par {
  let p = parCache.get(d.id);
  if (!p) {
    const prog = parseProgram(d.sol);
    const r = run(buildLevel(d), prog, false);
    p = { bricks: countBricks(prog), steps: r.steps.length };
    parCache.set(d.id, p);
  }
  return p;
}
