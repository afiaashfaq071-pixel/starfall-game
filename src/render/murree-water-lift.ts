import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { RIVER_HALF, type MurreeNetwork } from '../game/murree-map';
import type { BuildContext } from '../maps/runtime';
import { addOwned } from './map-build';

type V3 = [number, number, number];

/** Collects flat-shaded boxes (any orientation) into one vertex-coloured geometry. */
class Boxes {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  i: number[] = [];
  /** Box centred at c with orthonormal axes ax, ay, az and full size (sx, sy, sz). */
  add(c: V3, ax: V3, ay: V3, az: V3, sx: number, sy: number, sz: number, hex: number): void {
    const k = new Color(hex);
    const faces: Array<[V3, V3, V3]> = [
      [ax, ay, az],
      [ay, az, ax],
      [az, ax, ay],
    ];
    for (const [u, v, w] of faces) {
      const su = u === ax ? sx : u === ay ? sy : sz;
      const sv = v === ax ? sx : v === ay ? sy : sz;
      const sw = w === ax ? sx : w === ay ? sy : sz;
      for (const sgn of [1, -1]) {
        const base = this.p.length / 3;
        const nrm: V3 = [u[0] * sgn, u[1] * sgn, u[2] * sgn];
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as Array<[number, number]>) {
          this.p.push(
            c[0] + (u[0] * sgn * su) / 2 + (v[0] * a * sv) / 2 + (w[0] * b * sw) / 2,
            c[1] + (u[1] * sgn * su) / 2 + (v[1] * a * sv) / 2 + (w[1] * b * sw) / 2,
            c[2] + (u[2] * sgn * su) / 2 + (v[2] * a * sv) / 2 + (w[2] * b * sw) / 2,
          );
          this.n.push(nrm[0], nrm[1], nrm[2]);
          this.c.push(k.r, k.g, k.b);
        }
        // winding so the face points along nrm
        const cr = (v[1] * w[2] - v[2] * w[1]) * nrm[0] + (v[2] * w[0] - v[0] * w[2]) * nrm[1] + (v[0] * w[1] - v[1] * w[0]) * nrm[2];
        if (cr > 0) this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else this.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
  }
  /** Thin beam between two points. */
  beam(a: V3, b: V3, thick: number, hex: number): void {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const az: V3 = [dx / len, dy / len, dz / len];
    let ax: V3 = [az[2], 0, -az[0]];
    const l = Math.hypot(ax[0], ax[2]) || 1;
    ax = [ax[0] / l, 0, ax[2] / l];
    const ay: V3 = [az[1] * ax[2] - az[2] * ax[1], az[2] * ax[0] - az[0] * ax[2], az[0] * ax[1] - az[1] * ax[0]];
    this.add([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], ax, ay, az, thick, thick, len, hex);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    g.setIndex(new BufferAttribute(new Uint32Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];
const CHAIR_SPACING = 48;
const CHAIR_SPEED = 4.5;
/** Lateral offset of each of the two cables from the lift centre line. */
const CABLE_OFFSET = 2.4;

export interface WaterLift {
  update(dt: number): void;
  /** Chairs drawn on the lift. */
  chairs(): number;
}

/** The two rivers (a water ribbon each) and the chairlift between them: pylons, stations, two cables and chairs moving in opposite directions. */
export function buildWaterAndLift(ctx: BuildContext, net: MurreeNetwork): WaterLift {
  // ---- rivers
  const wp: number[] = [];
  const wn: number[] = [];
  const wc: number[] = [];
  const wi: number[] = [];
  const shallow = new Color(0x6d98a2);
  for (const rv of net.rivers) {
    for (let i = 0; i < rv.length; i++) {
      const a = rv[Math.max(0, i - 1)];
      const b = rv[Math.min(rv.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l;
      const nz = dx / l;
      const y = rv[i].bed + 0.7;
      const half = RIVER_HALF - 0.4;
      const base = wp.length / 3;
      for (const side of [-1, 1]) {
        wp.push(rv[i].x + nx * half * side, y, rv[i].z + nz * half * side);
        wn.push(0, 1, 0);
        wc.push(shallow.r * (0.92 + 0.08 * side), shallow.g * (0.92 + 0.08 * side), shallow.b * (0.92 + 0.08 * side));
      }
      if (i + 1 < rv.length) wi.push(base, base + 1, base + 3, base, base + 3, base + 2);
    }
  }
  if (wp.length) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(wp), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(wn), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(wc), 3));
    g.setIndex(new BufferAttribute(new Uint32Array(wi), 1));
    g.computeBoundingSphere();
    const mat = new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.88, side: DoubleSide });
    const water = addOwned(ctx, new Mesh(g, mat));
    water.name = 'murree-rivers';
    water.frustumCulled = false;
  }

  // ---- chairlift
  const L = net.lift;
  const len2 = Math.hypot(L.x1 - L.x0, L.z1 - L.z0);
  const ux = (L.x1 - L.x0) / len2;
  const uz = (L.z1 - L.z0) / len2;
  // lateral axis (horizontal, perpendicular to the lift)
  const sx = -uz;
  const sz = ux;
  const pts: V3[] = [[L.x0, L.y0, L.z0], ...L.towers.map((t): V3 => [t.x, t.top, t.z]), [L.x1, L.y1, L.z1]];
  const st = new Boxes();
  const steel = 0x8d9399;
  const red = 0xb4302a;
  pts.forEach((p, k) => {
    const station = k === 0 || k === pts.length - 1;
    if (station) {
      // station building: a little hut with a roof under the cable
      st.add([p[0], p[1] - 4.5, p[2]], [sx, 0, sz], Y, [ux, 0, uz], 9, 9, 12, 0xd9d4c8);
      st.add([p[0], p[1] + 0.3, p[2]], [sx, 0, sz], Y, [ux, 0, uz], 10.4, 0.7, 13.4, red);
      st.add([p[0], p[1] - 9.5, p[2]], [sx, 0, sz], Y, [ux, 0, uz], 8, 2.5, 11, 0x77736c);
    } else {
      const g = L.towers[k - 1].ground;
      const h = p[1] - g + 1;
      st.add([p[0], g + h / 2 - 1, p[2]], X, Y, Z, 0.9, h, 0.9, steel);
      st.add([p[0], p[1] - 0.3, p[2]], [sx, 0, sz], Y, [ux, 0, uz], CABLE_OFFSET * 2 + 2.6, 0.35, 0.5, steel);
      st.add([p[0], p[1] + 0.2, p[2]], X, Y, Z, 1.6, 0.5, 1.6, red);
    }
  });
  for (const side of [-1, 1]) {
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      st.beam([a[0] + sx * CABLE_OFFSET * side, a[1], a[2] + sz * CABLE_OFFSET * side], [b[0] + sx * CABLE_OFFSET * side, b[1], b[2] + sz * CABLE_OFFSET * side], 0.14, 0x2a2c2e);
    }
  }
  addOwned(ctx, new Mesh(st.geometry(), new MeshLambertMaterial({ vertexColors: true }))).name = 'murree-lift';

  // chairs
  const cum: number[] = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]));
  const total = cum[cum.length - 1];
  const perCable = Math.max(1, Math.floor(total / CHAIR_SPACING));
  const chairGeo = new Boxes();
  chairGeo.add([0, -0.9, 0], X, Y, Z, 0.07, 1.7, 0.07, 0x34373a); // hanger
  chairGeo.add([0, -1.8, 0], X, Y, Z, 1.5, 0.12, 0.7, 0xc23a30); // seat
  chairGeo.add([0, -1.4, -0.32], X, Y, Z, 1.5, 0.75, 0.1, 0xc23a30); // back
  const chairMat = new MeshLambertMaterial({ vertexColors: true });
  const chairs = addOwned(ctx, new InstancedMesh(chairGeo.geometry(), chairMat, perCable * 2));
  chairs.name = 'murree-chairs';
  chairs.instanceMatrix.setUsage(DynamicDrawUsage);
  chairs.frustumCulled = false;
  const m = new Matrix4();
  let clock = 0;
  const place = (idx: number, s: number, side: number, dir: number): void => {
    let k = 1;
    while (k < cum.length - 1 && cum[k] < s) k++;
    const f = (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
    const a = pts[k - 1];
    const b = pts[k];
    const x = a[0] + (b[0] - a[0]) * f + sx * CABLE_OFFSET * side;
    const y = a[1] + (b[1] - a[1]) * f;
    const z = a[2] + (b[2] - a[2]) * f + sz * CABLE_OFFSET * side;
    const yaw = Math.atan2(ux * dir, uz * dir);
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    // rotation about Y then translate (chairs hang straight down whatever the cable slope)
    m.set(c, 0, sn, x, 0, 1, 0, y, -sn, 0, c, z, 0, 0, 0, 1);
    chairs.setMatrixAt(idx, m);
  };
  const draw = (): void => {
    for (let q = 0; q < perCable; q++) {
      const phase = (q * (total / perCable) + clock * CHAIR_SPEED) % total;
      place(q, phase, 1, 1); // uphill cable
      place(perCable + q, total - ((q * (total / perCable) + clock * CHAIR_SPEED) % total), -1, -1); // downhill cable
    }
    chairs.instanceMatrix.needsUpdate = true;
  };
  draw();
  return {
    update(dt) {
      clock += Math.min(dt, 0.1);
      draw();
    },
    chairs: () => perCable * 2,
  };
}
