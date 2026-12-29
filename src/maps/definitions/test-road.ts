import type { MapDefinition } from '../types';
import { ROAD_LENGTH, ROAD_WIDTH, SPAWN_Z, TEST_AREA } from '../../game/test-road';

/** Development-only straight road (about 2 km) for measuring speed, acceleration, braking and stability. Not an official map and never listed to players. */
export const testRoad: MapDefinition = {
  id: 'test-road',
  name: 'Test Road (development)',
  mode: 'test',
  description: 'Internal 2 km straight road with trees on both sides, used to test top speed and high-speed behaviour.',
  inspiration: 'None',
  buildStatus: 'test-map',
  content: 'test-road',
  environment: { label: 'Clear day', timeOfDay: 'day', decision: 'confirmed' },
  weather: { kind: 'clear', decision: 'confirmed', intensity: 0, cloudCover: 0 },
  lighting: { ambient: { color: 0xffffff, intensity: 1.0 }, sun: { color: 0xfff1dc, intensity: 1.0, position: [-30, 55, 20] }, provisional: true },
  sky: { skyColor: 0x9dbbd9, fogColor: 0xaec6de, fogNear: 160, fogFar: 430 },
  ground: { color: 0x4a6b3a, wetness: 0 },
  spawn: { x: 0, z: SPAWN_Z, psi: 0 },
  roads: { layout: 'open-flat', defaultWidthM: ROAD_WIDTH },
  terrain: { kind: 'flat', extentM: { x: TEST_AREA.maxX - TEST_AREA.minX, z: ROAD_LENGTH }, maxHeightM: 0 },
  collision: { kind: 'road-box', halfExtentM: null },
  landmarks: [],
  scenery: ['trees'],
  features: { drifting: 'enabled', stunts: [] },
  qualityOverrides: {},
};
