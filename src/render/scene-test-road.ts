import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PlaneGeometry } from 'three';
import type { BuildContext } from '../maps/runtime';
import { APRON_BACK, APRON_LENGTH, APRON_WIDTH, FINISH_LINE_Z, ROAD_LENGTH, ROAD_WIDTH, START_LINE_Z, TEST_AREA, markerPosts, treeLayout } from '../game/test-road';
import { addOwned } from './map-build';

/** A flat horizontal rectangle (x0..x1, z0..z1) at height y. */
function slab(ctx: BuildContext, x0: number, x1: number, z0: number, z1: number, y: number, mat: MeshLambertMaterial | MeshBasicMaterial, receive = false): Mesh {
  const m = new Mesh(new PlaneGeometry(x1 - x0, z1 - z0), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  m.receiveShadow = receive;
  return addOwned(ctx, m);
}

/**
 * The development test road: grass, one straight asphalt road (2 km), start and end aprons, lane markings, 100 m posts, trees on both sides
 * and low barriers around the playable box. Everything repeated is instanced, so the whole map is about 20 draw calls.
 */
export function buildTestRoad(ctx: BuildContext): void {
  const { minX, maxX, minZ, maxZ } = TEST_AREA;
  const grass = new MeshLambertMaterial({ color: 0x4d7a3c, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
  const asphalt = new MeshLambertMaterial({ color: 0x2d3036, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  const paintWhite = new MeshBasicMaterial({ color: 0xe8eaee, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const paintYellow = new MeshBasicMaterial({ color: 0xe0b020, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const joint = new MeshBasicMaterial({ color: 0x23262b, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  // ground and asphalt
  slab(ctx, minX - 30, maxX + 30, minZ - 120, maxZ + 160, 0, grass, true);
  slab(ctx, -ROAD_WIDTH / 2, ROAD_WIDTH / 2, 0, ROAD_LENGTH, 0.01, asphalt, true);
  slab(ctx, -APRON_WIDTH / 2, APRON_WIDTH / 2, -APRON_BACK, APRON_LENGTH, 0.01, asphalt, true); // start area
  slab(ctx, -APRON_WIDTH / 2, APRON_WIDTH / 2, ROAD_LENGTH - APRON_LENGTH, ROAD_LENGTH + 60, 0.01, asphalt, true); // end (run-off) area

  // edge lines
  for (const side of [-1, 1]) slab(ctx, side * (ROAD_WIDTH / 2 - 0.6) - 0.1, side * (ROAD_WIDTH / 2 - 0.6) + 0.1, APRON_LENGTH, ROAD_LENGTH - APRON_LENGTH, 0.02, paintWhite);

  // dashed centre line and expansion joints: instanced, they give the eye something to count at speed
  const dash: Array<[number, number]> = [];
  for (let z = APRON_LENGTH + 2; z < ROAD_LENGTH - APRON_LENGTH - 4; z += 12) dash.push([0, z]);
  const dashGeo = new PlaneGeometry(0.2, 4);
  dashGeo.rotateX(-Math.PI / 2);
  const dashes = new InstancedMesh(dashGeo, paintYellow, dash.length);
  const o = new Object3D();
  dash.forEach(([x, z], i) => {
    o.position.set(x, 0.02, z + 2);
    o.updateMatrix();
    dashes.setMatrixAt(i, o.matrix);
  });
  dashes.frustumCulled = false;
  addOwned(ctx, dashes);

  const jointCount = Math.floor(ROAD_LENGTH / 25);
  const jointGeo = new PlaneGeometry(ROAD_WIDTH - 1.4, 0.18);
  jointGeo.rotateX(-Math.PI / 2);
  const joints = new InstancedMesh(jointGeo, joint, jointCount);
  for (let i = 0; i < jointCount; i++) {
    o.position.set(0, 0.015, 25 * (i + 1));
    o.updateMatrix();
    joints.setMatrixAt(i, o.matrix);
  }
  joints.frustumCulled = false;
  addOwned(ctx, joints);

  // start and finish: chequered lines (instanced squares) and a gantry at each end
  const sq = 1;
  const cols = Math.round(ROAD_WIDTH / sq);
  const whiteSq = new InstancedMesh(new PlaneGeometry(sq, sq).rotateX(-Math.PI / 2), paintWhite, cols * 2 * 2);
  const blackSq = new InstancedMesh(new PlaneGeometry(sq, sq).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x121316, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), cols * 2 * 2);
  let wi = 0;
  let bi = 0;
  for (const lineZ of [START_LINE_Z, FINISH_LINE_Z]) {
    for (let row = 0; row < 2; row++) {
      for (let c = 0; c < cols; c++) {
        o.position.set(-ROAD_WIDTH / 2 + sq / 2 + c * sq, 0.025, lineZ + row * sq);
        o.updateMatrix();
        if ((c + row) % 2 === 0) whiteSq.setMatrixAt(wi++, o.matrix);
        else blackSq.setMatrixAt(bi++, o.matrix);
      }
    }
  }
  whiteSq.count = wi;
  blackSq.count = bi;
  whiteSq.frustumCulled = false;
  blackSq.frustumCulled = false;
  addOwned(ctx, whiteSq);
  addOwned(ctx, blackSq);

  const red = new MeshLambertMaterial({ color: 0xc4161c });
  const silver = new MeshLambertMaterial({ color: 0xb9bec6 });
  for (const lineZ of [START_LINE_Z, FINISH_LINE_Z]) {
    for (const side of [-1, 1]) {
      const post = new Mesh(new BoxGeometry(0.5, 6, 0.5), silver);
      post.position.set(side * (ROAD_WIDTH / 2 + 1.2), 3, lineZ + 0.5);
      addOwned(ctx, post);
    }
    const beam = new Mesh(new BoxGeometry(ROAD_WIDTH + 3.4, 0.9, 0.6), red);
    beam.position.set(0, 6.2, lineZ + 0.5);
    addOwned(ctx, beam);
  }

  // 100 m posts on the right of the road
  const posts = markerPosts();
  const postMesh = new InstancedMesh(new BoxGeometry(0.3, 1.4, 0.3), new MeshLambertMaterial({ color: 0xf2f2f2 }), posts.length);
  posts.forEach((z, i) => {
    o.position.set(ROAD_WIDTH / 2 + 2.5, 0.7, z);
    o.updateMatrix();
    postMesh.setMatrixAt(i, o.matrix);
  });
  postMesh.frustumCulled = false;
  addOwned(ctx, postMesh);

  // trees on both sides: one trunk mesh and one canopy mesh for all of them (two draw calls)
  const trees = treeLayout();
  const trunks = new InstancedMesh(new CylinderGeometry(0.22, 0.32, 2.4, 6).translate(0, 1.2, 0), new MeshLambertMaterial({ color: 0x5a3f2a }), trees.length);
  const canopies = new InstancedMesh(new ConeGeometry(1.7, 5.4, 7).translate(0, 2.4 + 2.7 - 0.3, 0), new MeshLambertMaterial({ color: 0xffffff }), trees.length);
  const c = new Color();
  trees.forEach((t, i) => {
    o.position.set(t.x, 0, t.z);
    o.scale.setScalar(t.scale);
    o.rotation.y = t.tone * 6.28;
    o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    canopies.setMatrixAt(i, o.matrix);
    c.setHSL(0.3 + t.tone * 0.05, 0.42, 0.2 + t.tone * 0.09);
    canopies.setColorAt(i, c);
  });
  o.scale.setScalar(1);
  o.rotation.y = 0;
  trunks.frustumCulled = false;
  canopies.frustumCulled = false;
  addOwned(ctx, trunks);
  addOwned(ctx, canopies);

  // low barriers around the playable box (what the car bounces off)
  const barrier = new MeshLambertMaterial({ color: 0xcfd3d9 });
  const rail = (w: number, d: number, x: number, z: number): void => {
    const b = new Mesh(new BoxGeometry(w, 0.9, d), barrier);
    b.position.set(x, 0.45, z);
    addOwned(ctx, b);
  };
  const midZ = (minZ + maxZ) / 2;
  rail(0.4, maxZ - minZ, minX - 0.2, midZ);
  rail(0.4, maxZ - minZ, maxX + 0.2, midZ);
  rail(maxX - minX, 0.4, 0, minZ - 0.2);
  rail(maxX - minX, 0.4, 0, maxZ + 0.2);
}
