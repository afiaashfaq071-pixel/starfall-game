/**
 * The percentage shown on the loading screen. Pure logic (time is passed in), unit tested.
 *
 * Two rules keep it honest:
 *  1. The shown value never exceeds the REAL fraction of start-up work that has finished.
 *  2. The shown value also rises no faster than 100% per `minMs`, so the screen is visible for at least `minMs`
 *     and the number moves smoothly instead of jumping.
 * So if the real work is slow, the display follows the real work. If the real work is fast, the display is paced
 * and reaches 100% only after `minMs`. It reaches 100% only when the real work is complete.
 */
export class LoadingMeter {
  private startMs = 0;
  private real = 0;
  private started = false;
  private lastShown = 0;

  constructor(readonly minMs: number) {}

  start(nowMs: number): void {
    this.startMs = nowMs;
    this.real = 0;
    this.lastShown = 0;
    this.started = true;
  }

  /** Real completed fraction 0..1, from the start-up tasks. Never goes backwards. */
  setReal(fraction: number): void {
    const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
    if (f > this.real) this.real = f;
  }

  get realFraction(): number {
    return this.real;
  }

  /** Fraction to show now, 0..1, never decreasing. */
  shown(nowMs: number): number {
    if (!this.started) return 0;
    const paced = Math.min(1, Math.max(0, (nowMs - this.startMs) / this.minMs));
    const v = Math.min(this.real, paced);
    if (v > this.lastShown) this.lastShown = v;
    return this.lastShown;
  }

  /** Whole percent for display. 100 only when the real work is complete and the pacing has finished. */
  percent(nowMs: number): number {
    const v = this.shown(nowMs);
    if (v >= 1) return 100;
    return Math.min(99, Math.floor(v * 100));
  }

  finished(nowMs: number): boolean {
    return this.percent(nowMs) === 100;
  }
}
