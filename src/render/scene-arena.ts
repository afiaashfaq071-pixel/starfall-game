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
  Scene,
} from 'three';
import { ARENA_HALF, RINGS, coneLayout } from '../game/arena';

/** Grey-box arena: ground, grid, two drift rings, cones and four walls. One draw call per kind. */
export function buildArena(scene: Scene): void {
  const size = ARENA_HALF * 2;

  const ground = new Mesh(new PlaneGeometry(size, size), new MeshLambertMaterial({ color: 0x2b2f36 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const grid = new GridHelper(size, 40, 0x4a515b, 0x353a43);
  grid.position.y = 0.01;
  scene.add(grid);

  const ringMat = new MeshBasicMaterial({ color: 0xd9d9d9, side: DoubleSide });
  for (const r of RINGS) {
    const ring = new Mesh(new RingGeometry(r - 0.15, r + 0.15, 96), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    scene.add(ring);
  }

  const cones = coneLayout();
  const coneMesh = new InstancedMesh(new ConeGeometry(0.4, 1, 10), new MeshLambertMaterial({ color: 0xff7a1a }), cones.length);
  const dummy = new Object3D();
  cones.forEach(([x, z], i) => {
    dummy.position.set(x, 0.5, z);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);
  });
  coneMesh.instanceMatrix.needsUpdate = true;
  scene.add(coneMesh);

  const wallMat = new MeshLambertMaterial({ color: 0x5b6470 });
  const t = 1;
  const h = 1.2;
  const walls: Array<[number, number, number, number]> = [
    [0, ARENA_HALF + t / 2, size + 2 * t, t],
    [0, -ARENA_HALF - t / 2, size + 2 * t, t],
    [ARENA_HALF + t / 2, 0, t, size],
    [-ARENA_HALF - t / 2, 0, t, size],
  ];
  for (const [x, z, w, d] of walls) {
    const wall = new Mesh(new BoxGeometry(w, h, d), wallMat);
    wall.position.set(x, h / 2, z);
    scene.add(wall);
  }
}
