import type { MapDefinition } from '../types';
import { NEUTRAL_GROUND, NEUTRAL_LIGHTING, NEUTRAL_SKY, UNAUTHORED_ROADS } from '../presets';
import { ARENA_HALF } from '../../game/arena';

/** The original 200 m grey-box arena, kept as an internal development map. It is NOT one of the nine city maps. */
export const testArena: MapDefinition = {
  id: 'test-arena',
  name: 'Test Arena (development)',
  mode: 'test',
  description: 'Internal 200 m x 200 m grey-box arena used to verify the map lifecycle and the driving prototype.',
  inspiration: 'None',
  buildStatus: 'test-map',
  content: 'test-arena',
  environment: { label: 'Neutral test', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed', intensity: 0, cloudCover: 0 },
  lighting: NEUTRAL_LIGHTING,
  sky: NEUTRAL_SKY,
  ground: NEUTRAL_GROUND,
  spawn: { x: 0, z: 0, psi: 0 },
  roads: UNAUTHORED_ROADS,
  terrain: { kind: 'flat', extentM: { x: ARENA_HALF * 2, z: ARENA_HALF * 2 }, maxHeightM: 0 },
  collision: { kind: 'arena-walls', halfExtentM: ARENA_HALF },
  landmarks: [],
  scenery: [],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
