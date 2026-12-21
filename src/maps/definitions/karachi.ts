import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const karachi: MapDefinition = {
  id: 'karachi',
  name: 'Karachi',
  mode: 'explore',
  description: 'Sunny coastal city with sea views, surrounding hills and Karachi-inspired landmarks.',
  inspiration: 'Karachi, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Sunny coastal', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed', intensity: 0, cloudCover: 0.15 },
  // Bright blue sky, warm sun, clear coastal air with a slight sea-teal haze. Values are tuned for look, not final art.
  lighting: {
    ambient: { color: 0xe3eef7, intensity: 0.95 },
    sun: { color: 0xffe2b0, intensity: 1.25, position: [6, 9, 4] },
    provisional: false,
  },
  sky: { skyColor: 0xb4d9e0, zenithColor: 0x2f7fc4, fogColor: 0xb4d9e0, fogNear: 110, fogFar: 380, cloudColor: 0xffffff },
  ground: { color: 0x96948c, wetness: 0 },
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['sea', 'coastal-hills', 'city-buildings'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
