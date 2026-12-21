import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, OVERCAST_LIGHTING, OVERCAST_SKY, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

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
  weather: { kind: 'rain', decision: 'confirmed' },
  lighting: OVERCAST_LIGHTING,
  sky: OVERCAST_SKY,
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['green-hills', 'pine-forest', 'mountain-roads'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
