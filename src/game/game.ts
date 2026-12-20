import { collideWalls } from './arena';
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
  paused = false;
  wallHits = 0;

  update(dt: number, input: GameInput): void {
    if (input.pausePressed) this.paused = !this.paused;
    if (input.resetPressed) {
      resetState(this.state);
      copyState(this.state, this.prev);
      return;
    }
    copyState(this.state, this.prev);
    if (this.paused) return;
    stepVehicle(this.state, input, this.params, dt);
    if (collideWalls(this.state)) this.wallHits++;
  }

  resetParams(): void {
    Object.assign(this.params, DEFAULT_PARAMS);
  }
}
