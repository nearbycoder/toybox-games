# Toybox Games

Four free, open-source puzzle games for the browser, made of toy bricks, gears and one very patient goldfish. No ads, no accounts, no tracking. Progress saves in your own browser.

**Play them here: https://nearbycoder.github.io/toybox-games/**

| | Game | What it is |
|---|---|---|
| <img src="site/covers/stud-logic.jpg" width="220" alt="Stud Logic"> | **[Stud Logic](https://nearbycoder.github.io/toybox-games/stud-logic/)** | Picture-logic (nonogram) puzzles on a board of toy bricks. A finished puzzle rises into a 3D brick model you can spin. 120 puzzles on themed shelves, plus a daily puzzle. Three.js. |
| <img src="site/covers/daily-brick.jpg" width="220" alt="Daily Brick"> | **[Daily Brick](https://nearbycoder.github.io/toybox-games/daily-brick/)** | Brick-tower logic puzzles. Every row and column holds one tower of each height, and the edge clues count the towers you can see. Three new puzzles every day (4×4, 5×5, 6×6), an archive and endless play. Canvas 2D. |
| <img src="site/covers/gear-garden.jpg" width="220" alt="Gear Garden"> | **[Gear Garden](https://nearbycoder.github.io/toybox-games/gear-garden/)** | A contraption puzzle. Fit gears and belts on a pegboard, press Run, and get the water and seeds where they need to go. 30 machines in three gardens, plus a daily machine. Canvas 2D with planck.js physics. |
| <img src="site/covers/fishbowl-express.jpg" width="220" alt="Fishbowl Express"> | **[Fishbowl Express](https://nearbycoder.github.io/toybox-games/fishbowl-express/)** | A build-then-run physics puzzle. Snap a cart together from a small kit, press Go, and carry a sloshing goldfish bowl to the finish. 30 courses in three worlds, plus a daily course. Three.js with Rapier physics. |

Every game works with a mouse, a keyboard or touch, on desktop and phones, in either orientation. Every puzzle and level is checked by code to have a solution.

## Run it locally

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev:stud-logic        # or dev:daily-brick, dev:gear-garden, dev:fishbowl-express
```

Build the whole site (the game picker plus all four games) into `dist/`, then preview it:

```sh
npm run build
npm run preview               # http://localhost:4173/
```

`npm run typecheck` type-checks every game. `npm run build -- gear-garden` rebuilds one game.

## How it's laid out

```
core/                 shared code: Web Audio mixer, save store, storage, device helper
games/<game>/
  index.html          the game's page
  vite.config.ts      builds into dist/<game>/
  src/                TypeScript source
  public/             sounds, images and 3D models, copied as-is
site/                 the game picker (static HTML), copied to dist/
scripts/              build and type-check helpers
.github/workflows/    builds and deploys to GitHub Pages on every push to main
```

Each game is a standalone Vite app with relative paths, so you can copy any `dist/<game>/` folder to any static host and it will run there.

To add a game:
1. Add a folder under `games/` with its own `vite.config.ts` that outputs to `dist/<game>/`.
2. Add its name to `scripts/games.mjs`.
3. Add a card to `site/index.html`.

## How these were made

The games were built with AI tools:

- code by Claude (Anthropic);
- sound effects and music by ElevenLabs;
- cover and background art with Gemini (Nano Banana);
- 3D models made procedurally with Sculta and cleaned up with Hullyeah.

## Licence

Everything in this repository is released under the [MIT licence](LICENSE): code, art, sound and models. Use it however you like.

Third-party pieces keep their own licences:

- [three.js](https://github.com/mrdoob/three.js) (MIT);
- [planck.js](https://github.com/piqnt/planck.js) (MIT);
- [Rapier](https://github.com/dimforge/rapier) (Apache 2.0);
- the [Fredoka](https://github.com/hafontia/Fredoka-One) font (SIL Open Font License 1.1).
