import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const kashmir: MapDefinition = {
  id: 'kashmir',
  name: 'Kashmir',
  mode: 'explore',
  description: 'Snowy mountain landscape with snow-covered trees and a cold winter atmosphere.',
  inspiration: 'Kashmir',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Snowy winter mountains', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'snow', decision: 'confirmed', intensity: 0.8, cloudCover: 0.7 },
  // Cold blue-grey light, pale sky, snow-capped mountains behind, light snow-covered ground. Fog stays thin so the road is readable.
  lighting: {
    ambient: { color: 0xdde8f5, intensity: 1.05 },
    sun: { color: 0xdfe9f7, intensity: 0.75, position: [3, 8, 4] },
    provisional: false,
  },
  sky: {
    skyColor: 0xc3cfdb,
    zenithColor: 0x8da3bb,
    fogColor: 0xc3cfdb,
    fogNear: 60,
    fogFar: 230,
    cloudColor: 0xdfe5ec,
    ridge: { nearColor: 0xe4ebf2, farColor: 0xb4c3d3, heightM: 120 },
  },
  ground: { color: 0xb9c3cc, wetness: 0.1 },
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['snow-mountains', 'snow-covered-trees'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
