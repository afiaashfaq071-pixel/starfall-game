/**
 * Fixed-timestep accumulator. Physics runs at a constant rate no matter how
 * fast or slow the display is, so handling feels the same at any frame rate.
 */
export interface StepperOptions {
  /** Seconds per physics step, for example 1/60. */
  readonly fixedDt: number;
  /** Most steps allowed in one call, so a slow frame cannot spiral. */
  readonly maxSteps: number;
  /** Longest frame time counted, in seconds. */
  readonly maxFrameDt: number;
}

export interface StepResult {
  steps: number;
  /** 0..1 position between the last two physics states, for rendering. */
  alpha: number;
  /** Whole steps discarded because the frame was too long. */
  dropped: number;
}

export class FixedStepper {
  private acc = 0;
  private readonly result: StepResult = { steps: 0, alpha: 0, dropped: 0 };

  constructor(private readonly opts: StepperOptions) {}

  get fixedDt(): number {
    return this.opts.fixedDt;
  }

  /** The returned object is reused; read it before the next call. */
  advance(frameDtSeconds: number): StepResult {
    const { fixedDt, maxSteps, maxFrameDt } = this.opts;
    this.acc += Math.min(Math.max(frameDtSeconds, 0), maxFrameDt);
    let steps = 0;
    while (this.acc >= fixedDt && steps < maxSteps) {
      this.acc -= fixedDt;
      steps++;
    }
    let dropped = 0;
    if (this.acc >= fixedDt) {
      dropped = Math.floor(this.acc / fixedDt);
      this.acc -= dropped * fixedDt;
    }
    this.result.steps = steps;
    this.result.alpha = this.acc / fixedDt;
    this.result.dropped = dropped;
    return this.result;
  }

  reset(): void {
    this.acc = 0;
  }
}
