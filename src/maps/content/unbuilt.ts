import { Mesh, MeshLambertMaterial, MeshPhongMaterial, PlaneGeometry } from 'three';
import { addOwned } from '../../render/map-build';
import { buildEnvironment } from '../../render/environment-build';
import type { MapContent } from '../runtime';
import { FlatGround, SquareWallCollision } from '../world';

/** Stand-in collision size until a map has its own extent. Not a design decision. */
const PLACEHOLDER_HALF_EXTENT = 100;

/**
 * Bare ground plus the map's sky, ridges, clouds and weather, so a map with no real content yet can run the full
 * lifecycle and show its own atmosphere. This is NOT a map: no roads, terrain, buildings or landmarks exist.
 */
const content: MapContent = {
  build(ctx) {
    const half = ctx.def.collision.halfExtentM ?? PLACEHOLDER_HALF_EXTENT;
    // The ground is drawn out to the fog distance so its edge melts into the haze. Collision stays at `half`.
    const visual = Math.max(half, ctx.def.sky.fogFar * ctx.quality.visibilityScale * 1.2);
    const look = ctx.def.ground;
    const glossy = look.wetness > 0.3 && ctx.quality.environmentEffects !== 'minimal';
    const mat = glossy
      ? new MeshPhongMaterial({ color: look.color, specular: 0x8a929a, shininess: 20 + 60 * look.wetness })
      : new MeshLambertMaterial({ color: look.color });
    const ground = new Mesh(new PlaneGeometry(visual * 2, visual * 2), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    addOwned(ctx, ground);
    const environment = buildEnvironment(ctx);
    return { spawn: { ...ctx.def.spawn }, ground: new FlatGround(), collision: new SquareWallCollision(half), environment };
  },
};
export default content;
