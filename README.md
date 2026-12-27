# GRIPLINE

A realistic 3D browser car driving and drifting game for PC and Android Chrome (landscape). Presented by AK GAMING.
Single player, fully offline, no accounts. Live build: https://starfall-game-mu.vercel.app/

## Stack

- Vite 6 + TypeScript (strict) + Three.js r170 (the only runtime dependency)
- Vanilla TypeScript and DOM for the interface, plain CSS
- Targets: Samsung Galaxy A06 (4 GB, Android Chrome) and an Intel i5 PC with 4 GB RAM

## Install and run

```bash
npm install
npm run dev        # development server (includes development-only tools such as ?coins=N and the Test Drive button)
npm run build      # type check + production build into dist/
npm run preview    # serve the production build locally
```

## Tests

```bash
npm test           # type-checks the tests and runs all unit test suites (plain Node, no test framework)
npm run typecheck  # strict TypeScript only
```

### Browser tests (`tests/browser/`)

The browser tests drive a real Chromium with Playwright. Playwright is **not** a dependency of the game, so install it only where you run them:

```bash
npm i -D playwright && npx playwright install chromium     # or set PLAYWRIGHT_PATH to an existing install
npm run dev                                                # terminal 1: DEV_URL=http://localhost:5173/
npm run build && npm run preview                           # terminal 2: PROD_URL=http://localhost:4173/
DEV_URL=http://localhost:5173/ PROD_URL=http://localhost:4173/ node tests/browser/menu.browser.cjs
DEV_URL=http://localhost:5173/ PROD_URL=http://localhost:4173/ node tests/browser/wallet.browser.cjs
DEV_URL=http://localhost:5173/ node tests/browser/pause.browser.cjs
```

The pause tests (`pause.browser.cjs`) cover the four-option pause menu, the FPS/Graphics Settings panel and main-menu FPS. They also cover the main menu at 1280x720, 915x412 and 640x360 (layout, no overlap or clipping, navigation, PLAY, car drag),
render suspension while the menu is covered (draw-call counts), the Garage, the dev-only Test Drive button, and the new-player wallet.
Note: `npm i -D playwright` changes `package.json`; do not commit that unless you want Playwright as a project dependency.

## Phase 1 status

Done: loading and splash flow, GRIPLINE branding, premium main menu, Game Mode and location selection, nine city entries,
Garage (paint plus four upgrade lines with ten levels each, saved locally), Settings (graphics quality, FPS, controls), pause menu,
touch controls, a 10,000-coin welcome balance for new players (also for an old wallet of 0 where no upgrade was ever bought), and a test arena for driving.

Phase 1 is **not complete as a game**. Explicitly not done:

- Real car model integration (the car is a temporary placeholder; the GT-R model is planned for Phase 2)
- Real 3D city environments (all nine cities currently share one placeholder map)
- Coin earning (the wallet only holds the welcome coins and what is spent in the Garage)
- Upgrades affecting driving (Garage upgrades are saved but not connected to vehicle physics)
- Time Trial gameplay and Racing Challenges gameplay (screens exist with locked slots)
- No audio, no multiplayer, no online accounts

## Known limitations

- Real-device testing on a Galaxy A06 has not been done; automated checks run in headless desktop Chromium with software WebGL.
- The remote branch `drift-x` (old name) still exists and must be deleted manually in GitHub.

## Planned for Phase 2

Real car model and physics tuning, real city maps, coin earning, upgrades that change driving, Time Trial and Challenges gameplay, audio.
