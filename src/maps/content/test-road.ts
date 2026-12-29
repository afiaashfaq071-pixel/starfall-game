import { buildTestRoad } from '../../render/scene-test-road';
import { TEST_AREA, collideRoadBox, SPAWN_Z } from '../../game/test-road';
import type { VehicleState } from '../../game/vehicle';
import type { MapContent } from '../runtime';
import { FlatGround, type CollisionWorld } from '../world';

const collision: CollisionWorld = {
  bounds: { minX: TEST_AREA.minX, maxX: TEST_AREA.maxX, minZ: TEST_AREA.minZ, maxZ: TEST_AREA.maxZ },
  resolveVehicle: (s: VehicleState) => collideRoadBox(s),
};

const content: MapContent = {
  build(ctx) {
    buildTestRoad(ctx);
    return { spawn: { x: 0, z: SPAWN_Z, psi: 0 }, ground: new FlatGround(), collision };
  },
};
export default content;
