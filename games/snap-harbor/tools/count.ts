import { BUILDINGS, TOTAL_PIECES } from '../src/sim/content.ts';
import { dims } from '../src/sim/pieces.ts';
for (const b of BUILDINGS) {
  // overlap check
  const occ = new Map<string, number>();
  let clash = 0;
  b.pieces.forEach((p, i) => {
    const d = dims(p);
    for (let x = 0; x < d.l; x++) for (let z = 0; z < d.d; z++) for (let y = 0; y < d.h; y++) {
      const k = `${p.x + x},${p.y + y},${p.z + z}`;
      if (occ.has(k)) clash++;
      occ.set(k, i);
    }
  });
  const kinds: Record<string, number> = {};
  for (const p of b.pieces) kinds[p.k] = (kinds[p.k] ?? 0) + 1;
  const ys = b.pieces.map((p) => p.y);
  console.log(b.id.padEnd(11), String(b.pieces.length).padStart(4), 'clash', clash, 'y', Math.min(...ys), Math.max(...ys), JSON.stringify(kinds));
}
console.log('total', TOTAL_PIECES);
