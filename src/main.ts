import './style.css';
import { GameLoop } from './core/loop';
import { FixedStepper } from './core/stepper';
import { PerfStats } from './core/stats';
import { InputManager } from './input/manager';
import { KeyboardSource } from './input/keyboard';
import { resolveTier } from './quality';
import { RenderView } from './render/renderer';
import { PerfOverlay } from './ui/overlay';
import { toggleFullscreen } from './ui/fullscreen';
import { Game } from './game/game';
import { TuningPanel } from './ui/tuning-panel';
import { Hud } from './ui/hud';
import { TouchControls, wantsTouchControls } from './ui/touch-controls';
import { TouchTestPanel } from './ui/touch-test';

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

const BEST_KEY = 'driftx.best';

function loadBest(): number {
  try {
    const v = Number(window.localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0; // storage can be blocked; the game still works without it
  }
}

function saveBest(v: number): void {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.round(v)));
  } catch {
    /* ignore */
  }
}

function heapMB(): number | null {
  // Non-standard, Chrome and Edge only. Missing elsewhere, so it is optional.
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? m.usedJSHeapSize / (1024 * 1024) : null;
}

function start(): void {
  const tier = resolveTier(window.location.search);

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
        loop.start();
      },
    });
  } catch {
    showBanner('This browser could not start WebGL, so DRIFT X cannot run here. Try Chrome or Edge, and check that hardware acceleration is on.');
    return;
  }

  const input = new InputManager();
  input.add(new KeyboardSource());
  const touch = wantsTouchControls(window.location.search) ? new TouchControls() : null;
  if (touch) input.add(touch.source);
  if (touch && new URLSearchParams(window.location.search).get('touchtest') === '1') new TouchTestPanel(touch.source);

  const stats = new PerfStats(50, heapMB);

  const game = new Game(loadBest());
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
      tier: tier.name,
      cap: tier.targetFps,
      physicsHz: PHYSICS_HZ,
      loadMs,
      size: () => view.bufferSize(),
      meta: () => ({
        exported_at: new Date().toISOString(),
        tier: tier.name,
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
      }),
    },
    input.state,
  );
  overlay.setExtra(() => {
    const c = game.state;
    const kmh = Math.hypot(c.u, c.w) * 3.6;
    return [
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
          saveBest(savedBest);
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

  // Hooks for testing context-loss handling from the browser console. The extension object is taken
  // while the context is alive, because getExtension() returns null once it has been lost.
  const loseExt = view.renderer.getContext().getExtension('WEBGL_lose_context');
  (window as unknown as { driftx: unknown }).driftx = {
    loseContext: () => loseExt?.loseContext(),
    restoreContext: () => loseExt?.restoreContext(),
  };

  loop.start();
}

start();
