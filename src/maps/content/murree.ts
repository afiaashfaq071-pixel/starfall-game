import { buildCheckpoints, MurreeProgress, setActiveProgress } from '../../game/murree-checkpoints';
import { MURREE_SPAWN, murreeNetwork } from '../../game/murree-map';
import { browserStorage } from '../../save/best-score';
import { buildCheckpointArches } from '../../render/checkpoints-view';
import { Traffic } from '../../game/traffic';
import { collideWithTraffic } from '../../game/traffic-collision';
import type { VehicleState } from '../../game/vehicle';
import { buildEnvironment } from '../../render/environment-build';
import { buildTraffic } from '../../render/traffic-view';
import { buildWaterAndLift } from '../../render/murree-water-lift';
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
    net.hintY = NaN; // a new drive starts on whatever road is under the spawn
    const scene = buildMurreeScene(ctx);
    const base = buildEnvironment(ctx);
    scene.prime(MURREE_SPAWN.x, MURREE_SPAWN.z);
    const waterLift = buildWaterAndLift(ctx, net);
    // ambient traffic on the three drivable roads (the two routes and the lead-in); counts scale with road length
    const tier = ctx.quality.textureMaxSize >= 1024 ? 2 : ctx.quality.textureMaxSize >= 512 ? 1 : 0;
    const perLane: Record<string, number[]> = { start: [2, 3, 3], 'route-a': [8, 11, 14], 'route-b': [6, 8, 10], 'finish-road': [1, 2, 2], 'route-c': [6, 8, 10] };
    const draw = ctx.quality.textureMaxSize >= 512 ? 300 : 220;
    const traffics = ['start', 'route-a', 'route-b', 'route-c', 'finish-road'].map((id, k) => buildTraffic(ctx, new Traffic(net.roadById(id), 5 + k, perLane[id][tier]), draw));
    const progress = new MurreeProgress(net, buildCheckpoints(net), browserStorage());
    setActiveProgress(progress);
    (globalThis as { __murreeProgress?: unknown }).__murreeProgress = progress;
    const arches = buildCheckpointArches(ctx, progress);
    const environment: MapEnvironmentRuntime = {
      update(dt, cx, cy, cz, car) {
        base?.update(dt, cx, cy, cz);
        scene.update(cx, cz);
        waterLift.update(dt);
        arches.update(dt, cx, cz);
        for (const t of traffics) t.update(Math.min(dt, 0.1), cx, cz, car);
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
      // traffic first, the road corridor (barriers, walls) last, so a shove from a car can never push the player through a barrier
      resolveVehicle: (s: VehicleState) => {
        let hit = false;
        for (const t of traffics) if (collideWithTraffic(s, t.traffic.cars)) hit = true;
        const wall = net.collide(s) || hit;
        progress.step(s);
        return wall;
      },
    };
    (globalThis as { __murreeStats?: () => unknown }).__murreeStats = scene.stats;
    (globalThis as { __murreeTraffic?: unknown }).__murreeTraffic = traffics;
    (globalThis as { __murreeNet?: unknown }).__murreeNet = net;
    ctx.resources.cleanup(() => {
      delete (globalThis as { __murreeStats?: () => unknown }).__murreeStats;
      delete (globalThis as { __murreeTraffic?: unknown }).__murreeTraffic;
      delete (globalThis as { __murreeNet?: unknown }).__murreeNet;
      setActiveProgress(null);
      delete (globalThis as { __murreeProgress?: unknown }).__murreeProgress;
    });
    return { spawn: { ...MURREE_SPAWN }, ground, collision, environment, respawn: () => progress.respawn() };
  },
};
export default content;
