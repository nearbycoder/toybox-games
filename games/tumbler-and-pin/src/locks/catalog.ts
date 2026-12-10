// The jobs: 24 locks over five days. Each family is introduced on its own,
// then its twists, then it is mixed with the others; day 5 chains several
// mechanisms in one lock. tools/verify.ts replays a solution for every lock.

import type { MechDef } from './mech.ts';

export type KeyStyle = 'flat' | 'wafer' | 'bit' | 'disc' | 'dial';

export interface LockSpec {
  id: string;
  /** Customer name. */
  who: string;
  /** What they're locked out of. */
  what: string;
  /** Their one-line request. */
  say: string;
  /** Thank-you line when it opens. */
  thanks: string;
  /** Key colour for the cabinet. */
  color: string;
  /** A chest that pops open (in 3D) once the last mechanism gives. */
  chest?: boolean;
  stages: MechDef[];
}

export interface Day {
  id: string;
  title: string;
  blurb: string;
  locks: LockSpec[];
}

const pins = (cuts: number[], order: number[], spools?: number[]): MechDef => ({ family: 'pins', cuts, order, spools });
const wafer = (targets: string, rakes: string[]): MechDef => ({
  family: 'wafer',
  targets: [...targets].map(Number),
  rakes: rakes.map((r) => [...r].map(Number)),
});
const lever = (...windows: string[][]): MechDef => ({ family: 'lever', windows });
const disc = (start: number[], links: [number, number, 'both' | 'cw' | 'rev'][] = []): MechDef => ({ family: 'disc', n: 8, start, links });
const dial = (gates: number[], slack: number[], cam?: number): MechDef => ({
  family: 'dial',
  n: 12,
  gates,
  slack,
  start: gates.map(() => 0),
  cam,
});

export const days: Day[] = [
  {
    id: 'main',
    title: 'Main Street',
    blurb: 'Front doors, mailboxes and a very worried baker.',
    locks: [
      {
        id: 'bakery',
        who: 'Mrs. Hale, the baker',
        what: 'Bakery back door',
        say: "I've locked myself out, and the bread is rising!",
        thanks: 'You saved the loaves! Have a warm bun.',
        color: '#e0a040',
        stages: [pins([2, 1, 3], [1, 0, 2])],
      },
      {
        id: 'bikeshed',
        who: 'Theo, the paper boy',
        what: 'Bike shed',
        say: "My bike's in there and the papers won't deliver themselves.",
        thanks: "Thanks! I'll throw your paper extra gently.",
        color: '#5aa0e0',
        stages: [pins([3, 1, 2, 4], [2, 0, 3, 1])],
      },
      {
        id: 'mailbox',
        who: 'Ada at the post office',
        what: 'Mailbox',
        say: "A birthday card is stuck inside and the key's gone missing.",
        thanks: 'The card goes out today. Lovely work!',
        color: '#d0503c',
        stages: [wafer('1233', ['123'])],
      },
      {
        id: 'cabinet',
        who: 'Dr. Blum, the dentist',
        what: 'Filing cabinet',
        say: 'My appointment book is locked in my own cabinet. Embarrassing.',
        thanks: 'Wonderful. Floss daily!',
        color: '#7cc4b8',
        stages: [wafer('3212', ['312'])],
      },
      {
        id: 'cafe',
        who: 'Rosa at the corner café',
        what: 'Café front door',
        say: 'The fancy new lock was meant to keep burglars out, not me.',
        thanks: 'Coffee is on the house. Forever. Well, this week.',
        color: '#b07850',
        stages: [pins([2, 4, 1, 3, 2], [1, 3, 4, 0, 2], [3])],
      },
    ],
  },
  {
    id: 'old',
    title: 'The Old Quarter',
    blurb: 'Antique chests and doors with heavy lever locks.',
    locks: [
      {
        id: 'seachest',
        who: 'Granny Wren',
        what: "Grandad's sea chest",
        say: "His old chest. I haven't seen inside in forty years.",
        thanks: 'His compass! Oh, thank you, dear.',
        color: '#c8a050',
        chest: true,
        stages: [lever(['.####', '.####', '.....'], ['.####', '.....', '.####'])],
      },
      {
        id: 'museum',
        who: 'Mr. Pike, the curator',
        what: 'Museum display case',
        say: "The case for the town's founding charter. Careful, it has a false gate.",
        thanks: 'History is safe again. Most grateful.',
        color: '#9070c0',
        stages: [lever(['.####.', '......', '...###'], ['.#####', '.#####', '......'], ['.#####', '......', '.#####'])],
      },
      {
        id: 'mayordesk',
        who: 'Mayor Oduya',
        what: 'Desk drawer',
        say: 'My speech for the fair is in that drawer. The fair is in an hour.',
        thanks: 'Splendid! I shall mention you in the speech.',
        color: '#3c8a5a',
        stages: [wafer('12311', ['321'])],
      },
      {
        id: 'cellar',
        who: 'Bram at the Crooked Inn',
        what: 'Cellar door',
        say: 'Double-throw lock. The bolt stops halfway and the levers need setting again.',
        thanks: 'The cider flows! Drinks for the locksmith.',
        color: '#a04040',
        stages: [
          lever(['.##....', '.##.###', '....###'], ['.##.###', '....###', '.##....'], ['....###', '.##....', '.##.###']),
        ],
      },
      {
        id: 'strongbox',
        who: 'Ms. Quill, antiques',
        what: 'Old strongbox',
        say: 'Three levers, every one with its own little maze.',
        thanks: 'A box of buttons. Priceless buttons!',
        color: '#6a7a8a',
        chest: true,
        stages: [lever(['.##.##.', '.##....', '....###'], ['..##...', '..##.##', '#....##'], ['.#.....', '.#.###.', '...####'])],
      },
    ],
  },
  {
    id: 'river',
    title: 'Riverside',
    blurb: 'Padlocks with spinning discs, and a lighthouse.',
    locks: [
      {
        id: 'kayak',
        who: 'Kit at the kayak hire',
        what: 'Boat chain padlock',
        say: 'Disc padlock. No pins, just discs that need to line up.',
        thanks: "Paddles up! Free hire whenever you like.",
        color: '#30a0c0',
        stages: [disc([3, 7, 1])],
      },
      {
        id: 'tackle',
        who: 'Old Jo, the fisher',
        what: 'Tackle box',
        say: 'One of the discs is stuck to its neighbour. Turns them both.',
        thanks: "The lucky lure! Fish don't stand a chance.",
        color: '#e07030',
        stages: [disc([7, 2, 3, 1], [[2, 1, 'both']])],
      },
      {
        id: 'lighthouse',
        who: 'Keeper Marsh',
        what: 'Lighthouse door',
        say: 'Six pins and two spools. The light must be lit by dusk.',
        thanks: 'The ships will see us tonight. Thank you!',
        color: '#e8c840',
        stages: [pins([1, 3, 2, 4, 2, 3], [4, 0, 5, 2, 1, 3], [1, 4])],
      },
      {
        id: 'greenhouse',
        who: 'Pip, the gardener',
        what: 'Greenhouse padlock',
        say: 'Some discs drag others, and one gear turns backwards!',
        thanks: 'My tomatoes thank you. So do I.',
        color: '#60b040',
        stages: [disc([1, 5, 6, 3], [[0, 1, 'both'], [2, 3, 'both'], [3, 1, 'rev']])],
      },
      {
        id: 'ferry',
        who: 'Captain Ola',
        what: 'Ferry ticket booth',
        say: 'Ratchet discs. They only drag the others when turned clockwise.',
        thanks: 'All aboard! Your ticket is free, naturally.',
        color: '#2060a0',
        stages: [disc([4, 2, 1, 7, 5], [[0, 2, 'cw'], [1, 3, 'both'], [4, 3, 'cw'], [2, 4, 'rev']])],
      },
    ],
  },
  {
    id: 'bank',
    title: 'The Bank',
    blurb: 'Combination safes with wheel packs, and the vault.',
    locks: [
      {
        id: 'toysafe',
        who: 'Wendell at the toy shop',
        what: 'Little cash safe',
        say: 'I wrote the combination down... and locked the note inside.',
        thanks: 'Ha! The note says "do not lock inside". Thank you!',
        color: '#e05080',
        stages: [dial([8, 7], [3, 3])],
      },
      {
        id: 'jeweller',
        who: 'Madame Lune, jeweller',
        what: 'Display safe',
        say: 'Three wheels. The back one only moves when the others drag it.',
        thanks: 'My pearls! You have a gentle touch.',
        color: '#c0c0d8',
        stages: [dial([6, 7, 7], [3, 3, 3])],
      },
      {
        id: 'deposit',
        who: 'Nils, the bank clerk',
        what: 'Deposit drawer',
        say: 'Two rakes for this one. Six wafers, all fussy.',
        thanks: 'The till balances. My manager will never know.',
        color: '#50a080',
        stages: [wafer('122223', ['133', '321'])],
      },
      {
        id: 'office',
        who: 'Mrs. Grange, bank manager',
        what: 'Office safe',
        say: 'Line up the wheels, then stop the dial on the cam notch.',
        thanks: 'Impeccable. The bank thanks you.',
        color: '#806040',
        stages: [dial([8, 9, 8], [2, 3, 3], 4)],
      },
      {
        id: 'records',
        who: 'The bank archivist',
        what: 'Records room door',
        say: 'Four levers, each with its own pockets. Plan the route.',
        thanks: 'Two hundred years of receipts, rescued.',
        color: '#a08860',
        stages: [
          lever(
            ['.###...', '.###.##', '.###...', '.....##'],
            ['.######', '..#####', '..####.', '.......'],
            ['.######', '.######', '.##....', '....###'],
            ['.######', '.##....', '.##.###', '....###'],
          ),
        ],
      },
      {
        id: 'vault',
        who: 'The bank, closing time',
        what: 'Main vault',
        say: 'Four wheels and a cam. The whole town is watching.',
        thanks: 'The vault swings open. Applause from the lobby!',
        color: '#d0a830',
        stages: [dial([9, 9, 7, 9], [3, 2, 3, 3], 5)],
      },
    ],
  },
  {
    id: 'master',
    title: 'Masterworks',
    blurb: 'Locks built by a master: several mechanisms in one.',
    locks: [
      {
        id: 'musicbox',
        who: 'Lila, age nine',
        what: "Great-gran's music box",
        say: 'A disc lock, and under it a tiny pin lock. It plays a song if you open it!',
        thanks: 'It plays! It really plays!',
        color: '#f090b0',
        chest: true,
        stages: [disc([5, 2, 4, 6], [[0, 1, 'both'], [3, 2, 'rev']]), pins([3, 1, 4, 2, 2], [2, 4, 0, 3, 1], [0])],
      },
      {
        id: 'treasure',
        who: 'The museum, again',
        what: 'Sunken treasure chest',
        say: 'Found in the river. A lever lock guards a wafer lock.',
        thanks: 'Gold coins! The museum will name a room after you.',
        color: '#e8b830',
        chest: true,
        stages: [
          lever(['.##.###', '.##....', '....###'], ['....###', '.##.###', '.##....'], ['.##....', '....###', '.##.###']),
          wafer('12223', ['333', '321']),
        ],
      },
      {
        id: 'capsule',
        who: 'The whole town',
        what: 'Town time capsule',
        say: 'Sealed a hundred years ago by the first locksmith. Three locks in one.',
        thanks: 'Letters from a hundred years ago. And a key, for you.',
        color: '#40c0a0',
        chest: true,
        stages: [
          dial([3, 5, 7], [3, 3, 3], 8),
          pins([2, 3, 1, 4, 3, 2], [3, 5, 0, 2, 4, 1], [2, 5]),
          lever(['.###...', '...#.##', '.#.#.##', '.#...##'], ['.####..', '.###..#', '......#', '.######'], ['.#....#', '.#.....', '.#.####', '...####']),
        ],
      },
    ],
  },
];

export const allLocks: LockSpec[] = days.flatMap((d) => d.locks);
export const lockById = new Map(allLocks.map((l) => [l.id, l]));
export const dayOf = new Map(days.flatMap((d) => d.locks.map((l) => [l.id, d])));
