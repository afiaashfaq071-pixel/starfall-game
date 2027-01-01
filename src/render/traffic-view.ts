import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { Traffic, type CarKind } from '../game/traffic';
import type { BuildContext } from '../maps/runtime';
import { addOwned } from './map-build';
import { addMover } from './motion-blur';
import { applyGlow, GLOW_OFF } from './night-lights';

/** Flat-shaded box parts for a simple low-poly car; vertex colours are multiplied by the per-car colour (white parts take the paint). */
/** Lamps come on early in the evening: red at the back, white at the front. */
const TAIL_LAMP = [2.2, 0.12, 0.08, 0.1] as const;
const HEAD_LAMP = [1.9, 1.8, 1.4, 0.1] as const;

function carGeometry(kind: CarKind): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const glow: number[] = [];
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: number, lamp: readonly number[] = GLOW_OFF): void => {
    const k = new Color(c);
    const faces: Array<[number[], number[]]> = [
      [[1, 0, 0], [1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1]],
      [[-1, 0, 0], [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1, -1, -1]],
      [[0, 1, 0], [-1, 1, -1, -1, 1, 1, 1, 1, 1, 1, 1, -1]],
      [[0, -1, 0], [-1, -1, 1, -1, -1, -1, 1, -1, -1, 1, -1, 1]],
      [[0, 0, 1], [-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]],
      [[0, 0, -1], [1, -1, -1, -1, -1, -1, -1, 1, -1, 1, 1, -1]],
    ];
    for (const [n, v] of faces) {
      const base = pos.length / 3;
      for (let i = 0; i < 4; i++) {
        pos.push(cx + (v[i * 3] * sx) / 2, cy + (v[i * 3 + 1] * sy) / 2, cz + (v[i * 3 + 2] * sz) / 2);
        nor.push(n[0], n[1], n[2]);
        col.push(k.r, k.g, k.b);
        glow.push(lamp[0], lamp[1], lamp[2], lamp[3]);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  const glass = 0x20262c;
  const tyre = 0x0c0c0d;
  if (kind === 0) {
    box(0, 0.62, 0, 1.85, 0.62, 4.5, 0xffffff); // body
    for (const sx of [-0.66, 0.66]) {
      box(sx, 0.72, -2.27, 0.5, 0.2, 0.06, 0x6a1410, TAIL_LAMP); // tail lights
      box(sx, 0.7, 2.27, 0.4, 0.15, 0.06, 0xd8d8c8, HEAD_LAMP); // headlights
    }
    box(0, 1.14, -0.2, 1.62, 0.5, 2.5, glass); // cabin glass
    box(0, 1.2, -0.2, 1.5, 0.52, 2.2, 0xffffff); // roof block over the glass band
    for (const sx of [-0.88, 0.88]) for (const sz of [-1.45, 1.4]) box(sx, 0.34, sz, 0.22, 0.68, 0.68, tyre);
  } else {
    box(0, 1.35, -0.6, 2.3, 2.2, 5.6, 0xffffff); // box body
    for (const sx of [-0.85, 0.85]) {
      box(sx, 0.95, -3.42, 0.5, 0.26, 0.06, 0x6a1410, TAIL_LAMP); // tail lights
      box(sx, 0.62, 3.97, 0.42, 0.16, 0.06, 0xd8d8c8, HEAD_LAMP); // headlights
    }
    box(0, 1.05, 3.1, 2.2, 1.5, 1.7, 0xffffff); // cab
    box(0, 1.5, 3.55, 2.0, 0.6, 0.9, glass); // windscreen
    for (const sx of [-1.05, 1.05]) for (const sz of [-2.3, -0.8, 3.0]) box(sx, 0.5, sz, 0.26, 1.0, 1.0, tyre);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('aGlow', new BufferAttribute(new Float32Array(glow), 4));
  g.setIndex(new BufferAttribute(new Uint16Array(idx), 1));
  g.computeBoundingSphere();
  return g;
}

export interface TrafficView {
  /** Advance the simulation and the drawn instances. camX/camZ decide which cars are drawn. */
  update(dt: number, camX: number, camZ: number, car?: { x: number; z: number; psi: number; u: number }): void;
  readonly traffic: Traffic;
  /** Cars drawn in the last frame. */
  drawn(): number;
}

/** Ambient traffic as two instanced meshes (cars and vans/trucks): two draw calls however many vehicles are on the road. */
export function buildTraffic(ctx: BuildContext, traffic: Traffic, drawDistance: number): TrafficView {
  const material = ctx.resources.shared('murree-traffic-mat', () => (() => { const m = new MeshLambertMaterial({ vertexColors: true }); applyGlow(m); return m; })());
  const meshes: InstancedMesh[] = [];
  const members: number[][] = [[], []];
  traffic.cars.forEach((c, i) => members[c.kind].push(i));
  for (const kind of [0, 1] as CarKind[]) {
    const m = addOwned(ctx, new InstancedMesh(carGeometry(kind), material, Math.max(1, members[kind].length)));
    m.name = kind === 0 ? 'traffic-cars' : 'traffic-trucks';
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    members[kind].forEach((ci, slot) => m.setColorAt(slot, new Color(traffic.cars[ci].colour)));
    meshes.push(m);
  }
  const mat = new Matrix4();
  const q = new Quaternion();
  const e = new Euler(0, 0, 0, 'YXZ');
  const p = new Vector3();
  const one = new Vector3(1, 1, 1);
  const tint = new Color();
  const r2 = drawDistance * drawDistance;
  let count = 0;
  // last frame's position of every car, so motion blur knows how far each one moved
  const last = new Float32Array(traffic.cars.length * 3);
  let haveLast = false;
  return {
    traffic,
    drawn: () => count,
    update(dt, camX, camZ, car) {
      traffic.update(dt, car);
      count = 0;
      for (const kind of [0, 1] as const) {
        const mesh = meshes[kind];
        let n = 0;
        for (const ci of members[kind]) {
          const c = traffic.cars[ci];
          if (c.parked) continue;
          const dx = c.x - camX;
          const dz = c.z - camZ;
          const near = dx * dx + dz * dz <= 90 * 90;
          if (near) {
            const mx = c.x - last[ci * 3], my = c.y - last[ci * 3 + 1], mz = c.z - last[ci * 3 + 2];
            const ok = haveLast && mx * mx + my * my + mz * mz < 25;
            addMover({
              x: c.x, y: c.y + (kind === 0 ? 0.85 : 1.55), z: c.z, psi: c.psi,
              hx: kind === 0 ? 1.05 : 1.25, hy: kind === 0 ? 0.9 : 1.6, hz: kind === 0 ? 2.5 : 4,
              dx: ok ? mx : 0, dy: ok ? my : 0, dz: ok ? mz : 0, blur: 1,
            });
          }
          if (dx * dx + dz * dz > r2) continue;
          e.set(-c.pitch, c.psi, 0);
          q.setFromEuler(e);
          p.set(c.x, c.y, c.z);
          mesh.setMatrixAt(n, mat.compose(p, q, one));
          mesh.setColorAt(n, tint.setHex(c.colour));
          n++;
        }
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        count += n;
      }
      traffic.cars.forEach((c, i) => {
        last[i * 3] = c.x;
        last[i * 3 + 1] = c.y;
        last[i * 3 + 2] = c.z;
      });
      haveLast = true;
    },
  };
}
