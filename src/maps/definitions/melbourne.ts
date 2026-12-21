import type { MapDefinition } from '../types';
import { NEUTRAL_GROUND, NEUTRAL_LIGHTING, NEUTRAL_SKY, ORIGIN_SPAWN, UNAUTHORED_COLLISION, UNAUTHORED_ROADS, UNAUTHORED_TERRAIN } from '../presets';

export const melbourne: MapDefinition = {
  id: 'melbourne',
  name: 'Melbourne',
  mode: 'drifting',
  description: 'Dedicated drifting and stunt map inspired by Melbourne, with drift areas, ramps, obstacles, stunt structures and challenging routes.',
  inspiration: 'Melbourne, Australia',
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
  scenery: [],
  // Planned content from the brief. None of it exists yet, and the vehicle cannot jump yet.
  features: { drifting: 'enabled', stunts: ['drift-areas', 'ramps', 'obstacles', 'stunt-structures', 'challenging-routes'] },
  qualityOverrides: {},
};
