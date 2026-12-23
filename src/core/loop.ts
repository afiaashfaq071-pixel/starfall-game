import type { FixedStepper } from './stepper';

export interface LoopHooks {
  /** One fixed physics step. dt is constant. */
  update(dt: number): void;
  /** Called only when a frame is drawn. frameMs is the time since the previous drawn frame (0 for the first). */
  render(alpha: number, frameMs: number, steps: number, dropped: number): void;
}

/**
 * requestAnimationFrame loop. Physics advances on every display tick; drawing
 * is capped to targetFps so a 30 FPS target holds on 60 or 90 Hz screens.
 */
export class GameLoop {
  private rafId = 0;
  private running = false;
  private last = 0;
  private lastRender = 0;
  private lastDrawn = 0;
  private drawnOnce = false;
  private targetFps: number;

  constructor(
    private readonly hooks: LoopHooks,
    private readonly stepper: FixedStepper,
    targetFps: number,
  ) {
    this.targetFps = targetFps;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get cap(): number {
    return this.targetFps;
  }

  /** Change the render cap while running (frames per second, 0 = uncapped). Takes effect on the next frame. */
  setCap(fps: number): void {
    if (!Number.isFinite(fps) || fps < 0) return;
    this.targetFps = fps;
    this.lastRender = performance.now(); // start the new schedule from now, so the first frame after a change is not early or late
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.stepper.reset();
    this.last = performance.now();
    this.lastRender = this.last;
    this.lastDrawn = this.last;
    this.drawnOnce = false;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    const res = this.stepper.advance((now - this.last) / 1000);
    this.last = now;
    for (let i = 0; i < res.steps; i++) this.hooks.update(this.stepper.fixedDt);

    // Hold the render cap. The 2 ms tolerance stops display jitter from
    // skipping a frame that was nearly due.
    const interval = this.targetFps > 0 ? 1000 / this.targetFps : 0;
    const since = now - this.lastRender;
    if (interval > 0 && since < interval - 2) return;

    // frameMs is the real time between drawn frames, separate from the cap schedule above.
    const frameMs = this.drawnOnce ? now - this.lastDrawn : 0;
    this.drawnOnce = true;
    this.lastDrawn = now;
    // Advance by exactly one interval so the average holds the target on
    // displays whose refresh does not divide it evenly (for example 144 Hz).
    // After a long stall, resync to now instead of catching up.
    this.lastRender = interval > 0 && since < interval * 1.5 ? this.lastRender + interval : now;
    this.hooks.render(res.alpha, frameMs, res.steps, res.dropped);
  };
}
