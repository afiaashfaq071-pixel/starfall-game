import type { LightingConfig, SkyFogConfig, RoadConfig, TerrainConfig, CollisionConfig, SpawnPoint } from './types';

// Provisional values. None of these is a final look; real per-map lighting comes with each map's visual work.

/** The values the prototype arena has always used. */
export const NEUTRAL_LIGHTING: LightingConfig = {
  ambient: { color: 0xffffff, intensity: 1.05 },
  sun: { color: 0xffffff, intensity: 0.9, position: [4, 8, 5] },
  provisional: true,
};
export const NEUTRAL_SKY: SkyFogConfig = { skyColor: 0x5d6c80, fogColor: 0x5d6c80, fogNear: 70, fogFar: 200 };

export const SUNNY_LIGHTING: LightingConfig = {
  ambient: { color: 0xfff6e6, intensity: 1.0 },
  sun: { color: 0xfff1d0, intensity: 1.1, position: [6, 9, 4] },
  provisional: true,
};
export const SUNNY_SKY: SkyFogConfig = { skyColor: 0x9cc3e0, fogColor: 0xb7d0e2, fogNear: 90, fogFar: 260 };

export const OVERCAST_LIGHTING: LightingConfig = {
  ambient: { color: 0xdfe6ee, intensity: 1.15 },
  sun: { color: 0xc9d3de, intensity: 0.45, position: [2, 9, 3] },
  provisional: true,
};
export const OVERCAST_SKY: SkyFogConfig = { skyColor: 0x7d8793, fogColor: 0x8b95a0, fogNear: 40, fogFar: 160 };

export const SNOW_LIGHTING: LightingConfig = {
  ambient: { color: 0xe6eef8, intensity: 1.2 },
  sun: { color: 0xdfe8f5, intensity: 0.6, position: [3, 8, 4] },
  provisional: true,
};
export const SNOW_SKY: SkyFogConfig = { skyColor: 0xc9d3dc, fogColor: 0xd5dde5, fogNear: 50, fogFar: 180 };

export const UNAUTHORED_ROADS: RoadConfig = { layout: 'unauthored', defaultWidthM: null };
export const UNAUTHORED_TERRAIN: TerrainConfig = { kind: 'unauthored', extentM: null, maxHeightM: null };
export const UNAUTHORED_COLLISION: CollisionConfig = { kind: 'unauthored', halfExtentM: null };
/** Placeholder spawn at the origin, facing +z, until each map has a road layout. */
export const ORIGIN_SPAWN: SpawnPoint = { x: 0, z: 0, psi: 0 };
