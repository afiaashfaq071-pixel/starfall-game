import type { MapDefinition } from '../types';
import { ORIGIN_SPAWN, SUNNY_LIGHTING, SUNNY_SKY, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const karachi: MapDefinition = {
  id: 'karachi',
  name: 'Karachi',
  mode: 'explore',
  description: 'Sunny coastal city with sea views, surrounding hills and Karachi-inspired landmarks.',
  inspiration: 'Karachi, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  environment: { label: 'Sunny coastal', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed' },
  lighting: SUNNY_LIGHTING,
  sky: SUNNY_SKY,
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [],
  scenery: ['sea', 'coastal-hills', 'city-buildings'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
