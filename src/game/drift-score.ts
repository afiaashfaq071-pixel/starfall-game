import { clamp, smoothstep } from './mathx';

export type ScoreState = 'idle' | 'qualifying' | 'active' | 'grace' | 'banked' | 'failed';

export interface ScoreParams {
  minSpeed: number; // m/s
  minAngle: number; // rad
  maxAngle: number; // rad, beyond this the car has spun out
  maxYawRate: number; // rad/s, faster than this is a spin, not a drift
  qualifyTime: number; // s a drift must hold before scoring starts
  graceTime: number; // s allowed between drifts to keep the chain
  multiplierStep: number; // s of active drifting per extra multiplier level
  multiplierMax: number;
  basePoints: number; // points per second at multiplier 1
  resultTime: number; // s the banked or failed result is shown
}

export const DEFAULT_SCORE: ScoreParams = {
  minSpeed: 8,
  minAngle: (12 * Math.PI) / 180,
  maxAngle: (85 * Math.PI) / 180,
  maxYawRate: 3.5,
  qualifyTime: 0.4,
  graceTime: 1.0,
  multiplierStep: 3,
  multiplierMax: 5,
  basePoints: 100,
  resultTime: 1.2,
};

const D2R = Math.PI / 180;

/**
 * Drift scoring state machine, updated once per fixed physics step.
 * Idle -> Qualifying (0.4 s) -> Active -> Grace (1.0 s) -> Banked, or Failed on a wall hit or spin-out.
 * Points are only added to the total when a chain is banked; a failed chain is lost.
 */
export class DriftScorer {
  state: ScoreState = 'idle';
  total = 0;
  best = 0;
  chain = 0;
  multiplier = 1;
  /** Time spent actively drifting in the current chain, seconds. */
  chainTime = 0;
  /** Points from the last banked or failed chain, for display. */
  lastResult = 0;
  private timer = 0;

  constructor(
    readonly params: ScoreParams = DEFAULT_SCORE,
    best = 0,
  ) {
    this.best = Number.isFinite(best) && best > 0 ? best : 0;
  }

  reset(): void {
    this.state = 'idle';
    this.total = 0;
    this.chain = 0;
    this.chainTime = 0;
    this.multiplier = 1;
    this.lastResult = 0;
    this.timer = 0;
  }

  /** Does the car count as drifting right now? */
  qualifies(u: number, beta: number, r: number): boolean {
    const p = this.params;
    const a = Math.abs(beta);
    return u >= p.minSpeed && a >= p.minAngle && a <= p.maxAngle && Math.abs(r) <= p.maxYawRate;
  }

  update(dt: number, u: number, beta: number, r: number, wallHit: boolean): void {
    const p = this.params;
    const q = this.qualifies(u, beta, r);
    const spun = Math.abs(beta) > p.maxAngle && u > 0;

    switch (this.state) {
      case 'idle':
      case 'banked':
      case 'failed':
        if (this.state !== 'idle') {
          this.timer -= dt;
          if (this.timer <= 0) this.state = 'idle';
        }
        if (q) {
          this.state = 'qualifying';
          this.timer = 0;
        }
        break;
      case 'qualifying':
        if (!q) {
          this.state = 'idle';
        } else {
          this.timer += dt;
          if (this.timer >= p.qualifyTime) {
            this.state = 'active';
            this.chain = 0;
            this.chainTime = 0;
            this.multiplier = 1;
          }
        }
        break;
      case 'active':
      case 'grace':
        if (wallHit || spun) {
          this.fail();
          break;
        }
        if (q) {
          this.state = 'active';
          this.accumulate(dt, u, beta);
        } else if (this.state === 'active') {
          this.state = 'grace';
          this.timer = 0;
        } else {
          this.timer += dt;
          if (this.timer >= p.graceTime) this.bank();
        }
        break;
    }
  }

  private accumulate(dt: number, u: number, beta: number): void {
    const p = this.params;
    const a = Math.abs(beta);
    const fAngle = clamp((a - p.minAngle) / (40 * D2R - p.minAngle), 0, 1) * (1 - smoothstep(70 * D2R, p.maxAngle, a));
    const fSpeed = clamp(u / 20, 0.4, 1.6);
    this.chainTime += dt;
    this.multiplier = Math.min(1 + Math.floor(this.chainTime / p.multiplierStep), p.multiplierMax);
    this.chain += p.basePoints * fAngle * fSpeed * this.multiplier * dt;
  }

  private bank(): void {
    this.total += this.chain;
    this.lastResult = this.chain;
    if (this.total > this.best) this.best = this.total;
    this.chain = 0;
    this.chainTime = 0;
    this.multiplier = 1;
    this.state = 'banked';
    this.timer = this.params.resultTime;
  }

  private fail(): void {
    this.lastResult = this.chain;
    this.chain = 0;
    this.chainTime = 0;
    this.multiplier = 1;
    this.state = 'failed';
    this.timer = this.params.resultTime;
  }
}
