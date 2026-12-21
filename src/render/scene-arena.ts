import {
  BoxGeometry,
  ConeGeometry,
  DoubleSide,
  GridHelper,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  RingGeometry,
} from 'three';
import { ARENA_HALF, RINGS, coneLayout } from '../game/arena';
import type { BuildContext } from '../maps/runtime';
import { addOwned } from './map-build';

/** Grey-box arena: ground, grid, two drift rings, cones and four walls. One draw call per kind. */
export function buildArena(ctx: BuildContext): void {
  const size = ARENA_HALF * 2;

  const ground = new Mesh(new PlaneGeometry(size, size), new MeshLambertMaterial({ color: 0x3e444d, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  addOwned(ctx, ground);

  const grid = new GridHelper(size, 40, 0x7b8591, 0x59626d);
  grid.position.y = 0.02;
  addOwned(ctx, grid);

  const ringMat = ctx.resources.shared('arena.ring', () => new MeshBasicMaterial({ color: 0xd9d9d9, side: DoubleSide }));
  for (const r of RINGS) {
    const ring = new Mesh(new RingGeometry(r - 0.25, r + 0.25, 128), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    addOwned(ctx, ring);
  }

  const cones = coneLayout();
  const coneMesh = new InstancedMesh(new ConeGeometry(0.5, 1.3, 10), new MeshLambertMaterial({ color: 0xff8a1f }), cones.length);
  const dummy = new Object3D();
  cones.forEach(([x, z], i) => {
    dummy.position.set(x, 0.65, z);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);
  });
  coneMesh.instanceMatrix.needsUpdate = true;
  coneMesh.castShadow = true;
  addOwned(ctx, coneMesh);

  const wallMat = ctx.resources.shared('arena.wall', () => new MeshLambertMaterial({ color: 0x8a94a1 }));
  const t = 1;
  const h = 1.5;
  const walls: Array<[number, number, number, number]> = [
    [0, ARENA_HALF + t / 2, size + 2 * t, t],
    [0, -ARENA_HALF - t / 2, size + 2 * t, t],
    [ARENA_HALF + t / 2, 0, t, size],
    [-ARENA_HALF - t / 2, 0, t, size],
  ];
  for (const [x, z, w, d] of walls) {
    const wall = new Mesh(new BoxGeometry(w, h, d), wallMat);
    wall.position.set(x, h / 2, z);
    addOwned(ctx, wall);
  }
}
