import { buildArena } from '../../render/scene-arena';
import { ARENA_HALF } from '../../game/arena';
import type { MapContent } from '../runtime';
import { FlatGround, SquareWallCollision } from '../world';

const content: MapContent = {
  build(ctx) {
    buildArena(ctx);
    return { spawn: { ...ctx.def.spawn }, ground: new FlatGround(), collision: new SquareWallCollision(ARENA_HALF) };
  },
};
export default content;
