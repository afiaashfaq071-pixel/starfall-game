import { buildBoxes, type BoxPart } from '../src/render/box-mesh';
import { CameraRig } from '../src/game/camera-rig';
import { Game, type GameInput } from '../src/game/game';
import { inBand, note, ok, run, test } from './harness';

const DT = 1 / 60;

test('merged box geometry: counts, finite values, outward winding and unit normals', () => {
  const parts: BoxPart[] = [
    { c: [0, 0.5, 0], s: [1.8, 0.5, 4.2], rgb: [1, 0, 0] },
    { c: [0.6, 1, -2], s: [0.4, 0.2, 0.05], rgb: [0, 1, 0] },
  ];
  const m = buildBoxes(parts);
  ok(m.positions.length === parts.length * 24 * 3 && m.indices.length === parts.length * 36, 'vertex and index counts');
  ok([...m.positions, ...m.normals, ...m.colors].every(Number.isFinite), 'all values finite');
  let maxIndex = 0;
  for (const i of m.indices) maxIndex = Math.max(maxIndex, i);
  ok(maxIndex === parts.length * 24 - 1, 'indices stay inside the vertex range');
  let bad = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const p = (i: number): number[] => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]];
    const [pa, pb, pc] = [p(a), p(b), p(c)];
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
    const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const dot = cr[0] * m.normals[a * 3] + cr[1] * m.normals[a * 3 + 1] + cr[2] * m.normals[a * 3 + 2];
    if (!(dot > 0)) bad++; // front face must point along the stored normal, or it is culled from outside
    const len = Math.hypot(m.normals[a * 3], m.normals[a * 3 + 1], m.normals[a * 3 + 2]);
    if (Math.abs(len - 1) > 1e-6) bad++;
  }
  ok(bad === 0, `${bad} triangles wound the wrong way or with a non-unit normal`);
  // Each box face must lie on the box surface, so the car cannot have inverted or offset parts.
  const maxZ = Math.max(...Array.from({ length: m.positions.length / 3 }, (_, i) => m.positions[i * 3 + 2]));
  inBand('front-most point of the first box (m)', Math.max(...Array.from({ length: 24 }, (_, i) => m.positions[i * 3 + 2])), 2.099, 2.101);
  note(`    overall maximum z ${maxZ.toFixed(2)}`);
});

// ---- camera smoothness, using the same interpolation the renderer applies ----
function simulateCamera(inputAt: (t: number) => GameInput, seconds: number, jitterMs: number, seed = 11) {
  const g = new Game();
  const rig = new CameraRig();
  rig.snap(0, 0, 0);
  let s = seed;
  const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  let acc = 0;
  let t = 0;
  const rows: Array<{ cx: number; cz: number; yaw: number; speed: number; frameDt: number; carX: number; carZ: number }> = [];
  while (t < seconds) {
    const frameDt = 1 / 30 + (rnd() - 0.5) * 2 * (jitterMs / 1000);
    t += frameDt;
    acc += frameDt;
    while (acc >= DT) {
      g.update(DT, inputAt(t));
      acc -= DT;
    }
    const a = acc / DT;
    const x = g.prev.x + (g.state.x - g.prev.x) * a;
    const z = g.prev.z + (g.state.z - g.prev.z) * a;
    let d = g.state.psi - g.prev.psi;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    const psi = g.prev.psi + d * a;
    rig.update(frameDt, x, z, psi, g.state.u, g.state.w);
    rows.push({ cx: rig.x, cz: rig.z, yaw: rig.yaw, speed: Math.hypot(g.state.u, g.state.w), frameDt, carX: x, carZ: z });
  }
  return rows;
}
const inp = (steer: number, thr: number, hb: boolean): GameInput => ({ steer, throttle: thr, brake: 0, handbrake: hb, resetPressed: false, pausePressed: false });

test('camera moves smoothly in a straight line despite uneven frame times', () => {
  const rows = simulateCamera(() => inp(0, 1, false), 6, 6);
  let worst = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.speed < 15 || r.frameDt <= 0) continue;
    const step = Math.hypot(r.cx - rows[i - 1].cx, r.cz - rows[i - 1].cz);
    worst = Math.max(worst, Math.abs(step / (r.speed * r.frameDt) - 1));
  }
  inBand('largest deviation of camera speed from car speed', worst, 0, 0.2);
});
test('in a drift the camera yaw changes gradually and the car stays in the same place on screen', () => {
  const script = (t: number): GameInput => (t < 2.5 ? inp(0, 1, false) : t < 2.85 ? inp(1, 0.6, true) : inp(1, 0.6, false));
  const rows = simulateCamera(script, 7, 6);
  let maxYaw = 0;
  let maxDist = 0;
  let minDist = 99;
  for (let i = 1; i < rows.length; i++) {
    let d = rows[i].yaw - rows[i - 1].yaw;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    maxYaw = Math.max(maxYaw, Math.abs(d));
    const dist = Math.hypot(rows[i].carX - rows[i].cx, rows[i].carZ - rows[i].cz);
    maxDist = Math.max(maxDist, dist);
    minDist = Math.min(minDist, dist);
  }
  inBand('largest camera yaw change in one frame (rad)', maxYaw, 0, 0.25);
  inBand('distance camera to car, min (m)', minDist, 6.9, 7.1);
  inBand('distance camera to car, max (m)', maxDist, 6.9, 7.1);
});

void run;
run();
