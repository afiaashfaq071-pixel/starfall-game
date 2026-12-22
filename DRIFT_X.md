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

## GRIPLINE P1.0 and P1.1 (the game is now named GRIPLINE; DRIFT X was the prototype name)

P1.0 Brand and asset foundation
- Approved emblem and splash are stored unchanged in `public/assets/branding/` (`gripline-logo.jpg`, `gripline-splash.jpg`). `tests/save-brand.test.ts` checks their SHA-256 so they cannot be altered by accident. Neither is displayed in the game yet.
- `docs/asset-licences.md` is the asset licence register. Both branding images are "awaiting-approval": ownership and licence evidence has not been provided. Do not add an asset without a row there.
- User-facing text now says GRIPLINE (page title, overlay, banner, log headers). The npm package name `drift-x` and `DRIFT_X.md` keep their names for now so `package-lock.json` stays unchanged.
- Best score migration (`src/save/best-score.ts`): the best score is now stored under `gripline.best`. On start, if `gripline.best` has no value and `driftx.best` has one, the value is copied, read back to verify, and the old key is LEFT IN PLACE as a backup (never deleted in P1.0). If the copy fails, the old value is still used. Safe to run on every start.

P1.1 Nine-map architecture (foundation only; no real map content exists)
- `src/maps/types.ts` MapDefinition; `definitions/` one data file per map; `registry.ts` validates and enforces the approved assignment (Explore: Karachi, Lahore, Murree, Kashmir. Driving: Texas, Mumbai, Islamabad. Drifting: New York, Melbourne) and fails fast at start-up if it is broken.
- Weather, time of day and lighting for Texas, Mumbai, Islamabad, New York and Melbourne are `awaiting-approval` with neutral stand-ins. All lighting numbers are marked provisional. Whether drifting is allowed on Driving maps is `undecided`.
- `runtime.ts` MapRuntime: one map in memory at a time; loading unloads the previous map first; duplicate and concurrent loads build once; a newer request cancels one in flight; a failed build is rolled back. `resources.ts` tracks everything a map owns and disposes it once. `loader.ts` imports content modules on demand.
- Today all nine city maps use `content/unbuilt.ts`, a bare placeholder ground that shows each map's own sky, fog and lighting. It is NOT a map. The original 200 m arena is the internal development map `test-arena` and is the default.
- `world.ts` defines GroundQuery, SurfaceInfo, CollisionWorld, MapBounds and MapWorld. The vehicle is still planar and does not read ground height: slopes, ramps and jumps do not work yet.
- Debug: `?map=<id>` loads any map (unknown ids fall back to the test arena); `window.gripline` exposes `loadMap`, `unloadMap`, `mapInfo`, `loseContext`, `restoreContext`. The overlay shows the current map and GPU geometry/texture counts.
- Quality: only LOW exists. The tier now carries a budget (draw distance is used; shadow, particle, texture and effects fields are reserved and read by nothing yet). Medium and High are names only.

## GRIPLINE P1.2 Environment, weather and graphics quality

- Quality tiers (`src/quality.ts`): `?quality=low|medium|high` (default low; anything else gives low). Every field is read by a real system: maxPixelRatio (canvas resolution), drawDistance (camera far plane, near plane grows with it to avoid depth flicker), visibilityScale (fog distance), shadowQuality (off, 1024 px PCF, 2048 px soft PCF, window around the car), particleScale (rain and snow counts), textureMaxSize (sprite texture size, and the limit for any texture file added later), environmentEffects (sky dome detail, mountain layers, cloud count, glossy wet ground). Frame-rate cap is separate (`?fps=`). Low equals the pre-P1.2 baseline. No automatic switching. Smoke and skid effects are not scaled by tier.
- Environment (`src/render/environment-build.ts`): gradient sky dome, optional mountain backdrop, cloud layer and rain or snow, built per map with `addOwned`, so unloading the map disposes them. Maps without these (test arena and the five undecided maps) build nothing and keep the flat neutral look. Rain is one line-segment draw call, snow and clouds one points draw call each, simulated in `src/maps/weather-sim.ts` (pure, preallocated, clamped time step).
- Approved looks: Karachi and Lahore clear and sunny; Murree overcast, rain, green hills, short visibility, wet dark ground; Kashmir snowfall, snow mountains, thin fog, light ground. Weather is visual only: no grip or physics change. Ground is still a bare placeholder plane.
- Debug: `window.gripline.setQuality('low'|'medium'|'high')` rebuilds the current map with the tier; `mapInfo()` reports environment, settings and GPU counts. Overlay shows an Env line.
- Glitch fix: resizing or rotating cleared the canvas until the next frame (up to 33 ms at 30 FPS). RenderView now redraws immediately after a size change and skips no-change resizes.

## GRIPLINE P1.3 UI foundation, splash, loading and main menu
- Flow: Splash (plain HTML in `index.html`, paints before any script; the unmodified `gripline-splash.jpg` with `object-fit: contain`; shown 2 s, skippable by tap or key after 0.6 s; skipped at once if the image is missing) -> Loading (4 real tasks run by `src/app/startup.ts`: start graphics, load logo, prepare showroom, fetch first map code; the bar is tasks done / total, never a made-up percentage; kept at least 0.5 s only to avoid a one-frame flash; slow notice after 15 s; each task times out after 20 s; failure shows an error screen with Try again) -> Main menu.
- `?map=<id>` and `?skipmenu=1` bypass splash and menu and go straight to driving (device test links keep working).
- Pure logic with unit tests: `src/ui/flow.ts` (screen state machine, two-phase moves, duplicate triggers refused), `src/app/startup.ts`, `src/ui/menu-layout.ts` (sizes so the stack always fits, buttons at least 44 px). DOM layer: `src/ui/app-ui.ts`, `components.ts`, `icons.ts` (original inline SVG), `ui.css` (tokens, buttons, panels, progress, reduced motion, safe areas).
- Menu: logo, PLAY (large red), Garage, Modification, Settings (each opens a "Coming soon" panel with Back), coin chip (fixed 0, economy not built), music button (presentation only), fullscreen, and a development "Test drive" button. The 3D showroom (`src/render/menu-stage.ts`, `RenderView.enterMenu/exitMenu/drawMenu`) uses the TEMPORARY placeholder car on a turntable; it is created on entering the menu and disposed on leaving. No loop work happens during splash and loading.
- In game a Menu button returns to the menu (map unloaded, showroom rebuilt).

## P1.3 orientation fix
- Cause: the rotate prompt was a translucent overlay, but the splash and loading timers ran regardless, so on a phone opened in portrait the whole opening finished behind the prompt.
- Fix: `src/app/orientation.ts` (`OrientationGate`, `tryLockLandscape`, `needsLandscape`). Start-up now waits for landscape before the splash clock starts, again before loading, and before opening the menu; it never restarts the splash or loading. The rotate prompt is opaque and reads "Rotate your device to landscape". On touch devices the Screen Orientation lock is attempted at start and again on a tap on the prompt (with fullscreen); refusal is silent and the hold is the fallback. `public/manifest.webmanifest` sets `orientation: landscape` for installed use only. No orientation lock on desktop. Direct `?map=` links are not gated.

## GRIPLINE P1.4 showroom UI, garage foundation, settings, loading percentage
- Loading: percentage from `src/app/loading-meter.ts`. Shown value = min(real finished fraction of weighted start-up tasks, time pace of 100% per 2.5 s). It never exceeds real progress and reaches 100% only when all tasks are done and 2.5 s have passed. No "n/4" counter.
- Showroom (main menu): profile block (structure only), brand, coin chip (temporary 0), graphics status chip, right column Store / Challenges / Progress / Premium (coming soon), bottom Settings / Rewards (rewards coming soon), Garage and a large PLAY (PLAY still opens coming soon; mode and map selection is P1.5). Dev "Test drive" button stays. 3D showroom: backdrop wall, platform, red ring, turntable, placeholder car.
- Garage: real screen. Placeholder car selected; Toyota Supra MK4 and Nissan GT-R R35 listed as "Planned" and cannot be selected (`src/game/cars.ts`). Modification opens coming soon and returns to the garage.
- Settings: real Low / Medium / High control wired to the existing tier system (`app.applyQuality`), saved to localStorage `gripline.quality`, URL `?quality=` still overrides. Sound, music, controls, language are shown as unavailable / coming soon.
- Flow: menu <-> garage, menu <-> settings, coming-soon returns to where it was opened from.
