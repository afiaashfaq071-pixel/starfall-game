import type { MapDefinition } from '../types';
import { MURREE_SPAWN } from '../../game/murree-map';

export const murree: MapDefinition = {
  id: 'murree',
  name: 'Murree',
  mode: 'explore',
  description: 'Cloudy or rainy hill station with green hills, pine forests and winding mountain roads.',
  inspiration: 'Murree, Pakistan',
  buildStatus: 'built',
  content: 'murree',
  environment: { label: 'Cloudy or rainy hills', timeOfDay: 'day', decision: 'confirmed' },
  // The brief says "cloudy or rainy": rain is the working choice for the preset, the exact mix is open.
  // Light, steady rain under a mostly cloudy sky (not a storm).
  weather: { kind: 'rain', decision: 'confirmed', intensity: 0.4, cloudCover: 0.9 },
  // Overcast grey sky, soft cool light, short visibility, green hills behind, wet dark ground.
  lighting: {
    ambient: { color: 0xe4eaf0, intensity: 1.45 },
    sun: { color: 0xe3e8ee, intensity: 1.0, position: [2, 9, 3] },
    provisional: false,
  },
  sky: {
    skyColor: 0x8d979e,
    zenithColor: 0x4f5963,
    fogColor: 0x8d979e,
    fogNear: 85,
    fogFar: 270,
    cloudColor: 0x9aa3ab,
    ridge: { nearColor: 0x3f5f3d, farColor: 0x7f9684, heightM: 95 },
  },
  ground: { color: 0x2b3530, wetness: 0.85 },
  spawn: { ...MURREE_SPAWN },
  roads: { layout: 'mountain-network', defaultWidthM: 10 },
  terrain: { kind: 'heightfield', extentM: { x: 1200, z: 2800 }, maxHeightM: 140 },
  collision: { kind: 'road-corridor', halfExtentM: null },
  landmarks: [],
  scenery: ['green-hills', 'pine-forest', 'mountain-roads'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
