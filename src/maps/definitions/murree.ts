import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const murree: MapDefinition = {
  id: 'murree',
  name: 'Murree',
  mode: 'explore',
  description: 'Cloudy or rainy hill station with green hills, pine forests and winding mountain roads.',
  inspiration: 'Murree, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Cloudy or rainy hills', timeOfDay: 'day', decision: 'confirmed' },
  // The brief says "cloudy or rainy": rain is the working choice for the preset, the exact mix is open.
  weather: { kind: 'rain', decision: 'confirmed', intensity: 0.85, cloudCover: 0.95 },
  // Overcast grey sky, soft cool light, short visibility, green hills behind, wet dark ground.
  lighting: {
    ambient: { color: 0xdbe3ea, intensity: 1.15 },
    sun: { color: 0xc3cdd8, intensity: 0.4, position: [2, 9, 3] },
    provisional: false,
  },
  sky: {
    skyColor: 0x8d979e,
    zenithColor: 0x4f5963,
    fogColor: 0x8d979e,
    fogNear: 25,
    fogFar: 150,
    cloudColor: 0x9aa3ab,
    ridge: { nearColor: 0x3f5f3d, farColor: 0x7f9684, heightM: 95 },
  },
  ground: { color: 0x2b3530, wetness: 0.85 },
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['green-hills', 'pine-forest', 'mountain-roads'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
