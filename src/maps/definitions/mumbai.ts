import type { MapDefinition } from '../types';
import { NEUTRAL_GROUND, NEUTRAL_LIGHTING, NEUTRAL_SKY, ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const mumbai: MapDefinition = {
  id: 'mumbai',
  name: 'Mumbai',
  mode: 'driving',
  description: 'Dense Indian metropolis with distinctive buildings, city roads and coastal surroundings where appropriate.',
  inspiration: 'Mumbai, India',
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
  landmarks: [],
  scenery: ['dense-metropolis', 'distinctive-buildings', 'city-roads', 'coast'],
  features: { drifting: 'undecided', stunts: [] },
  qualityOverrides: {},
};
