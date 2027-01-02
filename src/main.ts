import { getActiveProgress } from './game/murree-checkpoints';
import { CheckpointHud } from './ui/checkpoint-hud';
import './style.css';
import './ui/ui.css';
import { GameLoop } from './core/loop';
import { FixedStepper } from './core/stepper';
import { PerfStats } from './core/stats';
import { InputManager } from './input/manager';
import { KeyboardSource } from './input/keyboard';
import { TIERS, isTierName, resolveTier, withTargetFps, type TierName } from './quality';
import { RenderView } from './render/renderer';
import { PerfOverlay } from './ui/overlay';
import { toggleFullscreen } from './ui/fullscreen';
import { Game } from './game/game';
import { TuningPanel } from './ui/tuning-panel';
import { isCameraKey } from './input/camera-key';
import { CAMERA_LABEL, type CameraMode } from './game/camera-rig';
import { Hud } from './ui/hud';
import { Minimap } from './ui/minimap';
import { formatTimeOfDay, parseTimeOfDay } from './game/time-of-day';
import { TouchControls, wantsTouchControls } from './ui/touch-controls';
import { TouchTestPanel } from './ui/touch-test';
import { MapRuntime } from './maps/runtime';
import { loadContent } from './maps/loader';
import { findMap } from './maps/registry';
import { Garage, PAINTS, coinsFromQuery, findPaint } from './game/garage';
import { browserStorage, loadBest, saveBest } from './save/best-score';
import { loadControls, loadFps, loadQuality, saveControls, saveFps, saveQuality, type ControlLayout, type FpsOption } from './save/settings';
import { LoadingMeter } from './app/loading-meter';
import { AppUI } from './ui/app-ui';
import { getCategory } from './game/modes';
import { ScreenFlow, type FeatureId, type ScreenId } from './ui/flow';
import type { ShowroomLayout } from './ui/menu-layout';
import { button } from './ui/components';
import { installRotateTestButton } from './app/rotate-test-button'; // TEMPORARY test button
import { OrientationGate, needsLandscape, tryLockLandscape } from './app/orientation';
import { StartupError, runStartup, type StartupTask } from './app/startup';

const PHYSICS_HZ = 60;

const stage = document.getElementById('stage') as HTMLElement;
const banner = document.getElementById('banner') as HTMLElement;

function showBanner(message: string): void {
  banner.textContent = message;
  banner.hidden = false;
}
function hideBanner(): void {
  banner.hidden = true;
}

function heapMB(): number | null {
  // Non-standard, Chrome and Edge only. Missing elsewhere, so it is optional.
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? m.usedJSHeapSize / (1024 * 1024) : null;
}

type Mode = 'none' | 'menu' | 'game';

/** What the front end needs from the game engine. */
interface App {
  readonly view: RenderView;
  mode(): Mode;
  /** Current graphics tier. */
  quality(): TierName;
  /** Change tier from Settings. Saves the choice and rebuilds only the showroom; no map reload, no page reload. */
  applyQuality(name: TierName): Promise<TierName>;
  /** Frame cap in force (frames per second). */
  fps(): number;
  /** Change the frame cap at run time and save it. */
  setFps(fps: FpsOption): FpsOption;
  /** Freeze or unfreeze the driving session. Freezing also releases every held input. */
  setPaused(on: boolean): void;
  /** Restart the driving session on the current map. */
  retry(): void;
  /** Mobile control layout in force. */
  controls(): ControlLayout;
  /** Switch layout, save it and apply it to the touch controls at once. Keyboard controls are not affected. */
  setControls(layout: ControlLayout): ControlLayout;
  /** Show the 3D showroom and start drawing it. Unloads any map. */
  enterMenu(): void;
  /** Load a map and switch to driving. Rejects (leaving the menu as it was) if the map fails to load. */
  enterGame(id: string): Promise<void>;
}

/**
 * Builds the engine: renderer, map runtime, input, game, HUD, loop. It does not start drawing. The loop starts
 * from enterMenu() or enterGame(). Throws if WebGL cannot start.
 */
function buildApp(opts: { onPauseRequest?: () => void } = {}): App {
  let tier = resolveTier(window.location.search, loadQuality(browserStorage()), loadFps(browserStorage()));
  let mode: Mode = 'none'; // the loop must not run before the menu or a map is in place

  let view: RenderView;
  let loop: GameLoop;
  try {
    view = new RenderView(stage, tier, {
      onContextLost: () => {
        loop.stop();
        showBanner('Graphics context lost. Waiting for the browser to restore it...');
      },
      onContextRestored: () => {
        hideBanner();
        if (mode !== 'none') loop.start();
      },
    });
  } catch {
    throw new Error('This browser could not start WebGL, so GRIPLINE cannot run here. Try Chrome or Edge, and check that hardware acceleration is on.');
  }

  const runtime = new MapRuntime(view.sceneHost, loadContent, tier, {
    onEnvironment: (def, quality) => view.applyEnvironment(def, quality),
    onUnload: () => view.setMapEnvironment(null),
  });
  const mapNote = unknownMapNote;

  const input = new InputManager();
  input.add(new KeyboardSource());
  let controls: ControlLayout = loadControls(browserStorage());
  const touch = wantsTouchControls(window.location.search) ? new TouchControls(controls) : null;
  if (touch) input.add(touch.source);
  if (touch && new URLSearchParams(window.location.search).get('touchtest') === '1') new TouchTestPanel(touch.source);

  const stats = new PerfStats(50, heapMB);

  const storage = browserStorage();
  const game = new Game(loadBest(storage));
  const fxOn = new URLSearchParams(window.location.search).get('fx') !== '0';
  game.effects.enabled = fxOn;
  view.attachEffects(game.effects);
  const hud = new Hud();
  const cpHud = new CheckpointHud();
  const minimap = new Minimap();
  let pausedByMap = false;
  minimap.onToggle = (open) => {
    if (open && !game.paused) {
      game.paused = true;
      pausedByMap = true;
      input.resetAll();
      touch?.releaseWheel();
    } else if (!open && pausedByMap) {
      game.paused = false;
      pausedByMap = false;
    }
  };
  let savedBest = game.score.best;
  let seenResets = game.resetCount;
  if (new URLSearchParams(window.location.search).get('tune') === '1') new TuningPanel(game.params);

  const stepper = new FixedStepper({ fixedDt: 1 / PHYSICS_HZ, maxSteps: 5, maxFrameDt: 0.25 });

  const gl = view.glInfo();
  const loadMs = (() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : performance.now();
  })();

  // The developer overlay (Stats, Export log, Reset, Fullscreen) is only built with ?debug=1. Normal play shows none of it.
  const debugOverlay = new URLSearchParams(window.location.search).get('debug') === '1';
  const overlay = !debugOverlay ? null : new PerfOverlay(
    stats,
    {
      tier: () => tier.name,
      cap: tier.targetFps,
      physicsHz: PHYSICS_HZ,
      loadMs,
      size: () => view.bufferSize(),
      meta: () => ({
        exported_at: new Date().toISOString(),
        tier: tier.name,
        quality_drawDistance: view.currentSettings()?.cameraFar ?? 'n/a',
        quality_shadows: view.currentSettings()?.shadowsEnabled ? `on ${view.currentSettings()?.shadowMapSize}` : 'off',
        render_cap_fps: tier.targetFps,
        physics_hz: PHYSICS_HZ,
        load_ms: Math.round(loadMs),
        user_agent: navigator.userAgent,
        screen: `${screen.width}x${screen.height}`,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        device_pixel_ratio: window.devicePixelRatio,
        buffer: `${view.bufferSize().w}x${view.bufferSize().h}`,
        webgl2: gl.webgl2 ? 'yes' : 'no',
        gpu_renderer: gl.renderer,
        gpu_vendor: gl.vendor,
        device_memory_gb: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 'n/a',
        cpu_threads: navigator.hardwareConcurrency ?? 'n/a',
        fullscreen: document.fullscreenElement ? 'yes' : 'no',
        effects: fxOn ? 'on' : 'off',
        map: runtime.current?.def.id ?? 'none',
        map_state: runtime.state,
      }),
    },
    input.state,
  );
  overlay?.setExtra(() => {
    const c = game.state;
    const kmh = Math.hypot(c.u, c.w) * 3.6;
    const mem = view.renderer.info.memory;
    const cur = runtime.current;
    return [
      `Env ${cur?.world.environment ? ((d) => `${d.weather} ${d.particles}  clouds ${d.clouds}  ridges ${d.ridgeLayers}`)(cur.world.environment.describe()) : 'none'}  shadows ${view.currentSettings()?.shadowsEnabled ? 'on' : 'off'}`,
      `Map ${cur ? cur.def.id + ' [' + cur.def.buildStatus + ']' : runtime.state}${mapNote}  GPU geo ${mem.geometries} tex ${mem.textures}`,
      `Car ${kmh.toFixed(0)} km/h  slip ${((c.beta * 180) / Math.PI).toFixed(0)} deg  yaw ${c.r.toFixed(2)}`,
      `u ${c.u.toFixed(1)}  w ${c.w.toFixed(1)}  pos ${c.x.toFixed(0)},${c.z.toFixed(0)}${game.paused ? '  PAUSED' : ''}`,
    ];
  });

  loop = new GameLoop(
    {
      update(dt) {
        if (mode !== 'game') return;
        const inp = input.poll();
        // Esc and the pause button ask the screen flow to open or close the pause menu. The game never toggles itself.
        if (inp.pausePressed) {
          inp.pausePressed = false;
          opts.onPauseRequest?.();
        }
        game.update(dt, inp);
        if (game.score.best > savedBest && game.score.state === 'banked') {
          savedBest = game.score.best;
          saveBest(storage, savedBest);
        }
      },
      render(alpha, frameMs, steps, dropped) {
        if (mode === 'menu') {
          minimap.hide();
          view.drawMenu(frameMs);
          return;
        }
        const t0 = performance.now();
        if (game.resetCount !== seenResets) {
          seenResets = game.resetCount;
          view.snapCamera(game.state);
        }
        hud.update(t0, game);
        cpHud.update(t0, getActiveProgress());
        minimap.update(t0, game.state, runtime.current?.def.id ?? null);
        view.ground = game.ground;
        view.draw(game.prev, game.state, alpha, frameMs, (game.brakeLit || hud.shiftFlash(t0)) && !game.paused, !game.paused);
        touch?.tick(t0);
        const t1 = performance.now();
        stats.record(t1, frameMs, t1 - t0);
        overlay?.update(t1, { steps, dropped });
      },
    },
    stepper,
    tier.targetFps,
  );

  // Time of day: ?time=18:30 sets it, ?cycle=N makes the day run at N hours per real minute. N steps through dawn, noon, sunset, dusk and night;
  // B starts and stops a quick day (about 80 s per day). With neither, each map keeps its own look.
  const todQuery = new URLSearchParams(window.location.search);
  const todStart = parseTimeOfDay(todQuery.get('time'));
  const todCycle = Number(todQuery.get('cycle') ?? '0') || 0;
  if (todStart !== null || todCycle > 0) view.setTimeOfDay(todStart ?? 12, todCycle / 60);
  const todLabel = document.createElement('div');
  todLabel.id = 'tod-label';
  todLabel.hidden = true;
  document.body.append(todLabel);
  let todHide = 0;
  const showTod = (text: string): void => {
    todLabel.textContent = text;
    todLabel.hidden = false;
    window.clearTimeout(todHide);
    todHide = window.setTimeout(() => (todLabel.hidden = true), 2200);
  };
  const TOD_PRESETS: Array<[number | null, string]> = [[null, 'Map default'], [6.3, 'Sunrise'], [12, 'Noon'], [17.9, 'Sunset'], [19, 'Dusk'], [23, 'Night']];
  let todPreset = 0;
  window.addEventListener('keydown', (e) => {
    if (e.repeat || document.body.dataset.screen !== 'game') return;
    if (e.code === 'KeyN') {
      todPreset = (todPreset + 1) % TOD_PRESETS.length;
      const [h, label] = TOD_PRESETS[todPreset];
      view.setTimeOfDay(h, 0);
      showTod(h === null ? label : `${label} ${formatTimeOfDay(h)}`);
    } else if (e.code === 'KeyB') {
      const running = view.timeOfDay !== null && view.timeOfDayRate > 0;
      view.setTimeOfDay(view.timeOfDay ?? 12, running ? 0 : 0.3);
      showTod(running ? 'Time stopped' : 'Day running');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyF') void toggleFullscreen();
    if (e.code === 'KeyH') overlay?.toggle();
  });

  // A hidden tab pauses drawing; restart the clock on return so the pause is not logged as one huge frame.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (loop.isRunning) {
      loop.stop();
      loop.start();
    }
  });

  // Debug hooks for the browser console: context loss and map lifecycle checks.
  const loseExt = view.renderer.getContext().getExtension('WEBGL_lose_context');
  const loadMap = async (id: string): Promise<string> => {
    const m = await runtime.load(id);
    view.setMapEnvironment(m.world.environment ?? null);
    game.setWorld(m.world);
    return m.def.id;
  };
  /** Switch quality tier at run time and rebuild the current map with it. The car keeps its position. */
  const setQuality = async (name: string): Promise<string> => {
    if (!isTierName(name)) throw new Error(`Unknown quality "${name}"`);
    tier = withTargetFps(TIERS[name], tier.targetFps);
    view.setTier(tier);
    runtime.setTier(tier);
    const m = await runtime.reload();
    view.setMapEnvironment(m.world.environment ?? null);
    game.setWorld(m.world, false);
    return tier.name;
  };
  (window as unknown as { gripline: unknown }).gripline = {
    loseContext: () => loseExt?.loseContext(),
    restoreContext: () => loseExt?.restoreContext(),
    loadMap,
    setQuality,
    unloadMap: () => runtime.unload(),
    mapInfo: () => {
      const mem = view.renderer.info.memory;
      const rs = view.currentSettings();
      return { tier: tier.name, env: runtime.current?.world.environment?.describe() ?? null, settings: rs, pixelRatio: view.bufferSize().dpr, state: runtime.state, map: runtime.current?.def.id ?? null, loads: runtime.loads, unloads: runtime.unloads, tracked: runtime.current?.resources.count ?? 0, geometries: mem.geometries, textures: mem.textures };
    },
  };

  // Compact pause button, top-right, on every device. The old MENU button is gone: Exit to menu lives in the pause menu.
  const pauseBtn = button({ label: 'Pause', kind: 'secondary', iconOnly: true, icon: 'pause', onClick: () => opts.onPauseRequest?.() });
  pauseBtn.id = 'pause-btn';
  document.body.append(pauseBtn);

  // Camera button, top-right next to Pause: one tap goes Chase -> Official -> Cockpit -> Hood -> Chase. The C key does the same.
  const camBtn = document.createElement('button');
  camBtn.id = 'camera-btn';
  camBtn.type = 'button';
  camBtn.setAttribute('aria-label', 'Change camera');
  camBtn.innerHTML =
    '<svg viewBox="0 0 48 40" aria-hidden="true" focusable="false"><path class="cam__body" d="M5 11h8l3-5h16l3 5h8v24H5z" stroke-linejoin="round"/><circle class="cam__lens" cx="24" cy="22" r="8"/><circle class="cam__dot" cx="24" cy="22" r="3"/><path class="cam__lamp" d="M37 15h3"/></svg>' +
    '<span class="cam__pips" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
    '<span class="cam__label" aria-live="polite"></span>';
  document.body.append(camBtn);
  const camLabel = camBtn.querySelector('.cam__label') as HTMLElement;
  let camFade = 0;
  const showCamera = (m: CameraMode, flash: boolean): void => {
    camBtn.dataset.camera = m;
    camLabel.textContent = CAMERA_LABEL[m].toUpperCase();
    if (flash) {
      camBtn.classList.add('cam--flash');
      clearTimeout(camFade);
      camFade = window.setTimeout(() => camBtn.classList.remove('cam--flash'), 2200);
    }
  };
  const cycleCamera = (): void => {
    if (mode !== 'game' || game.paused) return;
    showCamera(view.cycleCamera(), true);
  };
  camBtn.addEventListener('click', cycleCamera);
  window.addEventListener('keydown', (e) => {
    if (!isCameraKey(e)) return;
    if (mode !== 'game' || game.paused) return;
    e.preventDefault();
    cycleCamera();
  });
  showCamera(view.cameraMode, false);

  return {
    view,
    mode: () => mode,
    quality: () => tier.name,
    controls: () => controls,
    setControls(layout: ControlLayout): ControlLayout {
      controls = layout;
      saveControls(storage, layout);
      touch?.setLayout(layout);
      return controls;
    },
    async applyQuality(name: TierName): Promise<TierName> {
      if (!isTierName(name)) throw new Error(`Unknown quality "${name}"`);
      tier = withTargetFps(TIERS[name], tier.targetFps);
      view.setTier(tier);
      runtime.setTier(tier);
      saveQuality(storage, name);
      if (mode === 'menu') {
        view.exitMenu(); // the showroom's lights and shadows follow the tier
        view.enterMenu();
      } else if (mode === 'game') {
        // In a session: rebuild the current map with the new tier. The car keeps its place and the simulation waits meanwhile.
        mode = 'none';
        try {
          const m = await runtime.reload();
          view.setMapEnvironment(m.world.environment ?? null);
          game.setWorld(m.world, false);
        } finally {
          mode = 'game';
        }
      }
      return tier.name;
    },
    fps: () => tier.targetFps,
    setFps(fps: FpsOption): FpsOption {
      tier = withTargetFps(tier, fps);
      loop.setCap(fps);
      saveFps(storage, fps);
      return fps;
    },
    setPaused(on: boolean): void {
      game.paused = on;
      if (on) {
        input.resetAll(); // held keys and fingers must not carry into the pause menu
        touch?.releaseWheel();
      }
    },
    retry(): void {
      input.resetAll();
      touch?.releaseWheel();
      game.retry();
    },
    enterMenu(): void {
      if (mode === 'menu') return;
      mode = 'none';
      hideBanner();
      game.paused = false;
      runtime.unload();
      view.enterMenu();
      mode = 'menu';
      if (!loop.isRunning) loop.start();
    },
    async enterGame(id: string): Promise<void> {
      // The showroom keeps drawing until the map is ready, so there is no blank frame in between.
      await loadMap(id);
      view.exitMenu();
      game.paused = false;
      view.resetCameraMode(); // every new session starts in Chase
      showCamera(view.cameraMode, false);
      view.snapCamera(game.state);
      mode = 'game';
      if (!loop.isRunning) loop.start();
    },
  };
}

const unknownMap = ((): string | null => {
  const r = new URLSearchParams(window.location.search).get('map');
  return r && !findMap(r) ? r : null;
})();
const unknownMapNote = unknownMap ? `  (unknown map "${unknownMap}", using test-arena)` : '';
if (unknownMapNote) console.warn(`GRIPLINE:${unknownMapNote}`);

/** ?map=<id> or ?skipmenu=1 go straight into driving, as before the menu existed. Used for device test links. */
function directMapId(): string | null {
  const q = new URLSearchParams(window.location.search);
  const r = q.get('map');
  if (r) return findMap(r) ? r : 'test-arena';
  return q.get('skipmenu') === '1' ? 'test-arena' : null;
}

const SPLASH_MS = 2000; // brand display time. The player can skip after SKIP_AFTER_MS.
const SPLASH_SKIP_AFTER_MS = 600;
const BANNER_MS = 2000; // the GRIPLINE banner stage after the splash, skippable like the splash
const LOADING_MIN_MS = 2500; // the loading screen stays at least this long; the percentage is paced by it but never exceeds the real progress
const MENU_FOV = 25; // premium menu: the car is about 1.2 times larger than before (fov 30.5)
const MENU_LOOK_Y = 0.55;
const GARAGE_FOV = 21; // was 27: the car is about 1.3 times larger in the garage (framing only; the car itself is not scaled there)
const GARAGE_LOOK_Y = 0.2;
const SLOW_NOTICE_MS = 15000;

async function boot(root: HTMLElement): Promise<void> {
  const flow = new ScreenFlow((next) => {
    document.body.dataset.screen = next.screen;
  });
  document.body.dataset.screen = 'splash';
  let app: App | null = null;
    let skipSplash: (() => void) | null = null;

  const garage = new Garage(browserStorage());
  const grant = import.meta.env.DEV ? coinsFromQuery(window.location.search, true) : null; // development builds only; production never reads the address
  if (grant !== null) garage.grantCoins(grant);
  const paintOf = (id: string) => findPaint(id) ?? PAINTS[0];
  let lay: ShowroomLayout | null = null;
  let softFrom: ScreenId = 'menu';
  let failNextLoad = false; // test hook: makes the next map load fail once, to exercise recovery
  const savedTier = (): TierName => resolveTier(window.location.search, loadQuality(browserStorage())).name;
  /** Sideways shift of the 3D view: the garage moves the car left to make room for its panel. */
  const shiftFor = (screen: ScreenId): number | null => (screen === 'garage' ? (lay?.garageShift ?? 0) : screen === 'menu' ? (lay?.menuShift ?? 0) : screen === 'coming-soon' ? null : 0);
  /** Screens through which the 3D showroom is visible. Every other screen covers it, so it is not drawn (about 450 wasted draw calls a second before). */
  const showroomShows = (screen: ScreenId): boolean => screen === 'menu' || screen === 'garage';
  const applyShift = (screen: ScreenId): void => {
    const v = shiftFor(screen);
    if (v !== null) app?.view.setMenuShift(v);
    // The car is shown a little larger in the showroom, and larger still in the garage (bottom bar leaves room under it).
    if (screen === 'garage') app?.view.setMenuView(GARAGE_FOV, GARAGE_LOOK_Y);
    else if (screen === 'menu') app?.view.setMenuView(MENU_FOV, MENU_LOOK_Y);
  };

  const ui = new AppUI(root, {
    onSplashSkip: () => skipSplash?.(),
    onPlay: () => void go('modes'),
    onFeature: (f) => {
      softFrom = flow.screen;
      void go('coming-soon', f);
    },
    onNavigate: (to) => void go(to),
    onOpenMode: (id) => {
      const kind = getCategory(id)?.kind;
      void go(kind === 'levels' ? 'levels' : kind === 'challenges' ? 'challenges' : 'maps');
    },
    onContinueMap: () => void go('confirm').then((ok) => (ok ? ui.launchSelectedMap() : undefined)),
    onStartMap: async (mapId) => {
      // Throws when loading fails, so the confirmation screen can offer a retry. go() refuses while another move runs.
      await go('game', null, () => {
        if (failNextLoad) {
          failNextLoad = false;
          throw new Error('Simulated load failure (test hook)');
        }
        return app?.enterGame(mapId);
      });
    },
    onBack: () => {
      const s = flow.screen;
      if (s === 'confirm') return void go('maps');
      if (s === 'maps' || s === 'levels' || s === 'challenges') return void go('modes');
      if (s === 'modes') return void go('menu');
      const target: ScreenId = s === 'coming-soon' && softFrom === 'garage' ? 'garage' : 'menu';
      void go(target, null, () => app?.enterMenu());
    },
    onTestDrive: () => void startDrive(),
    onRetry: () => void loadAndEnter(),
    onFullscreen: () => void toggleFullscreen(),
    onQuality: (name) => (app ? app.applyQuality(name) : Promise.reject(new Error('Graphics are not ready'))),
    getQuality: () => app?.quality() ?? savedTier(),
    onResume: () => void resumeGame(),
    onRetryRun: () => void go('game', null, () => app?.retry()),
    onExitToMenu: () => void go('menu', null, () => app?.enterMenu()),
    onFps: (n) => (app ? app.setFps(n) : (saveFps(browserStorage(), n), n)),
    getFps: () => ((app?.fps() ?? loadFps(browserStorage()) ?? 30) === 60 ? 60 : 30),
    onControls: (layout) => (app ? app.setControls(layout) : (saveControls(browserStorage(), layout), layout)),
    getControls: () => app?.controls() ?? loadControls(browserStorage()),
    garage,
    onPaint: (hex, finish) => app?.view.setCarPaint(hex, finish),
    onMenuDrag: (phase, dx, dy) => {
      if (!app) return;
      if (phase === 'start') app.view.menuDragStart();
      else if (phase === 'move') app.view.menuDrag(dx, dy);
      else app.view.menuDragEnd();
    },
    onLayout: (l) => {
      lay = l;
      applyShift(flow.screen);
    },
  });

  /** One screen change. Refused (returns false) while another is in progress or when the move is not allowed. */
  async function go(to: ScreenId, feature: FeatureId | null = null, before?: () => void | Promise<void>): Promise<boolean> {
    const t = flow.begin(to, feature);
    if (!t) return false;
    try {
      await before?.();
      applyShift(to);
      if (showroomShows(to)) app?.view.setMenuVisible(true); // draws one frame at once, with the new view
      await ui.show(to, feature);
      if (!showroomShows(to)) app?.view.setMenuVisible(false); // fully covered now: stop drawing it
    } catch (e) {
      flow.cancel(t);
      throw e;
    }
    return flow.complete(t);
  }

  async function startDrive(): Promise<void> {
    try {
      await go('game', null, () => app?.enterGame('test-road'));
    } catch (e) {
      ui.showToast(`Could not start: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Esc and the pause button: open the pause menu from the game, close it from the pause menu. */
  async function requestPause(): Promise<void> {
    if (flow.screen === 'game') await go('pause', null, () => app?.setPaused(true));
    else if (flow.screen === 'pause') await resumeGame();
  }
  const resumeGame = (): Promise<boolean> => go('game', null, () => app?.setPaused(false));

  const goMenu = (): Promise<boolean> => go('menu', null, () => app?.enterMenu());

  const tasks: StartupTask[] = [
    {
      label: 'Starting graphics',
      weight: 3,
      run: async () => {
        app ??= buildApp({ onPauseRequest: () => void requestPause() });
        { const pc = paintOf(garage.paint); app.view.setCarPaint(pc.hex, pc.finish); } // the saved paint is on the car in the showroom and in driving
        ui.refreshQuality();
      },
    },
    { label: 'Loading artwork', optional: true, weight: 1, run: () => ui.loadBanner() },
    {
      // The GT-R variant for the saved graphics tier. If it cannot load, the placeholder car stays and the game starts anyway.
      label: 'Loading vehicle',
      optional: true,
      weight: 4,
      timeoutMs: 45000,
      run: async () => {
        if (!(await app?.view.loadCarModel())) throw new Error('GT-R model not available');
      },
    },
    {
      label: 'Preparing showroom',
      weight: 3,
      run: async () => {
        // Draw the showroom once so shaders are compiled before the player sees it, then remove it again.
        app?.view.enterMenu();
        app?.view.exitMenu();
      },
    },
    { label: 'Loading game content', weight: 2, run: async () => void (await loadContent('test-arena')) },
  ];

  async function loadAndEnter(): Promise<void> {
    if (!(await go('loading'))) return;
    const slow = setTimeout(() => ui.setSlowNotice(true), SLOW_NOTICE_MS);
    const meter = new LoadingMeter(LOADING_MIN_MS);
    meter.start(performance.now());
    const meterDone = ui.runMeter(meter);
    try {
      await runStartup(tasks, (p) => {
        ui.setProgress(p);
        meter.setReal(p.fraction);
      });
      await meterDone; // 100% is shown only when the real work is done AND the minimum display time has passed
      clearTimeout(slow);
      ui.setSlowNotice(false);
      await gate.landscape(); // never open the menu in portrait
      await ui.awaitEnter(); // the player decides when to enter: nothing opens by itself
      await gate.landscape(); // the device may have been turned while waiting
      await goMenu();
    } catch (e) {
      clearTimeout(slow);
      ui.cancelMeter();
      ui.setSlowNotice(false);
      const msg = e instanceof StartupError ? (e.timedOut ? `${e.message}. Check your connection and try again.` : e.message) : e instanceof Error ? e.message : String(e);
      console.error('GRIPLINE start-up failed:', e);
      ui.setError(msg);
      await go('error');
    }
  }

  (window as unknown as { griplineUi: unknown }).griplineUi = {
    menuState: () => app?.view.menuState() ?? null,
    garage: () => ({ coins: garage.coins, pendingCost: garage.pendingCost(), hasPending: garage.hasPending(), paint: garage.paint, pendingPaint: garage.pendingPaint }),
    screen: () => flow.screen,
    busy: () => flow.busy,
    refused: () => flow.refused,
    activeScreens: () => ui.activeCount(),
    mode: () => app?.mode() ?? 'none',
    go: (to: ScreenId, f: FeatureId | null = null) => go(to, f),
    /** Test hook: change the touch control layout while playing (the pause menu no longer has a Controls option). */
    setControls: (layout: 'steering' | 'buttons') => (app ? app.setControls(layout) : layout),
    startDrive,
    failNextLoad: () => {
      failNextLoad = true;
    },
  };

  // Orientation: on a phone held in portrait, nothing of the start-up may run its clock until the device is landscape,
  // otherwise the splash and loading would finish behind the rotate prompt. Try the lock where a browser may allow it.
  const gate = new OrientationGate(() => needsLandscape(window.innerWidth, window.innerHeight));
  const recheck = (): void => gate.check();
  window.addEventListener('resize', recheck);
  window.addEventListener('orientationchange', recheck);
  if (matchMedia('(pointer: coarse)').matches) {
    void tryLockLandscape(screen.orientation); // usually refused outside fullscreen or an installed app; that is fine
    // A tap on the rotate prompt is a user gesture, so try fullscreen (which is what lets Chrome on Android lock) once.
    document.getElementById('rotate')?.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('#rotate-test-btn')) return; // TEMPORARY: the test button runs its own attempt
      if (gate.isPortrait) void toggleFullscreen();
    });
    const rotatePrompt = document.getElementById('rotate');
    if (rotatePrompt) installRotateTestButton(rotatePrompt); // TEMPORARY test button, remove before release
  }
  (window as unknown as { griplineGate: OrientationGate }).griplineGate = gate;
  if (gate.isPortrait) {
    await gate.landscape();
    // Replay the fade-in so the player sees the splash from its start, in landscape.
    const img = root.querySelector<HTMLElement>('.splash__img');
    if (img) {
      img.style.animation = 'none';
      void img.offsetWidth;
      img.style.animation = '';
    }
  }

  // Splash: the picture is shown for SPLASH_MS (skippable after SKIP_AFTER_MS). If the image is missing, skip it at once.
  const splash = await ui.splashReady();
  if (splash === 'loaded') {
    await new Promise<void>((resolve) => {
      const t0 = performance.now();
      const finish = (): void => {
        clearTimeout(timer);
        skipSplash = null;
        resolve();
      };
      const timer = setTimeout(finish, SPLASH_MS);
      skipSplash = () => {
        if (performance.now() - t0 >= SPLASH_SKIP_AFTER_MS) finish();
      };
    });
  }
  await gate.landscape(); // rotated back to portrait during the splash: hold here, do not restart it
  // Banner stage: only when the artwork is really there. A missing file skips the stage; nothing is substituted.
  if ((await ui.bannerReady()) === 'loaded' && (await go('banner'))) {
    await new Promise<void>((resolve) => {
      const t0 = performance.now();
      const finish = (): void => {
        clearTimeout(timer);
        skipSplash = null;
        resolve();
      };
      const timer = setTimeout(finish, BANNER_MS);
      skipSplash = () => {
        if (performance.now() - t0 >= SPLASH_SKIP_AFTER_MS) finish();
      };
    });
    await gate.landscape();
  }
  await loadAndEnter();
}

function start(): void {
  (window as unknown as { __griplineBooted: boolean }).__griplineBooted = true; // lets the watchdog in index.html stand down
  const root = document.getElementById('ui') as HTMLElement;
  const direct = directMapId();
  if (direct) {
    root.remove();
    document.body.dataset.screen = 'game';
    let app: App;
    try {
      app = buildApp();
    } catch (e) {
      showBanner(e instanceof Error ? e.message : String(e));
      return;
    }
    app.enterGame(direct).catch((e: unknown) => showBanner(`Could not load the map: ${e instanceof Error ? e.message : String(e)}`));
    return;
  }
  void boot(root);
}

start();
