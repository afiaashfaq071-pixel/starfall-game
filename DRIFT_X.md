# DRIFT X

Phase 1 foundation only: Vite + TypeScript + Three.js, a placeholder scene (grey box on a grid), and the tools needed to measure the game on real devices. There is no car, track or drift physics yet.

Starfall, the original experimental 2D game, has been retired. This repository now holds only DRIFT X, on the single `main` branch.

## Run

```
npm install
npm run dev        # local dev server
npm run build      # type-check, then production build into dist/
npm run preview    # serve dist/
```

## What Phase 1 contains

- Fixed-timestep physics (60 Hz) separate from drawing, with interpolation (`src/core/stepper.ts`, `src/core/loop.ts`).
- Render cap: 30 FPS by default on the LOW tier. `?fps=60` or `?fps=0` (uncapped) for PC testing (`src/quality.ts`).
- LOW is the only tier. Pixel ratio capped at 1. No dynamic resolution yet; that waits for Phase 3 measurements.
- Stats overlay and log export (`src/core/stats.ts`, `src/ui/overlay.ts`): FPS, frame time, spikes over 50 ms, heap where Chrome reports it, load time. "Export log" downloads a CSV with per-second and per-frame data plus device facts.
- Resize handling, a landscape prompt on phones, fullscreen button (key `F` on PC), WebGL context-loss handling (test with `driftx.loseContext()` and `driftx.restoreContext()` in the console).
- Input architecture (`src/input`): one `InputState`, pluggable sources. Keyboard works (arrows or WASD, Space = handbrake). The touch source is a stub for Phase 2.

Key `H` or the Stats button hides the overlay.

## Notes

- `vercel.json` sets the Vite build (`npm run build`, output `dist`) for the Vercel deployment.
- Dependency versions are ranges with no lockfile yet (it could not be generated offline). Run `npm install` once and commit `package-lock.json` in the next step.

## Phase 2 (in progress, work happens directly on main)

M2.1 Driving core: `src/game/` holds the pure vehicle model (`vehicle.ts`), tuning values (`params.ts`), the 200 m arena rules (`arena.ts`) and the fixed-step game logic (`game.ts`). Keyboard: W/Up, S/Down, A/D or arrows, Space handbrake, R reset, Esc pause. `?tune=1` shows a tuning panel with copyable JSON.

Run the physics tests with `npm test` (no extra dependencies; compiles with tsc, runs with Node).

M2.2 Camera, HUD, drift score: `camera-rig.ts` (chase camera maths), `drift-score.ts` (combo state machine), `ui/hud.ts` (DOM HUD at 10 Hz). The best score is saved in the browser's localStorage under `driftx.best`.

M2.3 Touch controls: `input/touch-tracker.ts` (pure multi-pointer logic), `input/touch.ts` (Pointer Events source), `ui/touch-controls.ts` (landscape buttons, shown on touch devices or with `?touch=1`). `?touchtest=1` runs the four-finger test patterns A to F (20 trials each) and the 5-minute interference session G, and exports a CSV.

M2.4 Smoke and skid marks: `game/effects.ts` (fixed pools: 40 smoke particles, 600 skid quads on Low, nothing allocated after start) and `render/effects-view.ts` (two draw calls). `?fx=0` turns effects off so their cost on a device can be compared on versus off. The skid buffer is re-uploaded whole only when it changed (about 29 KB), not in partial ranges.

M2.4.1 Visual, controls and stability polish (no physics or acceptance-target changes): readable placeholder car (`render/box-mesh.ts`, one merged vertex-colour mesh plus 4 wheels), higher-contrast ground, grid, cones and horizon fog, skid marks fixed (quads were wound facing down and were culled, so none rendered; see `skidIndices` and its regression test), smoke spawn height raised so puffs are not clipped by the ground, touch-layout HUD speed moved to bottom-centre so it no longer overlaps GAS, wider Pause/Reset gap, smaller stats overlay on short screens, overlay title updated, working `driftx.restoreContext()` debug hook. Debug view `?cam=top` shows the arena from above (useful to inspect skid marks). All art is still placeholder pending the reference-game review.
