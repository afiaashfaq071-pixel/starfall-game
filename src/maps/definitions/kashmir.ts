import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, SNOW_LIGHTING, SNOW_SKY, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const kashmir: MapDefinition = {
  id: 'kashmir',
  name: 'Kashmir',
  mode: 'explore',
  description: 'Snowy mountain landscape with snow-covered trees and a cold winter atmosphere.',
  inspiration: 'Kashmir',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Snowy winter mountains', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'snow', decision: 'confirmed' },
  lighting: SNOW_LIGHTING,
  sky: SNOW_SKY,
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['snow-mountains', 'snow-covered-trees'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
