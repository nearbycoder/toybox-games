// Type-checks every game (each has its own tsconfig).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GAMES } from './games.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
let failed = 0;
for (const game of GAMES) {
  try {
    execFileSync('npx', ['tsc', '--noEmit', '-p', `games/${game}/tsconfig.json`], { cwd: root, stdio: 'inherit' });
    console.log(`✔ ${game}`);
  } catch {
    failed++;
    console.log(`✘ ${game}`);
  }
}
process.exit(failed ? 1 : 0);
