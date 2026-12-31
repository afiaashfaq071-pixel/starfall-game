import { MURREE_SPAWN, murreeNetwork } from '../../game/murree-map';
import { Traffic } from '../../game/traffic';
import type { VehicleState } from '../../game/vehicle';
import { buildEnvironment } from '../../render/environment-build';
import { buildTraffic } from '../../render/traffic-view';
import { buildMurreeScene } from '../../render/scene-murree';
import type { MapContent } from '../runtime';
import { newGroundSample, type CollisionWorld, type EnvironmentStats, type GroundQuery, type MapEnvironmentRuntime } from '../world';

const NO_ENV: EnvironmentStats = { weather: 'none', particles: 0, clouds: 0, ridgeLayers: 0, skyGradient: false };

/**
 * Murree: a connected mountain road network (approach, town, forest roads, viewpoint) with bridges and tunnels. Geometry is built in
 * 96 m chunks near the camera; the road corridor is the collision, and the ground query returns the road height so the car and camera
 * can follow the climbs.
 */
const content: MapContent = {
  build(ctx) {
    const net = murreeNetwork();
    const scene = buildMurreeScene(ctx);
    const base = buildEnvironment(ctx);
    scene.prime(MURREE_SPAWN.x, MURREE_SPAWN.z);
    const traffic = buildTraffic(ctx, new Traffic(net.roads[0], 5, ctx.quality.textureMaxSize >= 1024 ? 10 : ctx.quality.textureMaxSize >= 512 ? 8 : 6), ctx.quality.textureMaxSize >= 512 ? 300 : 220);
    const environment: MapEnvironmentRuntime = {
      update(dt, cx, cy, cz, car) {
        base?.update(dt, cx, cy, cz);
        scene.update(cx, cz);
        traffic.update(Math.min(dt, 0.1), cx, cz, car);
      },
      describe: () => base?.describe() ?? NO_ENV,
    };
    const ground: GroundQuery = {
      sample(x, z, out = newGroundSample()) {
        net.groundAt(x, z, out);
        return out;
      },
    };
    const collision: CollisionWorld = {
      bounds: { minX: net.minX - 30, maxX: net.maxX + 30, minZ: net.minZ - 30, maxZ: net.maxZ + 30 },
      resolveVehicle: (s: VehicleState) => net.collide(s),
    };
    (globalThis as { __murreeStats?: () => unknown }).__murreeStats = scene.stats;
    (globalThis as { __murreeTraffic?: unknown }).__murreeTraffic = traffic;
    ctx.resources.cleanup(() => {
      delete (globalThis as { __murreeStats?: () => unknown }).__murreeStats;
      delete (globalThis as { __murreeTraffic?: unknown }).__murreeTraffic;
    });
    return { spawn: { ...MURREE_SPAWN }, ground, collision, environment };
  },
};
export default content;
