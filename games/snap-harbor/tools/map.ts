// Prints a top-down ASCII map of the land and every building footprint (1 char = 1 stud).
import { BUILDINGS, DISTRICTS } from '../src/sim/content.ts';
import { dims } from '../src/sim/pieces.ts';
const X0 = -56, X1 = 60, Z0 = -62, Z1 = 42;
const g: string[][] = [];
for (let z = Z0; z < Z1; z++) g.push(Array.from({ length: X1 - X0 }, () => '~'));
const set = (x: number, z: number, ch: string) => {
  const r = Math.floor(z) - Z0, c = Math.floor(x) - X0;
  if (r >= 0 && r < g.length && c >= 0 && c < g[0].length) g[r][c] = ch;
};
for (const d of DISTRICTS) for (const [x0, z0, x1, z1, y] of d.land) for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) set(x, z, y > 0 ? ':' : '.');
BUILDINGS.forEach((b, i) => {
  const ch = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i];
  for (const p of b.pieces) {
    const d = dims(p);
    for (let x = 0; x < d.l; x++) for (let z = 0; z < d.d; z++) set(b.wx + p.x + x, b.wz + p.z + z, ch);
  }
  console.log(ch, b.id, 'x', b.wx, 'z', b.wz);
});
for (let r = 0; r < g.length; r += 1) console.log(String(r + Z0).padStart(4) + ' ' + g[r].join(''));
