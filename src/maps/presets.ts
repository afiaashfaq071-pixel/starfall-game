import type { GroundLook, LightingConfig, SkyFogConfig, RoadConfig, TerrainConfig, CollisionConfig, SpawnPoint } from './types';

// Provisional values. None of these is a final look; real per-map lighting comes with each map's visual work.

/** The values the prototype arena has always used. */
export const NEUTRAL_LIGHTING: LightingConfig = {
  ambient: { color: 0xffffff, intensity: 1.05 },
  sun: { color: 0xffffff, intensity: 0.9, position: [4, 8, 5] },
  provisional: true,
};
export const NEUTRAL_SKY: SkyFogConfig = { skyColor: 0x5d6c80, fogColor: 0x5d6c80, fogNear: 70, fogFar: 200 };

export const NEUTRAL_GROUND: GroundLook = { color: 0x3e444d, wetness: 0 };

export const UNAUTHORED_ROADS: RoadConfig = { layout: 'unauthored', defaultWidthM: null };
export const UNAUTHORED_TERRAIN: TerrainConfig = { kind: 'unauthored', extentM: null, maxHeightM: null };
export const UNAUTHORED_COLLISION: CollisionConfig = { kind: 'unauthored', halfExtentM: null };
/** Placeholder spawn at the origin, facing +z, until each map has a road layout. */
export const ORIGIN_SPAWN: SpawnPoint = { x: 0, z: 0, psi: 0 };
