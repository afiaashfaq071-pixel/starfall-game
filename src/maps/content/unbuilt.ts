import { Mesh, MeshLambertMaterial, PlaneGeometry } from 'three';
import { addOwned } from '../../render/map-build';
import type { MapContent } from '../runtime';
import { FlatGround, SquareWallCollision } from '../world';

/** Stand-in size until a map has its own extent. Not a design decision. */
const PLACEHOLDER_HALF_EXTENT = 100;

/**
 * Bare ground so a map that has no real content yet can still run through the full lifecycle and show
 * its own sky, fog and lighting. This is NOT a map: no roads, terrain, buildings or landmarks exist.
 */
const content: MapContent = {
  build(ctx) {
    const half = ctx.def.collision.halfExtentM ?? PLACEHOLDER_HALF_EXTENT;
    const ground = new Mesh(new PlaneGeometry(half * 2, half * 2), new MeshLambertMaterial({ color: 0x3e444d }));
    ground.rotation.x = -Math.PI / 2;
    addOwned(ctx, ground);
    return { spawn: { ...ctx.def.spawn }, ground: new FlatGround(), collision: new SquareWallCollision(half) };
  },
};
export default content;
