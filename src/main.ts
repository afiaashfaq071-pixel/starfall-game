import './style.css';
import { GameLoop } from './core/loop';
import { FixedStepper } from './core/stepper';
import { PerfStats } from './core/stats';
import { InputManager } from './input/manager';
import { KeyboardSource } from './input/keyboard';
import { TIERS, isTierName, resolveTier, withTargetFps } from './quality';
import { RenderView } from './render/renderer';
import { PerfOverlay } from './ui/overlay';
import { toggleFullscreen } from './ui/fullscreen';
import { Game } from './game/game';
import { TuningPanel } from './ui/tuning-panel';
import { Hud } from './ui/hud';
import { TouchControls, wantsTouchControls } from './ui/touch-controls';
import { TouchTestPanel } from './ui/touch-test';
import { MapRuntime } from './maps/runtime';
import { loadContent } from './maps/loader';
import { findMap } from './maps/registry';
import { browserStorage, loadBest, saveBest } from './save/best-score';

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

function start(): void {
  let tier = resolveTier(window.location.search);
  let mapReady = false; // the loop must not run before the first map is in place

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
        if (mapReady) loop.start();
      },
    });
  } catch {
    showBanner('This browser could not start WebGL, so GRIPLINE cannot run here. Try Chrome or Edge, and check that hardware acceleration is on.');
    return;
  }

  const runtime = new MapRuntime(view.sceneHost, loadContent, tier, {
    onEnvironment: (def, quality) => view.applyEnvironment(def, quality),
    onUnload: () => view.setMapEnvironment(null),
  });
  const requestedMap = new URLSearchParams(window.location.search).get('map');
  const mapId = requestedMap && findMap(requestedMap) ? requestedMap : 'test-arena';
  const mapNote = requestedMap && !findMap(requestedMap) ? `  (unknown map "${requestedMap}", using test-arena)` : '';
  if (mapNote) console.warn(`GRIPLINE:${mapNote}`);

  const input = new InputManager();
  input.add(new KeyboardSource());
  const touch = wantsTouchControls(window.location.search) ? new TouchControls() : null;
  if (touch) input.add(touch.source);
  if (touch && new URLSearchParams(window.location.search).get('touchtest') === '1') new TouchTestPanel(touch.source);

  const stats = new PerfStats(50, heapMB);

  const storage = browserStorage();
  const game = new Game(loadBest(storage));
  const fxOn = new URLSearchParams(window.location.search).get('fx') !== '0';
  game.effects.enabled = fxOn;
  view.attachEffects(game.effects);
  const hud = new Hud();
  let savedBest = game.score.best;
  let seenResets = game.resetCount;
  if (new URLSearchParams(window.location.search).get('tune') === '1') new TuningPanel(game.params);

  const stepper = new FixedStepper({ fixedDt: 1 / PHYSICS_HZ, maxSteps: 5, maxFrameDt: 0.25 });

  const gl = view.glInfo();
  const loadMs = (() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : performance.now();
  })();

  const overlay = new PerfOverlay(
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
  overlay.setExtra(() => {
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
        const wasPaused = game.paused;
        game.update(dt, input.poll());
        if (game.score.best > savedBest && game.score.state === 'banked') {
          savedBest = game.score.best;
          saveBest(storage, savedBest);
        }
        if (game.paused !== wasPaused) {
          if (game.paused) showBanner('Paused. Press Esc to resume.');
          else hideBanner();
        }
      },
      render(alpha, frameMs, steps, dropped) {
        const t0 = performance.now();
        if (game.resetCount !== seenResets) {
          seenResets = game.resetCount;
          view.snapCamera(game.state);
        }
        view.draw(game.prev, game.state, alpha, frameMs);
        hud.update(t0, game);
        const t1 = performance.now();
        stats.record(t1, frameMs, t1 - t0);
        overlay.update(t1, { steps, dropped });
      },
    },
    stepper,
    tier.targetFps,
  );

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyF') void toggleFullscreen();
    if (e.code === 'KeyH') overlay.toggle();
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

  // The loop starts once the first map is in place. On failure the player gets a clear message instead of a blank screen.
  loadMap(mapId).then(
    () => {
      mapReady = true;
      loop.start();
    },
    (e: unknown) => showBanner(`Could not load the map: ${e instanceof Error ? e.message : String(e)}`),
  );
}

start();
