import type { MapDefinition } from '../types';
import { NEUTRAL_GROUND, NEUTRAL_LIGHTING, NEUTRAL_SKY, ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const islamabad: MapDefinition = {
  id: 'islamabad',
  name: 'Islamabad',
  mode: 'driving',
  description: 'Modern Pakistani capital with wide roads, greenery, the Margalla Hills and Islamabad-inspired landmarks.',
  inspiration: 'Islamabad, Pakistan',
  buildStatus: 'not-built',
  content: 'unbuilt',
  // Weather, time of day and lighting are awaiting owner approval. The values below are neutral stand-ins.
  environment: { label: 'Undecided', timeOfDay: 'undecided', decision: 'awaiting-approval' },
  weather: { kind: 'undecided', decision: 'awaiting-approval', intensity: 0, cloudCover: 0 },
  lighting: NEUTRAL_LIGHTING,
  sky: NEUTRAL_SKY,
  ground: NEUTRAL_GROUND,
  spawn: ORIGIN_SPAWN,
  roads: UNAUTHORED_ROADS,
  terrain: UNAUTHORED_TERRAIN,
  collision: UNAUTHORED_COLLISION,
  landmarks: [{ id: 'margalla-hills', name: 'Margalla Hills', decision: 'confirmed' }],
  scenery: ['wide-roads', 'greenery', 'margalla-hills', 'modern-city'],
  features: { drifting: 'undecided', stunts: [] },
  qualityOverrides: {},
};
