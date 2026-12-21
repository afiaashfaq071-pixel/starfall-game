import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, SUNNY_LIGHTING, SUNNY_SKY, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const lahore: MapDefinition = {
  id: 'lahore',
  name: 'Lahore',
  mode: 'explore',
  description: 'Sunny urban city with city roads, buildings and the Minar-e-Pakistan landmark.',
  inspiration: 'Lahore, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Sunny urban', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed' },
  lighting: SUNNY_LIGHTING,
  sky: SUNNY_SKY,
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [{ id: 'minar-e-pakistan', name: 'Minar-e-Pakistan', decision: 'confirmed' }],
  scenery: ['city-buildings', 'city-roads'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
