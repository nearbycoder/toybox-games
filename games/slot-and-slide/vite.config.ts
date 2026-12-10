import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Builds into dist/slot-and-slide/ at the repo root, next to the other games
// and the game picker, so the whole dist/ folder is one static site.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './', // relative paths, so the game works from any sub-folder
  publicDir: 'public',
  resolve: { alias: { '@core': fileURLToPath(new URL('../../core', import.meta.url)) } },
  build: {
    outDir: fileURLToPath(new URL('../../dist/slot-and-slide', import.meta.url)),
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 0,
    sourcemap: false,
    chunkSizeWarningLimit: 2600,
  },
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
});
