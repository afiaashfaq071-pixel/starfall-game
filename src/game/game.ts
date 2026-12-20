import { collideWalls } from './arena';
import { DriftScorer } from './drift-score';
import { Effects } from './effects';
import { DEFAULT_PARAMS, type VehicleParams } from './params';
import { copyState, createState, resetState, stepVehicle, type VehicleInput, type VehicleState } from './vehicle';

export interface GameInput extends VehicleInput {
  resetPressed: boolean;
  pausePressed: boolean;
}

/** Game logic at the fixed physics rate. It never touches Three.js or the DOM. */
export class Game {
  readonly params: VehicleParams = { ...DEFAULT_PARAMS };
  readonly state: VehicleState = createState();
  /** State one step ago, for interpolating drawing between physics steps. */
  readonly prev: VehicleState = createState();
  readonly score: DriftScorer;
  readonly effects = new Effects();
  paused = false;
  wallHits = 0;
  /** Increments on every reset so views can snap their camera. */
  resetCount = 0;

  constructor(best = 0) {
    this.score = new DriftScorer(undefined, best);
  }

  update(dt: number, input: GameInput): void {
    if (input.pausePressed) this.paused = !this.paused;
    if (input.resetPressed) {
      resetState(this.state);
      copyState(this.state, this.prev);
      this.score.reset();
      this.effects.clear();
      this.resetCount++;
      return;
    }
    copyState(this.state, this.prev);
    if (this.paused) return;
    stepVehicle(this.state, input, this.params, dt);
    const hit = collideWalls(this.state);
    if (hit) this.wallHits++;
    const c = this.state;
    this.score.update(dt, c.u, c.beta, c.r, hit);
    this.effects.update(dt, c, this.params, input.handbrake);
  }

  resetParams(): void {
    Object.assign(this.params, DEFAULT_PARAMS);
  }
}
