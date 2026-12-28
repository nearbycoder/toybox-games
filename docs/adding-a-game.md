# Adding a game

Each game is one folder under `games/`. The build finds it, builds it into `dist/<game>/`, and adds a card for it to the picker. You don't edit any shared file.

## 1. The folder

```
games/my-game/
  index.html         <script type="module" src="./src/main.ts"> and a #app root
  vite.config.ts     copy one from another game; change the folder name and dev port
  tsconfig.json      copy one from another game
  card.json          see below
  cover.jpg          960×540 JPEG, the picker card image
  src/               TypeScript
  public/            sounds, images and models, served next to index.html
```

`public/` also holds what a phone needs to install the game as an app: `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (keep the subject in the middle 80%) and `apple-touch-icon.png` (180×180). Copy the manifest and the matching `<head>` tags from another game, then change the name, the colours and the `id` (`/toybox-games/my-game/`). In `index.html`, link them with a leading slash (`/manifest.webmanifest`); Vite turns that into a relative path.

Folder names are lowercase with dashes (`my-game`). That name is the game's URL: `/my-game/`.

`vite.config.ts` must keep these:

- `base: './'`, so all paths are relative;
- `outDir` set to `../../dist/<game>`;
- the `@core` alias.

## 2. `card.json`

```json
{
  "order": 12,
  "title": "My Game",
  "tagline": "One short line",
  "description": "Two sentences for the picker card: what you do and why it's fun.",
  "chips": ["Logic", "3D", "20 levels"],
  "accent": "#2f7fe0",
  "coverAlt": "What the cover image shows",
  "controls": "Mouse, keyboard or touch",
  "summary": "A longer line for the README table: the idea, how much content there is, and the tech (Canvas 2D or Three.js)."
}
```

- `order` sets the game's place in the picker.
- `accent` colours the tagline and the Play button. White text must be readable on it.

## 3. Shared code in `core/`

Import it with `@core/...`:

- `@core/save`: `new SaveStore(key, fresh, migrate?)`. It saves one JSON document per game in localStorage, with writes debounced. Use a key unique to your game, such as `mygame.v1`.
- `@core/audio`: `AudioEngine` is a Web Audio mixer with SFX and music buses. It unlocks on the first gesture, mutes while the tab is hidden, and loops music cleanly.
- `@core/storage`: `storageGet` and `storageSet`, with an in-memory fallback.
- `@core/device`: `guessDevice()`.

If you need to change shared code, copy it into your game rather than changing `core/` for everyone.

## 4. House rules

- **No ads, no trackers, no external requests.** Bundle fonts and assets; don't load from CDNs.
- **Every input works.** Mouse, touch and keyboard. Clicks or taps must work for every core action, not just drags.
- **Phones.** Phones in portrait and landscape. Keep UI text at least 12 px at 390×844, and don't let anything get cut off.
- **Teach by playing.** A first-time player should be doing something within about 10 seconds, with no walls of text.
- **"← All games" link.** Put an `<a href="../">` back to the picker on the title screen, not during play.
- **Saves.** Save progress with `SaveStore`.
- **Checked content.** Every level must be checked by code to be solvable.
- **Generic bricks.** Generic toy bricks only, with no brand names or look-alike logos.
- **Licences.** Everything you add must be MIT-compatible. List any new third-party library or asset licence in the README.

## 5. Check it

```sh
npm run typecheck -- my-game
npm run build -- my-game
npm run preview          # then open http://localhost:4173/my-game/
npm run readme           # adds your game to the README table
```
