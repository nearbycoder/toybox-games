// Type-checks every game (each has its own tsconfig), or only the ones named.
//   npm run typecheck                 all games
//   npm run typecheck -- overhang     one game
import { execFileSync } from 'node:child_process';
import { ROOT, GAMES } from './games.mjs';

const only = process.argv.slice(2);
const games = only.length ? only : GAMES;
const tsc = `${ROOT}node_modules/typescript/bin/tsc`;
let failed = 0;
for (const game of games) {
  try {
    execFileSync(process.execPath, [tsc, '--noEmit', '-p', `games/${game}/tsconfig.json`], { cwd: ROOT, stdio: 'inherit' });
    console.log(`✔ ${game}`);
  } catch {
    failed++;
    console.log(`✘ ${game}`);
  }
}
process.exit(failed ? 1 : 0);
