// The harbor: three districts, their buildings in build order, and what each one gives back.
import { C } from './pieces.ts';
import type { Piece } from './pieces.ts';
import { Plan, walls, hipRoof, gableRoof, pier, stall, finish, finishPoint, supports } from './blueprints.ts';

export type BoatKind = 'dinghy' | 'trawler' | 'barge' | 'ferry';
export const BOATS: Record<BoatKind, { name: string; cap: number; trip: number }> = {
  dinghy: { name: 'Dinghy', cap: 4, trip: 14 },
  trawler: { name: 'Trawler', cap: 6, trip: 20 },
  barge: { name: 'Brick Barge', cap: 10, trip: 30 },
  ferry: { name: 'Big Ferry', cap: 12, trip: 34 },
};

export type DistrictId = 'wharf' | 'market' | 'point';

export interface District {
  id: DistrictId;
  name: string;
  /** Land slabs: x0, z0, x1, z1, top y (world units). */
  land: [number, number, number, number, number][];
  /** Where the camera looks from (yaw, radians; 0 = from +z). */
  yaw: number;
  /** Boat berths for this district: x, z, heading (radians, 0 = bow toward -z). */
  berths: [number, number, number][];
}

export interface Building {
  id: string;
  name: string;
  district: DistrictId;
  /** World position of the blueprint's (0, 0) cell corner, and its base height in plates. */
  wx: number;
  wz: number;
  base: number;
  pieces: Piece[];
  deps: number[][];
  reward: { helpers: number; boat?: BoatKind; gift?: string };
  /** Decorations that switch on when it is finished (local cell coords, y in plates). */
  flags?: [number, number, number][];
  smoke?: [number, number, number][];
}

export const DISTRICTS: District[] = [
  {
    id: 'wharf',
    name: 'The Wharf',
    land: [[-50, -28, -14, 18, 0]],
    yaw: Math.PI * 0.32,
    berths: [[-9, -11.5, Math.PI * 0.5], [-6, 7, Math.PI * 0.5], [-1, 1, Math.PI * 0.5]],
  },
  {
    id: 'market',
    name: 'Market Row',
    land: [[-20, -58, 3, -20, 0], [8, -58, 38, -20, 0]],
    yaw: 0,
    berths: [[-8, -17.5, Math.PI * 0.5], [16, -17.5, -Math.PI * 0.5], [2, -15, Math.PI * 0.5]],
  },
  {
    id: 'point',
    name: 'Lighthouse Point',
    land: [[26, -24, 54, 4, 0], [28, 4, 54, 40, 4.8]],
    yaw: -Math.PI * 0.3,
    berths: [[23, -2, 0], [23, -14, 0], [22, 10, 0]],
  },
];

// ---------- building plans ----------

type Op = { side: 's' | 'n' | 'e' | 'w'; at: number; k: 'win' | 'door'; course: number; c?: number };

function jetty(): Piece[] {
  const P = new Plan();
  pier(P, 0, 0, 4, 10);
  return finish(P, 1);
}

function longPier(): Piece[] {
  const P = new Plan();
  pier(P, 0, 0, 4, 16, C.tan, C.dwood);
  return finish(P, 1);
}

function netShed(): Piece[] {
  const P = new Plan();
  const top = walls(P, 0, 0, 5, 6, 0, 3, C.navy, [{ side: 's', at: 1, k: 'door', course: 0, c: C.yellow }, { side: 'e', at: 2, k: 'win', course: 1 }], C.blue);
  gableRoof(P, 0, 0, 5, 6, top, C.terracotta, C.navy);
  return finish(P, 1);
}

function fishMarket(): Piece[] {
  const P = new Plan();
  // Back wall with windows, open front with a counter, striped awning.
  P.add('win', 1, 3, 0, 2, C.white).add('win', 5, 3, 0, 2, C.white);
  P.run(0, 0, 0, 8, true, C.white);
  for (const y of [3, 6]) for (const x of [0, 3, 4, 7]) P.add('b1', x, y, 0, 0, C.cream);
  P.run(0, 9, 0, 8, true, C.white, true);
  stall(P, 0, 1, 8, 5, C.red, C.white, C.teal);
  return finish(P, 1);
}

function crane(): Piece[] {
  const P = new Plan();
  for (let cr = 0; cr < 8; cr++) P.add('b22', 0, cr * 3, 0, 0, cr % 2 ? C.orange : C.yellow);
  const t = 24;
  P.add('b2', 0, t, 1, 0, C.charcoal).add('b2', 0, t, 0, 0, C.charcoal);
  P.add('b2', 0, t + 3, 1, 0, C.lblue).add('b2', 0, t + 3, 0, 0, C.lblue);
  for (const z of [0, 1]) {
    P.add('b4', -2, t + 6, z, 0, C.yellow).add('b4', 2, t + 6, z, 0, C.yellow).add('b4', 6, t + 6, z, 0, C.yellow);
  }
  P.add('b22', -3, t + 3, 0, 0, C.dstone);
  P.add('r1', 9, t + 3, 0, 0, C.charcoal).add('r1', 9, t, 0, 0, C.charcoal).add('r1', 9, t - 3, 0, 0, C.red);
  return finish(P, 1);
}

function warehouse(): Piece[] {
  const P = new Plan();
  const op: Op[] = [
    { side: 's', at: 3, k: 'door', course: 0, c: C.dgreen },
    { side: 's', at: 0, k: 'win', course: 4 },
    { side: 's', at: 3, k: 'win', course: 4 },
    { side: 's', at: 6, k: 'win', course: 4 },
    { side: 'e', at: 2, k: 'win', course: 1 },
    { side: 'w', at: 2, k: 'win', course: 1 },
  ];
  const top = walls(P, 0, 0, 8, 6, 0, 6, C.brick, op, C.terracotta);
  gableRoof(P, 0, 0, 8, 6, top, C.dgreen, C.brick);
  return finish(P, 1);
}

function harborOffice(): Piece[] {
  const P = new Plan();
  const op: Op[] = [{ side: 's', at: 2, k: 'door', course: 0, c: C.navy }, { side: 's', at: 5, k: 'win', course: 1 }];
  for (const course of [4, 7]) {
    op.push({ side: 's', at: 0, k: 'win', course }, { side: 's', at: 5, k: 'win', course });
    op.push({ side: 'e', at: 2, k: 'win', course }, { side: 'w', at: 2, k: 'win', course });
  }
  op.push({ side: 'e', at: 2, k: 'win', course: 1 }, { side: 'w', at: 2, k: 'win', course: 1 });
  const top = walls(P, 0, 0, 7, 7, 0, 9, (cr) => (cr === 3 || cr === 6 ? C.white : C.cream), op, C.white);
  for (let i = 0; i < 5; i++) P.add('b1', 5, top + i * 3, 1, 0, C.brick);
  hipRoof(P, 0, 0, 7, 7, top, C.navy);
  return finish(P, 1);
}

function bakery(): Piece[] {
  const P = new Plan();
  const op: Op[] = [
    { side: 's', at: 1, k: 'door', course: 0, c: C.red },
    { side: 's', at: 4, k: 'win', course: 0 },
    { side: 's', at: 6, k: 'win', course: 0 },
    { side: 'e', at: 2, k: 'win', course: 1 },
    { side: 'w', at: 2, k: 'win', course: 1 },
  ];
  for (const course of [4, 7]) {
    for (const at of [1, 4, 6]) op.push({ side: 's', at, k: 'win', course });
    op.push({ side: 'e', at: 2, k: 'win', course }, { side: 'w', at: 2, k: 'win', course }, { side: 'n', at: 3, k: 'win', course });
  }
  const top = walls(P, 0, 0, 9, 7, 0, 9, (cr) => (cr < 3 ? C.cream : C.yellow), op, C.orange);
  for (let i = 0; i < 6; i++) P.add('b1', 1, top + i * 3, 1, 0, C.brick);
  gableRoof(P, 0, 0, 9, 7, top, C.brick, C.yellow);
  return finish(P, 0);
}

function marketStalls(): Piece[] {
  const P = new Plan();
  stall(P, 0, 0, 6, 4, C.blue, C.white, C.wood);
  stall(P, 7, 0, 6, 4, C.green, C.white, C.wood);
  stall(P, 14, 0, 6, 4, C.orange, C.cream, C.wood);
  return finish(P, 0);
}

function bridge(): Piece[] {
  const P = new Plan();
  // Spans the canal along x: posts in the water, plate deck, railings and lamps.
  const len = 12, w = 4;
  for (const x of [2, 5, 9]) for (const z of [0, w - 1]) {
    P.add('r1', x, -7, z, 0, C.dstone).add('r1', x, -4, z, 0, C.dstone);
  }
  for (let x = 0; x < len; x++) P.add('p4', x, -1, 0, 1, x % 3 === 0 ? C.dwood : C.wood);
  for (const z of [0, w - 1]) {
    for (const x of [0, 3, 4, 7, 8, 11]) P.add('r1', x, 0, z, 0, C.white);
    P.add('p4', 0, 3, z, 0, C.white).add('p4', 4, 3, z, 0, C.white).add('p4', 8, 3, z, 0, C.white);
  }
  for (const x of [0, 11]) for (const z of [0, w - 1]) {
    P.add('r1', x, 4, z, 0, C.charcoal).add('r1', x, 7, z, 0, C.charcoal).add('b1', x, 10, z, 0, C.yellow);
  }
  return finish(P, 0);
}

function cafe(): Piece[] {
  const P = new Plan();
  const op: Op[] = [
    { side: 's', at: 0, k: 'win', course: 0 },
    { side: 's', at: 2, k: 'win', course: 0 },
    { side: 's', at: 4, k: 'door', course: 0, c: C.dgreen },
    { side: 's', at: 7, k: 'win', course: 0 },
    { side: 'e', at: 2, k: 'win', course: 0 },
    { side: 'w', at: 2, k: 'win', course: 0 },
  ];
  for (const course of [4, 7]) {
    for (const at of [0, 3, 6]) op.push({ side: 's', at, k: 'win', course });
    op.push({ side: 'e', at: 2, k: 'win', course }, { side: 'w', at: 2, k: 'win', course });
  }
  const top = walls(P, 0, 0, 9, 6, 0, 9, (cr) => (cr < 3 ? C.pink : C.white), op, C.cream);
  // Striped awning over the ground floor.
  for (let x = 0; x < 9; x++) P.add('wg', x, 9, 6, 0, x % 2 ? C.white : C.dgreen);
  hipRoof(P, 0, 0, 9, 6, top, C.dgreen);
  return finish(P, 0);
}

function bandstand(): Piece[] {
  const P = new Plan();
  P.deck(0, 0, 0, 10, 10, (j) => (j % 2 ? C.white : C.cream));
  P.deck(1, 1, 1, 8, 8, (j) => (j % 2 ? C.cream : C.white));
  const posts: [number, number][] = [[0, 0], [9, 0], [0, 9], [9, 9], [0, 4], [9, 5], [4, 0], [5, 9], [0, 7], [9, 2], [7, 0], [2, 9]];
  for (const [x, z] of posts) {
    for (let cr = 0; cr < 4; cr++) P.add('r1', x, 1 + cr * 3, z, 0, C.white);
  }
  // Low railing between the posts.
  for (const z of [0, 9]) P.run(1, 1, z, 8, true, C.cream);
  for (const x of [0, 9]) P.run(x, 1, 1, 8, false, C.cream);
  hipRoof(P, 0, 0, 10, 10, 13, (x, z) => ((x + z) % 2 ? C.red : C.white));
  return finish(P, 0);
}

function rowHouses(): Piece[] {
  const P = new Plan();
  const a: Op[] = [
    { side: 's', at: 0, k: 'door', course: 0, c: C.white },
    { side: 's', at: 3, k: 'win', course: 0 },
    { side: 's', at: 0, k: 'win', course: 4 },
    { side: 's', at: 3, k: 'win', course: 4 },
    { side: 's', at: 0, k: 'win', course: 7 },
    { side: 's', at: 3, k: 'win', course: 7 },
  ];
  const houses: [number, number, number, number, number][] = [
    [0, C.lblue, C.sky, C.charcoal, C.navy],
    [6, C.orange, C.yellow, C.terracotta, C.navy],
    [12, C.purple, C.pink, C.charcoal, C.yellow],
  ];
  for (const [x, wall, alt, roof, door] of houses) {
    const top = walls(P, x, 0, 6, 6, 0, 9, wall, a.map((o) => ({ ...o, at: o.at + (x === 6 ? 1 : 0), c: o.k === 'door' ? door : undefined })), alt);
    gableRoof(P, x, 0, 6, 6, top, roof, wall);
  }
  return finish(P, 0);
}

function fountain(): Piece[] {
  const P = new Plan();
  // Paved square, a ring basin, a pillar with a little bowl on top, four lamps.
  P.deck(0, 0, 0, 10, 10, (j) => (j % 2 ? C.stone : C.tan));
  for (let i = 0; i < 2; i++) {
    const y = 1 + i * 3;
    P.run(2, y, 2, 6, true, C.white, i === 1);
    P.run(2, y, 7, 6, true, C.white, i === 1);
    P.run(2, y, 3, 4, false, C.white);
    P.run(7, y, 3, 4, false, C.white);
  }
  P.deck(3, 1, 3, 4, 4, C.lblue);
  for (let cr = 0; cr < 4; cr++) P.add('b22', 4, 2 + cr * 3, 4, 0, cr % 2 ? C.white : C.stone);
  P.add('p4', 3, 14, 4, 0, C.white).add('p4', 3, 14, 5, 0, C.white).add('p2', 4, 14, 3, 0, C.white).add('p2', 4, 14, 6, 0, C.white);
  P.add('r1', 4, 15, 4, 0, C.lblue).add('r1', 5, 15, 5, 0, C.lblue);
  for (const [x, z] of [[0, 0], [9, 0], [0, 9], [9, 9]]) {
    P.add('r1', x, 1, z, 0, C.charcoal).add('r1', x, 4, z, 0, C.charcoal).add('r1', x, 7, z, 0, C.charcoal).add('b1', x, 10, z, 0, C.yellow);
  }
  // Benches.
  for (const [x, z, r] of [[1, 4, 1], [8, 4, 1], [4, 1, 0], [4, 8, 0]] as [number, number, number][]) {
    if (r) P.add('b2', x, 1, z, 1, C.wood).add('p2', x, 4, z, 1, C.dwood);
    else P.add('b2', x, 1, z, 0, C.wood).add('p2', x, 4, z, 0, C.dwood);
  }
  return finish(P, 0);
}

function bellTower(): Piece[] {
  const P = new Plan();
  const op: Op[] = [{ side: 's', at: 2, k: 'door', course: 0, c: C.dwood }];
  for (const course of [5, 10]) for (const side of ['s', 'e', 'w', 'n'] as const) op.push({ side, at: 2, k: 'win', course });
  const top = walls(P, 0, 0, 6, 6, 0, 15, (cr) => (cr % 5 === 4 ? C.white : C.stone), op, C.dstone);
  for (const [x, z] of [[0, 0], [5, 0], [0, 5], [5, 5]]) {
    P.add('r1', x, top, z, 0, C.white).add('r1', x, top + 3, z, 0, C.white).add('r1', x, top + 6, z, 0, C.white);
  }
  P.add('b22', 2, top, 2, 0, C.yellow); // the bell
  hipRoof(P, 0, 0, 6, 6, top + 9, C.teal);
  return finish(P, 0);
}

function cliffSteps(): Piece[] {
  const P = new Plan();
  // Four steps up the cliff, eight studs wide, with lamp posts at the top.
  for (let s = 0; s < 4; s++) {
    for (let h = 0; h <= s; h++) {
      const c = h === s ? C.tan : C.stone;
      P.add('b4', 0, h * 3, 3 - s, 0, c).add('b4', 4, h * 3, 3 - s, 0, c);
    }
  }
  for (const x of [-1, 8]) for (let s = 0; s < 4; s++) for (let h = 0; h <= s; h++) P.add('b1', x, h * 3, 3 - s, 0, h === s ? C.dstone : C.stone);
  for (const x of [-1, 8]) P.add('r1', x, 12, 0, 0, C.charcoal).add('r1', x, 15, 0, 0, C.charcoal).add('b1', x, 18, 0, 0, C.yellow);
  return finish(P, 2);
}

function lifeboatStation(): Piece[] {
  const P = new Plan();
  const op: Op[] = [
    { side: 's', at: 1, k: 'door', course: 0, c: C.red },
    { side: 's', at: 5, k: 'door', course: 0, c: C.red },
    { side: 'e', at: 3, k: 'win', course: 1 },
    { side: 'w', at: 3, k: 'win', course: 1 },
    { side: 's', at: 1, k: 'win', course: 4 },
    { side: 's', at: 5, k: 'win', course: 4 },
    { side: 'n', at: 3, k: 'win', course: 4 },
  ];
  const top = walls(P, 0, 0, 8, 8, 0, 6, (cr) => (cr % 3 === 2 ? C.red : C.white), op, C.cream);
  hipRoof(P, 0, 0, 8, 8, top, C.charcoal, 2);
  // A little lookout cupola on the roof.
  const y = top + 6;
  P.deck(2, y, 2, 4, 4, C.charcoal);
  for (const [x, z] of [[2, 2], [5, 2], [2, 5], [5, 5]]) P.add('r1', x, y + 1, z, 0, C.white);
  hipRoof(P, 2, 2, 4, 4, y + 4, C.red);
  // Slipway into the water.
  for (let i = 0; i < 5; i++) P.add('p4', 2, -1 - (i > 2 ? 1 : 0), 8 + i, 0, C.wood);
  return finish(P, 3);
}

function lookout(): Piece[] {
  const P = new Plan();
  const op: Op[] = [{ side: 's', at: 2, k: 'door', course: 0, c: C.navy }];
  for (const course of [4, 8]) for (const side of ['s', 'e', 'w', 'n'] as const) if (!(course === 4 && side === 's')) op.push({ side, at: 2, k: 'win', course });
  const top = walls(P, 1, 1, 6, 6, 0, 11, (cr) => (cr % 4 === 3 ? C.navy : C.cream), op, C.white);
  P.deck(0, top, 0, 8, 8, C.wood);
  for (let i = 0; i < 8; i += 2) {
    P.add('r1', i, top + 1, 0, 0, C.white).add('r1', 7 - i, top + 1, 7, 0, C.white);
    if (i > 0) P.add('r1', 0, top + 1, 7 - i, 0, C.white).add('r1', 7, top + 1, i, 0, C.white);
  }
  for (const [x, z] of [[1, 1], [6, 1], [1, 6], [6, 6]]) P.add('r1', x, top + 1, z, 0, C.white).add('r1', x, top + 4, z, 0, C.white);
  hipRoof(P, 0, 0, 8, 8, top + 7, C.navy);
  return finish(P, 0);
}

function boathouse(): Piece[] {
  const P = new Plan();
  // On posts over the water; open toward the bay (+z before turning).
  const W = 9, D = 11;
  for (const x of [0, W - 1]) for (const z of [0, 3, 6, 9, D - 1]) {
    P.add('r1', x, -7, z, 0, C.dwood).add('r1', x, -4, z, 0, C.dwood);
  }
  P.deck(0, -1, 0, W, D, (j) => (j % 3 === 0 ? C.dwood : C.wood));
  for (let cr = 0; cr < 5; cr++) {
    const y = cr * 3;
    const a = cr % 2 ? C.white : C.red, b = cr % 2 ? C.red : C.white;
    if (cr === 1 || cr === 2) {
      P.run(0, y, 0, 3, true, a);
      P.run(6, y, 0, 3, true, a);
      if (cr === 1) P.add('win', 3, y, 0, 2, C.white);
      if (cr === 1) P.add('b1', 5, y, 0, 0, a).add('b1', 5, y + 3, 0, 0, a);
    } else P.run(0, y, 0, W, true, a);
    P.run(0, y, 1, D - 1, false, b, cr % 2 === 1);
    P.run(W - 1, y, 1, D - 1, false, b, cr % 2 === 1);
  }
  gableRoof(P, 0, 0, W, D, 15, C.charcoal, C.white);
  return finish(P, 3);
}

function cottage(): Piece[] {
  const P = new Plan();
  const op: Op[] = [
    { side: 's', at: 4, k: 'door', course: 0, c: C.red },
    { side: 's', at: 1, k: 'win', course: 1 },
    { side: 's', at: 7, k: 'win', course: 1 },
    { side: 'w', at: 2, k: 'win', course: 1 },
    { side: 'e', at: 2, k: 'win', course: 1 },
    { side: 's', at: 1, k: 'win', course: 4 },
    { side: 's', at: 4, k: 'win', course: 4 },
    { side: 's', at: 7, k: 'win', course: 4 },
    { side: 'w', at: 3, k: 'win', course: 4 },
    { side: 'e', at: 3, k: 'win', course: 4 },
  ];
  const top = walls(P, 0, 0, 10, 7, 0, 6, (cr) => (cr < 3 ? C.white : C.cream), op, C.cream);
  for (let i = 0; i < 5; i++) P.add('b1', 1, top + i * 3, 1, 0, C.stone);
  gableRoof(P, 0, 0, 10, 7, top, C.red, C.cream);
  // Garden fence along the front.
  for (let x = -1; x <= 11; x += 2) P.add('r1', x, 0, 9, 0, C.white);
  P.add('p4', -1, 3, 9, 0, C.white).add('p4', 3, 3, 9, 0, C.white).add('p4', 7, 3, 9, 0, C.white).add('p1', 11, 3, 9, 0, C.white);
  return finish(P, 3);
}

function lighthouse(): Piece[] {
  const P = new Plan();
  const stripe = (cr: number) => (Math.floor(cr / 3) % 2 ? C.red : C.bwhite);
  // Base: 12x12 stone with a door, capped with a deck.
  let y = walls(P, 0, 0, 12, 12, 0, 5, C.stone, [{ side: 's', at: 5, k: 'door', course: 0, c: C.navy }, { side: 'e', at: 5, k: 'win', course: 1 }, { side: 'w', at: 5, k: 'win', course: 1 }, { side: 'n', at: 5, k: 'win', course: 1 }, { side: 's', at: 1, k: 'win', course: 1 }, { side: 's', at: 9, k: 'win', course: 1 }], C.dstone);
  P.deck(0, y, 0, 12, 12, C.dstone);
  y += 1;
  // Striped tower: 10x10, with little windows spiralling up.
  const op: Op[] = [];
  const sides: Op['side'][] = ['s', 'e', 'n', 'w'];
  for (let i = 0; i < 9; i++) op.push({ side: sides[i % 4], at: 4, k: 'win', course: 2 + i * 3 });
  walls(P, 1, 1, 10, 10, y, 29, stripe, op);
  y += 87;
  // Gallery: a plate ring wider than the tower, railing posts, lantern and dome.
  P.deck(0, y, 0, 12, 12, C.charcoal);
  y += 1;
  for (let i = 0; i < 12; i += 2) {
    P.add('r1', i, y, 0, 0, C.charcoal).add('r1', 11 - i, y, 11, 0, C.charcoal);
    if (i > 0) P.add('r1', 0, y, 11 - i, 0, C.charcoal).add('r1', 11, y, i, 0, C.charcoal);
  }
  P.deck(2, y, 2, 8, 8, C.charcoal);
  P.add('lan', 4, y + 1, 4, 0, C.charcoal);
  P.add('dome', 4, y + 7, 4, 0, C.red);
  return finish(P, 0);
}

// ---------- the build order ----------

interface Spec {
  id: string;
  name: string;
  district: DistrictId;
  at: [number, number, number];
  plan: () => Piece[];
  reward: Building['reward'];
  flags?: [number, number, number][];
  smoke?: [number, number, number][];
}

const SPECS: Spec[] = [
  { id: 'jetty', name: 'Jetty', district: 'wharf', at: [-9, -10, 0], plan: jetty, reward: { helpers: 0, boat: 'dinghy' } },
  { id: 'shed', name: 'Net Shed', district: 'wharf', at: [-19, -20, 0], plan: netShed, reward: { helpers: 1 } },
  { id: 'longpier', name: 'Long Pier', district: 'wharf', at: [-6, 6, 0], plan: longPier, reward: { helpers: 0, boat: 'trawler' } },
  { id: 'fishmarket', name: 'Fish Market', district: 'wharf', at: [-20, -6, 0], plan: fishMarket, reward: { helpers: 1 } },
  { id: 'crane', name: 'Dock Crane', district: 'wharf', at: [-17, 13, 0], plan: crane, reward: { helpers: 0, boat: 'barge' } },
  { id: 'warehouse', name: 'Warehouse', district: 'wharf', at: [-28, 6, 0], plan: warehouse, reward: { helpers: 0, gift: 'Crates stacked and ready' } },
  { id: 'office', name: "Harbor Master's Office", district: 'wharf', at: [-32, -14, 0], plan: harborOffice, reward: { helpers: 1 }, smoke: [[5.5, 42, 1.5]], flags: [[3.5, 40, 3.5]] },

  { id: 'stalls', name: 'Market Stalls', district: 'market', at: [-8, -23.5, 0], plan: marketStalls, reward: { helpers: 1 } },
  { id: 'bakery', name: 'Bakery', district: 'market', at: [-13.5, -34.5, 0], plan: bakery, reward: { helpers: 0, boat: 'trawler' }, smoke: [[1.5, 48, 1.5]] },
  { id: 'bridge', name: 'Canal Bridge', district: 'market', at: [5.5, -28.5, 0], plan: bridge, reward: { helpers: 0, gift: 'Street lamps glow' } },
  { id: 'fountain', name: 'Fountain Square', district: 'market', at: [-2, -37, 0], plan: fountain, reward: { helpers: 0, gift: 'The fountain sparkles again' } },
  { id: 'cafe', name: 'Harbor Café', district: 'market', at: [16.5, -29, 0], plan: cafe, reward: { helpers: 1 } },
  { id: 'bandstand', name: 'Bandstand', district: 'market', at: [29, -28, 0], plan: bandstand, reward: { helpers: 0, gift: 'The band plays again' }, flags: [[5, 26, 5]] },
  { id: 'rowhouses', name: 'Row Houses', district: 'market', at: [-9, -48, 0], plan: rowHouses, reward: { helpers: 1 } },
  { id: 'belltower', name: 'Bell Tower', district: 'market', at: [21, -45, 0], plan: bellTower, reward: { helpers: 0, boat: 'ferry' }, flags: [[3, 64, 3]] },

  { id: 'steps', name: 'Cliff Steps', district: 'point', at: [38, 2, 0], plan: cliffSteps, reward: { helpers: 0, gift: 'A path to the point' } },
  { id: 'boathouse', name: 'Boathouse', district: 'point', at: [25, -12, 0], plan: boathouse, reward: { helpers: 0, boat: 'dinghy' } },
  { id: 'lifeboat', name: 'Lifeboat Station', district: 'point', at: [40, -15, 0], plan: lifeboatStation, reward: { helpers: 0, gift: 'Lifeboat crew on watch' }, flags: [[4, 34, 4]] },
  { id: 'lookout', name: 'Lookout Tower', district: 'point', at: [32, 11, 12], plan: lookout, reward: { helpers: 0, gift: 'Gulls come home' }, flags: [[4, 48, 4]] },
  { id: 'cottage', name: "Keeper's Cottage", district: 'point', at: [45, 17, 12], plan: cottage, reward: { helpers: 1 }, smoke: [[1.5, 36, 1.5]] },
  { id: 'lighthouse', name: 'The Lighthouse', district: 'point', at: [40, 32, 12], plan: lighthouse, reward: { helpers: 0 } },
];

export const BUILDINGS: Building[] = SPECS.map((s) => {
  const pieces = s.plan();
  const move = (pts?: [number, number, number][]) =>
    pts?.map(([x, y, z]): [number, number, number] => {
      const [mx, mz] = finishPoint(x, z);
      return [mx, y, mz];
    });
  return {
    id: s.id,
    name: s.name,
    district: s.district,
    wx: s.at[0],
    wz: s.at[1],
    base: s.at[2],
    pieces,
    deps: supports(pieces),
    reward: s.reward,
    flags: move(s.flags),
    smoke: move(s.smoke),
  };
});

export const TOTAL_PIECES = BUILDINGS.reduce((n, b) => n + b.pieces.length, 0);

export function districtOf(i: number): District {
  const b = BUILDINGS[Math.min(i, BUILDINGS.length - 1)];
  return DISTRICTS.find((d) => d.id === b.district)!;
}

/** Index of the last building in each district. */
export const DISTRICT_ENDS = DISTRICTS.map((d) => BUILDINGS.map((b) => b.district).lastIndexOf(d.id));
