# Toybox Games

Free, open-source puzzle games for the browser, made of toy bricks, gears and other little machines. No ads. No accounts, cookies or player tracking. The website counts visitors, page views and play clicks anonymously. Progress saves in your own browser.

**Play them here: https://nearbycoder.github.io/toybox-games/**

<!-- games:start -->
| | Game | What it is |
|---|---|---|
| <img src="games/stud-logic/cover.jpg" width="220" alt="Stud Logic"> | **[Stud Logic](https://nearbycoder.github.io/toybox-games/stud-logic/)** | Picture-logic (nonogram) puzzles on a board of toy bricks. A finished puzzle rises into a 3D brick model you can spin. 120 puzzles on themed shelves, plus a daily puzzle. Three.js. |
| <img src="games/daily-brick/cover.jpg" width="220" alt="Daily Brick"> | **[Daily Brick](https://nearbycoder.github.io/toybox-games/daily-brick/)** | Brick-tower logic puzzles. Every row and column holds one tower of each height, and the edge clues count the towers you can see. Three new puzzles every day (4×4, 5×5, 6×6), an archive and endless play. Canvas 2D. |
| <img src="games/gear-garden/cover.jpg" width="220" alt="Gear Garden"> | **[Gear Garden](https://nearbycoder.github.io/toybox-games/gear-garden/)** | A contraption puzzle. Fit gears and belts on a pegboard, press Run, and get the water and seeds where they need to go. 30 machines in three gardens, plus a daily machine. Canvas 2D with planck.js physics. |
| <img src="games/fishbowl-express/cover.jpg" width="220" alt="Fishbowl Express"> | **[Fishbowl Express](https://nearbycoder.github.io/toybox-games/fishbowl-express/)** | A build-then-run physics puzzle. Snap a cart together from a small kit, press Go, and carry a sloshing goldfish bowl to the finish. 30 courses in three worlds, plus a daily course. Three.js with Rapier physics. |
| <img src="games/unbuild/cover.jpg" width="220" alt="Unbuild"> | **[Unbuild](https://nearbycoder.github.io/toybox-games/unbuild/)** | A cozy clearing incremental. Pop a brick sculpture apart, fill colour bins for coins, buy upgrades and helper robots, and find the treasure hidden in each of six sculptures, from a rubber duck to a dragon. About 30 to 45 minutes to the ending. Three.js. |
| <img src="games/tumbler-and-pin/cover.jpg" width="220" alt="Tumbler & Pin"> | **[Tumbler & Pin](https://nearbycoder.github.io/toybox-games/tumbler-and-pin/)** | A locksmith puzzle game in 3D cutaways. Open 24 locks for the townsfolk across five lock families (pin tumbler, wafer, lever, disc detainer and combination dial), each with its own logic, and collect every key. Three.js. |
| <img src="games/overhang/cover.jpg" width="220" alt="Overhang"> | **[Overhang](https://nearbycoder.github.io/toybox-games/overhang/)** | Side-view brick-fitting puzzles. Fill the outline with the tray's bricks, and every brick must grip a stud of the brick below, so ledges and bridges take planning. 36 hand-made levels in five sets, plus endless generated builds, every one proved solvable by a solver. Canvas 2D. |
| <img src="games/brick-box/cover.jpg" width="220" alt="Brick Box"> | **[Brick Box](https://nearbycoder.github.io/toybox-games/brick-box/)** | A 3D puzzle box made of toy bricks. Every compartment is held shut by a latch on a string, pulled by a small machine that is missing a piece. Three boxes, about half an hour. Three.js. |
| <img src="games/slot-and-slide/cover.jpg" width="220" alt="Slot & Slide"> | **[Slot & Slide](https://nearbycoder.github.io/toybox-games/slot-and-slide/)** | A 3D assembly puzzle. Each interlocking brick piece slides in along one straight open path; find the order that fills the frame, then lock it with the gold key. 28 hand-tuned puzzles in four sets, all checked by a solver, plus a generated daily puzzle. Three.js. |
| <img src="games/snap-harbor/cover.jpg" width="220" alt="Snap Harbor"> | **[Snap Harbor](https://nearbycoder.github.io/toybox-games/snap-harbor/)** | A cozy restoration builder. Boats bring bricks, you and your helpers snap them into glowing blueprints, and three districts come back to life on the way to lighting the lighthouse. About half an hour from storm to lighthouse. Three.js. |
| <img src="games/assembly-arm/cover.jpg" width="220" alt="Assembly Arm"> | **[Assembly Arm](https://nearbycoder.github.io/toybox-games/assembly-arm/)** | A programming puzzle. Snap command bricks into a short program (12 at most), run it, and watch a robot arm build the model on the blueprint. 26 levels in four workshops that add one idea at a time: moves, repeats, long bricks that turn, and smart glides. Canvas 2D. |
<!-- games:end -->

Every game works with a mouse, a keyboard or touch, on desktop and phones, in either orientation.

## Run it locally

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev -- stud-logic      # any folder name under games/
```

Build the whole site (the game picker plus every game) into `dist/`, then preview it:

```sh
npm run build
npm run preview                # http://localhost:4173/
```

Other scripts:

- `npm run typecheck` type-checks every game. Add `-- <game>` to check just one.
- `npm run build -- <game>` rebuilds one game plus the picker.
- `npm run readme` regenerates the games table above from each game's `card.json`.

## How it's laid out

```
core/                 shared code: Web Audio mixer, save store, storage, device helper
games/<game>/
  index.html          the game's page
  vite.config.ts      builds into dist/<game>/
  card.json           title, blurb and tags for the picker and this README
  cover.jpg           960×540 picker image
  src/                TypeScript source
  public/             sounds, images and 3D models, copied as-is
site/                 the picker page template (cards are filled in at build time)
scripts/              build, dev, type-check and README helpers
docs/                 how to add a game
.github/workflows/    builds and deploys to GitHub Pages on every push to main
```

Each game is a standalone Vite app with relative paths, so you can copy any `dist/<game>/` folder to any static host and it will run there.

Want to add a game? See [docs/adding-a-game.md](docs/adding-a-game.md). A new folder with a `card.json` shows up in the picker by itself.

## How these were made

The games were built with AI tools:

- code by Claude (Anthropic);
- sound effects and music by ElevenLabs, plus some sounds synthesized in code;
- cover and background art with Gemini (Nano Banana);
- 3D models made procedurally with Sculta and cleaned up with Hullyeah.

## Licence

Everything in this repository is released under the [MIT licence](LICENSE): code, art, sound and models. Use it however you like.

Third-party pieces keep their own licences:

- [three.js](https://github.com/mrdoob/three.js) (MIT);
- [planck.js](https://github.com/piqnt/planck.js) (MIT);
- [Rapier](https://github.com/dimforge/rapier) (Apache 2.0);
- the [Fredoka](https://github.com/hafontia/Fredoka-One) font (SIL Open Font License 1.1).
