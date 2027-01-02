import { collideWalls } from '../game/arena';
import type { DayLook } from '../game/time-of-day';
import type { VehicleState } from '../game/vehicle';
import type { SpawnPoint } from './types';

// Simulation interfaces. They describe what the driving code will ask of a map. In P1.1 the vehicle is still
// planar: it does NOT read ground height or slope, so ramps, hills and jumps do NOT work yet. Phase 2 extends
// the vehicle to use these.

export type SurfaceKind = 'asphalt' | 'dirt' | 'grass' | 'sand' | 'snow' | 'wet';

export interface SurfaceInfo {
  kind: SurfaceKind;
  /** Multiplier on tyre grip. 1 is the current prototype behaviour. */
  grip: number;
}

export interface GroundSample {
  /** Height in metres. */
  height: number;
  /** Unit surface normal. */
  nx: number;
  ny: number;
  nz: number;
  surface: SurfaceInfo;
}

export interface GroundQuery {
  /** Fill and return `out` if given, so per-step queries need not allocate. */
  sample(x: number, z: number, out?: GroundSample): GroundSample;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CollisionWorld {
  readonly bounds: MapBounds;
  /** Resolve the vehicle against the map. Returns true if it hit something. */
  resolveVehicle(s: VehicleState): boolean;
}

export interface EnvironmentStats {
  weather: 'none' | 'rain' | 'snow';
  particles: number;
  clouds: number;
  ridgeLayers: number;
  skyGradient: boolean;
}

/** Per-frame animation of a map's sky, clouds and weather. Created and owned by the map. */
export interface MapEnvironmentRuntime {
  /** Move the sky with the camera and advance weather. Must not allocate. */
  update(dtSec: number, camX: number, camY: number, camZ: number, car?: { x: number; z: number; psi: number; u: number }): void;
  describe(): EnvironmentStats;
  /** Recolour the sky, ridges and clouds for the time of day (called only when the time changes). */
  setLook?(look: DayLook): void;
}

/** What a loaded map gives the game. */
export interface MapWorld {
  spawn: SpawnPoint;
  ground: GroundQuery;
  collision: CollisionWorld;
  /** Where a restart puts the car, if not at `spawn` (Murree: the last checkpoint taken). */
  respawn?: () => SpawnPoint;
  /** Present only when the map has a gradient sky, ridges, clouds or precipitation. */
  environment?: MapEnvironmentRuntime;
}

export function newGroundSample(): GroundSample {
  return { height: 0, nx: 0, ny: 1, nz: 0, surface: { kind: 'asphalt', grip: 1 } };
}

/** Flat ground at height 0 with the prototype's single surface. */
export class FlatGround implements GroundQuery {
  sample(_x: number, _z: number, out: GroundSample = newGroundSample()): GroundSample {
    out.height = 0;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
    out.surface.kind = 'asphalt';
    out.surface.grip = 1;
    return out;
  }
}

/** Four bouncy walls around a square, the prototype's collision behaviour. */
export class SquareWallCollision implements CollisionWorld {
  readonly bounds: MapBounds;
  constructor(private readonly halfExtent: number) {
    this.bounds = { minX: -halfExtent, maxX: halfExtent, minZ: -halfExtent, maxZ: halfExtent };
  }
  resolveVehicle(s: VehicleState): boolean {
    return collideWalls(s, this.halfExtent);
  }
}
