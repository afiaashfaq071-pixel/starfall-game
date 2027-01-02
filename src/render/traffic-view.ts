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

type P3 = [number, number, number];

/** One cross-section of a lofted body: distance along the car, floor and roof height, half width at the floor and at the roof. */
type Section = [z: number, y0: number, y1: number, hw0: number, hw1: number];

function carGeometry(kind: CarKind): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const glow: number[] = [];
  // Every quad is oriented away from `inside` (a point inside its solid), so the part builders need no winding care.
  const quad = (p: P3[], c: number, inside: P3, lamp: readonly number[] = GLOW_OFF): void => {
    let [a, b, cc, d] = p;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + cc[0] + d[0]) / 4 - inside[0], my = (a[1] + b[1] + cc[1] + d[1]) / 4 - inside[1], mz = (a[2] + b[2] + cc[2] + d[2]) / 4 - inside[2];
    if (nx * mx + ny * my + nz * mz < 0) {
      [a, b, cc, d] = [d, cc, b, a];
      nx = -nx; ny = -ny; nz = -nz;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    const k = new Color(c);
    const base = pos.length / 3;
    for (const v of [a, b, cc, d]) {
      pos.push(v[0], v[1], v[2]);
      nor.push(nx / l, ny / l, nz / l);
      col.push(k.r, k.g, k.b);
      glow.push(lamp[0], lamp[1], lamp[2], lamp[3]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** Axis-aligned box. */
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: number, lamp: readonly number[] = GLOW_OFF): void => {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const ins: P3 = [cx, cy, cz];
    quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], c, ins, lamp);
    quad([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], c, ins, lamp);
    quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], c, ins, lamp);
    quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c, ins, lamp);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c, ins, lamp);
    quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], c, ins, lamp);
  };
  /** A tapered body lofted through cross-sections: side, roof and end faces get their own colours. */
  const loft = (sec: Section[], side: number, top: number, ends: number, bottom = side): void => {
    const ins: P3 = [0, (sec[0][1] + sec[0][2]) / 2, (sec[0][0] + sec[sec.length - 1][0]) / 2];
    for (let i = 0; i + 1 < sec.length; i++) {
      const [za, a0, a1, aw0, aw1] = sec[i];
      const [zb, b0, b1, bw0, bw1] = sec[i + 1];
      quad([[aw0, a0, za], [aw1, a1, za], [bw1, b1, zb], [bw0, b0, zb]], side, ins);
      quad([[-aw0, a0, za], [-aw1, a1, za], [-bw1, b1, zb], [-bw0, b0, zb]], side, ins);
      quad([[-aw1, a1, za], [aw1, a1, za], [bw1, b1, zb], [-bw1, b1, zb]], top, ins);
      quad([[-aw0, a0, za], [aw0, a0, za], [bw0, b0, zb], [-bw0, b0, zb]], bottom, ins);
    }
    for (const [s0, z] of [[sec[0], sec[0][0]], [sec[sec.length - 1], sec[sec.length - 1][0]]] as Array<[Section, number]>) {
      quad([[-s0[3], s0[1], z], [s0[3], s0[1], z], [s0[4], s0[2], z], [-s0[4], s0[2], z]], ends, ins);
    }
  };
  /** A wheel: an eight-sided drum with a lighter hub on the outer face. */
  const wheel = (cx: number, cy: number, cz: number, r: number, w: number): void => {
    const n = 8;
    const ins: P3 = [cx, cy, cz];
    const ring = (x: number, rr: number): P3[] => Array.from({ length: n }, (_, i) => [x, cy + Math.cos((i / n) * 2 * Math.PI) * rr, cz + Math.sin((i / n) * 2 * Math.PI) * rr] as P3);
    const o = ring(cx + w / 2, r);
    const inn = ring(cx - w / 2, r);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad([inn[i], inn[j], o[j], o[i]], 0x0c0c0d, ins);
    }
    const side = Math.sign(cx) || 1;
    const hub = ring(cx + (side * w) / 2 + side * 0.01, r * 0.6);
    for (let i = 1; i + 1 < n; i++) quad([hub[0], hub[i], hub[i + 1], hub[i + 1]], 0x8b9096, [cx - side * 1, cy, cz]);
  };
  const glass = 0x1c242b;
  const white = 0xffffff;
  const trim = 0x121314;
  if (kind === 0) {
    // saloon: sloping bonnet, cabin with raked screens, short boot
    loft([[-2.25, 0.32, 0.98, 0.84, 0.82], [-1.7, 0.28, 1.02, 0.92, 0.9], [1.5, 0.28, 1.0, 0.92, 0.9], [2.0, 0.3, 0.82, 0.88, 0.84], [2.25, 0.34, 0.66, 0.84, 0.8]], white, white, white, trim);
    loft([[-1.4, 1.0, 1.02, 0.82, 0.76], [-0.85, 1.0, 1.46, 0.82, 0.66], [0.45, 1.0, 1.46, 0.82, 0.66], [1.15, 1.0, 1.02, 0.84, 0.78]], glass, white, glass);
    box(0, 0.42, 2.24, 1.7, 0.2, 0.08, trim); // front bumper
    box(0, 0.42, -2.24, 1.7, 0.2, 0.08, trim); // rear bumper
    for (const sx of [-0.66, 0.66]) {
      box(sx, 0.82, -2.255, 0.42, 0.14, 0.05, 0x6a1410, TAIL_LAMP);
      box(sx, 0.7, 2.27, 0.36, 0.13, 0.05, 0xd8d8c8, HEAD_LAMP);
    }
    for (const sx of [-0.92, 0.92]) for (const sz of [-1.38, 1.38]) wheel(sx, 0.32, sz, 0.32, 0.22);
  } else {
    // van: long load box with a separate sloped cab
    loft([[-3.5, 0.55, 2.4, 1.1, 1.1], [1.6, 0.55, 2.4, 1.1, 1.1]], white, 0xe9e9e4, 0xd9d9d4, trim);
    loft([[1.7, 0.5, 1.85, 1.08, 1.04], [3.0, 0.5, 1.85, 1.08, 1.04], [3.55, 0.5, 1.3, 1.04, 0.96], [3.95, 0.5, 0.95, 1.0, 0.92]], white, white, white, trim);
    loft([[1.72, 1.15, 1.8, 1.09, 1.05], [2.9, 1.15, 1.8, 1.09, 1.05], [3.5, 1.15, 1.3, 1.05, 0.97]], glass, glass, glass);
    box(0, 0.42, 3.96, 2.0, 0.22, 0.08, trim); // front bumper
    box(0, 0.42, -3.52, 2.1, 0.22, 0.08, trim); // rear bumper
    for (const sx of [-0.85, 0.85]) {
      box(sx, 0.95, -3.53, 0.4, 0.24, 0.05, 0x6a1410, TAIL_LAMP);
      box(sx, 0.72, 3.97, 0.4, 0.16, 0.05, 0xd8d8c8, HEAD_LAMP);
    }
    for (const sx of [-1.1, 1.1]) for (const sz of [-2.3, -1.1, 3.0]) wheel(sx, 0.5, sz, 0.5, 0.3);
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
