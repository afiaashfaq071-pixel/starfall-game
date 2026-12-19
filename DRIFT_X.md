# DRIFT X (branch `drift-x`)

Phase 1 foundation only: Vite + TypeScript + Three.js, a placeholder scene (grey box on a grid), and the tools needed to measure the game on real devices. There is no car, track or drift physics yet.

The Starfall game lives on `main` and is untouched. On this branch the root `index.html` is the DRIFT X page.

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

- `vercel.json` forces the Vite build for this branch. It must not be merged into `main` without approval, because it would change how Starfall deploys.
- Dependency versions are ranges with no lockfile yet (it could not be generated offline). Run `npm install` once and commit `package-lock.json` in the next step.
