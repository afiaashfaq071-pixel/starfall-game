import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const lahore: MapDefinition = {
  id: 'lahore',
  name: 'Lahore',
  mode: 'explore',
  description: 'Sunny urban city with city roads, buildings and the Minar-e-Pakistan landmark.',
  inspiration: 'Lahore, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Sunny urban', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed', intensity: 0, cloudCover: 0.1 },
  // Bright natural blue sky, warm sun, a little urban haze. Values are tuned for look, not final art.
  lighting: {
    ambient: { color: 0xeaf0f6, intensity: 0.95 },
    sun: { color: 0xffe6bd, intensity: 1.2, position: [5, 9, 3] },
    provisional: false,
  },
  sky: { skyColor: 0xc4d6e4, zenithColor: 0x3f7fc0, fogColor: 0xc4d6e4, fogNear: 90, fogFar: 340, cloudColor: 0xffffff },
  ground: { color: 0x91918e, wetness: 0 },
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [{ id: 'minar-e-pakistan', name: 'Minar-e-Pakistan', decision: 'confirmed' }],
  scenery: ['city-buildings', 'city-roads'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
