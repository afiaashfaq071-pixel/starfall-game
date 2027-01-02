import { ARENA_HALF } from './arena';
import { FlatGround, SquareWallCollision, newGroundSample, type CollisionWorld, type GroundQuery, type MapWorld } from '../maps/world';
import type { SpawnPoint } from '../maps/types';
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
  /** Current map's collision, ground and spawn. Defaults to the prototype arena until a map is loaded. */
  collision: CollisionWorld = new SquareWallCollision(ARENA_HALF);
  ground: GroundQuery = new FlatGround();
  private readonly gs = newGroundSample();
  spawn: SpawnPoint = { x: 0, z: 0, psi: 0 };
  /** Map-specific restart position (e.g. the last checkpoint), or null to restart at `spawn`. */
  respawn: (() => SpawnPoint) | null = null;
  paused = false;
  wallHits = 0;
  /** Increments on every reset so views can snap their camera. */
  resetCount = 0;
  /** Visual signal only: the player is braking (brake pedal or handbrake) in the latest step. Drives the brake lights; nothing in the physics reads it. */
  brakeLit = false;

  constructor(best = 0) {
    this.score = new DriftScorer(undefined, best);
  }

  update(dt: number, input: GameInput): void {
    if (input.pausePressed) this.paused = !this.paused;
    if (input.resetPressed && !this.paused) {
      this.resetToSpawn(true);
      return;
    }
    copyState(this.state, this.prev);
    if (this.paused) return;
    this.brakeLit = (Number.isFinite(input.brake) && input.brake > 0.05) || input.handbrake;
    stepVehicle(this.state, input, this.params, dt);
    const hit = this.collision.resolveVehicle(this.state);
    if (hit) this.wallHits++;
    const c = this.state;
    this.score.update(dt, c.u, c.beta, c.r, hit);
    this.ground.sample(c.x, c.z, this.gs);
    this.effects.baseY = this.gs.height;
    this.effects.update(dt, c, this.params, input.handbrake);
  }

  /** Use a newly loaded map and put the car at its spawn point. */
  setWorld(world: MapWorld, resetCar = true): void {
    this.collision = world.collision;
    this.ground = world.ground;
    this.spawn = world.spawn;
    this.respawn = world.respawn ?? null;
    if (resetCar) this.resetToSpawn();
  }

  /** Restart the driving session on the current map: car at spawn, score and wall hits cleared, effects cleared. Unpauses. */
  retry(): void {
    this.paused = false;
    this.wallHits = 0;
    this.resetToSpawn(true);
  }

  private resetToSpawn(restart = false): void {
    const sp = restart && this.respawn ? this.respawn() : this.spawn;
    resetState(this.state, sp.x, sp.z, sp.psi);
    copyState(this.state, this.prev);
    this.score.reset();
    this.effects.clear();
    this.resetCount++;
  }

  resetParams(): void {
    Object.assign(this.params, DEFAULT_PARAMS);
  }
}
