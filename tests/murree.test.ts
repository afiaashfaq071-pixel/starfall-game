import { bounceTint } from '../src/game/bounce-light';
import { distinctNeighbours } from '../src/game/building-kit';
import { Game, type GameInput } from '../src/game/game';
import { BOUNCE } from '../src/game/arena';
import {
  RIVER_BELOW_DECK,
  CORRIDOR_CAR_RADIUS,
  MAX_GRADE,
  MURREE_SPAWN,
  SURFACE_GRIP,
  TUNNEL_HEIGHT,
  murreeNetwork,
  newProj,
  pointAt,
  type Lot,
  type Road,
} from '../src/game/murree-map';
import { C_JOIN_S, C_START_S } from '../src/game/murree-layout';
import { FLYOVER_CLEARANCE, LAYER_SEPARATION } from '../src/game/murree-map';
import { newGroundSample, type MapWorld } from '../src/maps/world';
import { createState, resetState, stepVehicle } from '../src/game/vehicle';
import { DEFAULT_PARAMS } from '../src/game/params';
import { inBand, note, ok, run, test } from './harness';

const net = murreeNetwork();
const start = net.roadById('start');
const routeA = net.roadById('route-a');
const routeB = net.roadById('route-b');
const finishRun = net.roadById('finish-run');
const finishRoad = net.roadById('finish-road');
const main = routeB;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/* ------------------------------------------------------------------------------------------------ road system */
test('MUR the network follows the sketch: start, Route A, Route B, finish run; about 20 km; deterministic', () => {
  ok(net.roads.length === 6, `roads ${net.roads.length}`);
  ok(['start', 'route-a', 'route-b', 'route-c', 'finish-road', 'finish-run'].every((id) => net.roads.some((r) => r.id === id)), 'road ids');
  const areas = new Set(net.roads.flatMap((r) => r.pts.map((p) => p.area)));
  ok(['approach', 'town', 'forest'].every((a) => areas.has(a as never)), [...areas].join());
  ok(murreeNetwork() === net, 'cached');
  note(`    total centreline ${net.totalLength().toFixed(0)} m: start ${start.length.toFixed(0)}, A ${routeA.length.toFixed(0)}, B ${routeB.length.toFixed(0)}`);
  inBand('total unique road length m (Route C added: about 50 km)', net.totalLength(), 46000, 52000);
  ok(routeA.length > routeB.length, 'the hill road is the longer one');
});

test('MUR roads are connected: one shared road splits into both routes and both rejoin one shared road, then the finish run', () => {
  const e = start.pts[start.pts.length - 1];
  for (const r of [routeA, routeB]) {
    ok(r.parent?.road === 'start', `${r.id} parent`);
    const f = r.pts[0];
    // each branch starts as one half of the shared road: half its width, centred a quarter of the shared width to its side
    const lat = (f.x - e.x) * Math.cos(e.psi) - (f.z - e.z) * Math.sin(e.psi);
    ok(Math.abs(Math.abs(lat) - e.hw / 2) < 0.05 && Math.abs(f.hw - e.hw / 2) < 0.05, `${r.id} starts as half of the start road (lat ${lat.toFixed(2)}, hw ${f.hw.toFixed(2)})`);
    ok(Math.abs(f.y - e.y) < 0.01 && Math.abs(wrap(f.psi - e.psi)) < 0.03, `${r.id} starts at the road's height and heading`);
    ok(r.endOpen, `${r.id} open end`);
  }
  ok(Math.sign((routeA.pts[0].x - e.x) * Math.cos(e.psi) - (routeA.pts[0].z - e.z) * Math.sin(e.psi)) !== Math.sign((routeB.pts[0].x - e.x) * Math.cos(e.psi) - (routeB.pts[0].z - e.z) * Math.sin(e.psi)), 'the branches start on opposite halves');
  const t = finishRoad.pts[0];
  for (const r of [routeA, routeB]) {
    const z = r.pts[r.pts.length - 1];
    const lat = (z.x - t.x) * Math.cos(t.psi) - (z.z - t.z) * Math.sin(t.psi);
    ok(Math.abs(Math.abs(lat) - t.hw / 2) < 0.05 && Math.abs(z.hw - t.hw / 2) < 0.05, `${r.id} ends as half of the finish road`);
    ok(Math.abs(z.y - t.y) < 0.05 && Math.abs(wrap(z.psi - t.psi)) < 0.03, `${r.id} meets the finish road at its height and heading`);
  }
  ok(finishRoad.parent?.road === 'route-b' && finishRoad.startOpen, 'finish road follows the routes');
  const f = finishRun.pts[0];
  const fe = finishRoad.pts[finishRoad.pts.length - 1];
  ok(Math.hypot(f.x - fe.x, f.z - fe.z) < 1e-6, 'finish run continues from the finish road');
  const pr = newProj();
  ok(net.project(MURREE_SPAWN.x, MURREE_SPAWN.z, pr) && net.roads[pr.road].id === 'start' && pr.excess < -5, 'spawn is on the start road');
  ok(Math.abs(wrap(pr.psi - MURREE_SPAWN.psi)) < 0.05, 'spawn faces along the road');
});

test('MUR smooth curves: heading changes gradually, radius at least 20 m, no kinks', () => {
  let minR = Infinity;
  let maxDpsi = 0;
  for (const r of net.roads) {
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1];
      const b = r.pts[i];
      const dpsi = Math.abs(wrap(b.psi - a.psi));
      maxDpsi = Math.max(maxDpsi, dpsi);
      const ds = b.s - a.s;
      if (dpsi > 1e-6) minR = Math.min(minR, ds / dpsi);
      ok(ds > 2.4 && ds <= 3.01, `${r.id}[${i}] step ${ds}`);
      // curvature changes gradually (clothoid ramps): no jump bigger than hairpin curvature / 4 between samples
      ok(Math.abs(b.k - a.k) < 0.02, `${r.id}[${i}] curvature jump ${b.k - a.k}`);
    }
  }
  inBand('smallest radius m', minR, 20, 1e6);
  inBand('largest heading change per sample rad', maxDpsi, 0, 0.16);
});

test('MUR elevation is continuous and within the grade limit; uphill and downhill both exist', () => {
  let maxG = 0;
  let maxStep = 0;
  for (const r of net.roads) {
    for (let i = 1; i < r.pts.length; i++) {
      const dy = r.pts[i].y - r.pts[i - 1].y;
      const ds = r.pts[i].s - r.pts[i - 1].s;
      maxG = Math.max(maxG, Math.abs(dy / ds));
      maxStep = Math.max(maxStep, Math.abs(dy));
      ok(Math.abs(r.pts[i].g - r.pts[i - 1].g) < 0.01, `${r.id}[${i}] grade jump`);
    }
  }
  inBand('steepest grade', maxG, 0, MAX_GRADE);
  inBand('largest height step per sample m', maxStep, 0, 0.3);
  let up = 0;
  let down = 0;
  for (let i = 1; i < routeA.pts.length; i++) {
    const dy = routeA.pts[i].y - routeA.pts[i - 1].y;
    if (dy > 0) up += dy;
    else down -= dy;
  }
  inBand('Route A total climb m', up, 150, 400);
  inBand('Route A total descent m', down, 100, 400);
  const peak = Math.max(...routeA.pts.map((p) => p.y));
  const topB = Math.max(...routeB.pts.map((p) => p.y));
  ok(peak > topB + 100, `hill road peak ${peak.toFixed(0)} m vs valley road ${topB.toFixed(0)} m`);
  note(`    Route A: ${up.toFixed(0)} m up, ${down.toFixed(0)} m down, top at ${peak.toFixed(0)} m; Route B top ${topB.toFixed(0)} m`);
});

test('MUR widths: every road is wide, and the roads do not all share one width', () => {
  const widths = new Set<number>();
  for (const r of net.roads) for (const p of r.pts) {
    const taper = (r === routeA || r === routeB) && (p.s < 270 || p.s > r.length - 270); // half of the shared road at the split and merge
    ok(p.hw * 2 >= (taper ? 11.4 : 15), `${r.id} width ${p.hw * 2}`);
    widths.add(Math.round(p.hw * 4) / 2);
  }
  ok(widths.size >= 2, `widths ${[...widths].join()}`);
});

test('MUR the split and the merge are real junctions: the branches never overlap, and the shared roads are fully covered', () => {
  let worst = Infinity;
  for (let i = 0; i < routeA.pts.length; i += 2) {
    const p = routeA.pts[i];
    for (let j = 0; j < routeB.pts.length; j += 2) {
      const q = routeB.pts[j];
      worst = Math.min(worst, Math.hypot(p.x - q.x, p.z - q.z) - (p.hw + q.hw));
    }
  }
  inBand('asphalt overlap between Route A and Route B m (negative = overlapping)', worst, -0.3, 1e9);
  const pr = newProj();
  // across the full width of the shared road where it splits and where it merges, every point is drivable
  for (const [road, idx] of [[start, start.pts.length - 1], [finishRoad, 0]] as Array<[Road, number]>) {
    const e = road.pts[idx];
    for (let l = -e.hw + 0.4; l <= e.hw - 0.4; l += 0.5) {
      const x = e.x + Math.cos(e.psi) * l;
      const z = e.z - Math.sin(e.psi) * l;
      ok(net.project(x, z, pr) && pr.excess < -0.3, `${road.id} end, lateral ${l.toFixed(1)}: excess ${pr.excess.toFixed(2)}`);
    }
    // and a little way into each branch the asphalt edges still line up with the shared road's edges
    for (const d of [0, 20, 60]) {
      const a = idx === 0 ? pointAt(routeA, routeA.length - d) : pointAt(routeA, d);
      const b = idx === 0 ? pointAt(routeB, routeB.length - d) : pointAt(routeB, d);
      const la = Math.abs((a.x - e.x) * Math.cos(e.psi) - (a.z - e.z) * Math.sin(e.psi)) + a.hw;
      const lb = Math.abs((b.x - e.x) * Math.cos(e.psi) - (b.z - e.z) * Math.sin(e.psi)) + b.hw;
      ok(la >= e.hw - 0.5 && lb >= e.hw - 0.5, `outer edges reach the shared road's edges at ${d} m (${la.toFixed(1)}, ${lb.toFixed(1)})`);
    }
  }
});

test('MUR a complete drive: start, through either route, the finish road and the finish run, stays on continuous drivable road', () => {
  const ground = newGroundSample();
  const pr = newProj();
  for (const branch of [routeA, routeB]) {
    const chain = [start, branch, finishRoad, finishRun];
    let prevY = NaN;
    let prevX = NaN;
    let prevZ = NaN;
    let steps = 0;
    for (const road of chain) {
      for (let s = 0; s <= road.length; s += 1.5) {
        const p = pointAt(road, s);
        ok(net.project(p.x, p.z, pr) && pr.excess < -1.5, `${branch.id}/${road.id} s=${s.toFixed(0)} off the road (${pr.excess.toFixed(2)})`);
        net.groundAt(p.x, p.z, ground);
        ok(Math.abs(ground.height - p.y) < 0.35, `${branch.id}/${road.id} s=${s.toFixed(0)} ground ${ground.height.toFixed(2)} vs road ${p.y.toFixed(2)}`);
        if (!Number.isNaN(prevY)) {
          ok(Math.abs(ground.height - prevY) < 0.35, `${branch.id}/${road.id} s=${s.toFixed(0)} height step ${(ground.height - prevY).toFixed(2)}`);
          ok(Math.hypot(p.x - prevX, p.z - prevZ) < 6, `${branch.id}/${road.id} s=${s.toFixed(0)} position jump`);
        }
        prevY = ground.height;
        prevX = p.x;
        prevZ = p.z;
        steps++;
      }
    }
    note(`    ${branch.id}: ${steps} samples from Start to Finish, ${(start.length + branch.length + finishRoad.length + finishRun.length).toFixed(0)} m`);
  }
});

test('MUR Route A and Route B stay apart between the fork and the merge; no road folds back onto itself', () => {
  let worst = Infinity;
  for (const p of routeA.pts) {
    if (p.s < 700 || p.s > routeA.length - 2300) continue;
    for (const q of routeB.pts) {
      if (q.s < 700 || q.s > routeB.length - 2300) continue;
      worst = Math.min(worst, Math.hypot(p.x - q.x, p.z - q.z) - (p.hw + q.hw + p.sh + q.sh));
    }
  }
  inBand('smallest clear gap between Route A and Route B corridors m', worst, 3, 1e9);
  for (const r of [routeA, routeB]) {
    let selfGap = Infinity;
    for (let i = 0; i < r.pts.length; i += 2) for (let j = i; j < r.pts.length; j += 2) {
      if (r.pts[j].s - r.pts[i].s < 150) continue;
      const p = r.pts[i];
      const q = r.pts[j];
      selfGap = Math.min(selfGap, Math.hypot(p.x - q.x, p.z - q.z) - (p.hw + q.hw + p.sh + q.sh));
    }
    inBand(`${r.id}: smallest gap between its own legs m`, selfGap, 3, 1e9);
  }
});

test('MUR bridges and tunnels: Route A has two tunnels, Route B has two bridges, as in the sketch', () => {
  ok(routeA.zones.length === 2 && routeA.zones.every((z) => z.kind === 'tunnel'), 'Route A: two tunnels');
  ok(routeB.zones.length === 2 && routeB.zones.every((z) => z.kind === 'bridge'), 'Route B: two bridges');
  ok(start.zones.length === 0 && finishRun.zones.length === 0, 'none elsewhere');
  for (const r of [routeA, routeB]) {
    for (const z of r.zones) {
      ok(z.s1 - z.s0 >= (z.kind === 'tunnel' ? 100 : 60), `${z.kind} ${z.s1 - z.s0} m`);
      for (let s = z.s0; s <= z.s1; s += 3) {
        const p = pointAt(r, s);
        ok(Math.abs(p.k) < 1 / 500, `${z.kind} ${z.s0}: radius under 500 m at s=${s}`);
      }
      note(`    ${r.id} ${z.kind} s ${z.s0}-${z.s1} (${(z.s1 - z.s0).toFixed(0)} m), road height ${pointAt(r, z.s0).y.toFixed(1)} m`);
    }
    for (const p of r.pts) {
      const inZ = r.zones.some((z) => p.s >= z.s0 - 1e-6 && p.s <= z.s1 + 1e-6);
      ok((p.zone !== 0) === inZ, `zone flag at ${r.id} s=${p.s}`);
    }
  }
});

test('MUR terrain: road level on the road, a river valley under every bridge, a hill over every tunnel', () => {
  let worstOnRoad = 0;
  for (const r of net.roads) {
    for (let i = 0; i < r.pts.length; i += 2) {
      const p = r.pts[i];
      if (p.zone !== 0) continue;
      for (const l of [-p.hw, 0, p.hw]) {
        const x = p.x + Math.cos(p.psi) * l;
        const z = p.z - Math.sin(p.psi) * l;
        worstOnRoad = Math.max(worstOnRoad, Math.abs(net.terrainHeight(x, z) - p.y));
      }
    }
  }
  inBand('largest gap between terrain and road surface on open road m', worstOnRoad, 0, 0.5);
  for (const z of routeB.zones) {
    for (let s = z.s0 + 4; s < z.s1 - 4; s += 6) {
      const p = pointAt(routeB, s);
      const t = net.terrainHeight(p.x, p.z);
      ok(p.y - t > 3.5, `bridge s=${s}: ground only ${p.y - t} m below the deck`);
    }
    const mid = pointAt(routeB, (z.s0 + z.s1) / 2);
    const rv = net.nearRiver(mid.x, mid.z);
    ok(!!rv && rv.d < 8, 'a river runs under the bridge');
    ok(rv !== null && mid.y - rv.bed > RIVER_BELOW_DECK - 6, `river bed ${rv ? mid.y - rv.bed : 0} m below the deck`);
  }
  for (const z of routeA.zones) {
    for (let s = z.s0 + 4; s < z.s1 - 4; s += 6) {
      const p = pointAt(routeA, s);
      const t = net.terrainHeight(p.x, p.z);
      ok(t - p.y > TUNNEL_HEIGHT + 1.5, `tunnel s=${s}: roof of hill only ${t - p.y} m above the road`);
    }
  }
});

test('MUR rivers: two rivers from one apex, always flowing downhill, beds never above the ground, the lift clears everything', () => {
  ok(net.rivers.length === 2, `rivers ${net.rivers.length}`);
  const a = net.rivers[0][0];
  const b = net.rivers[1][0];
  ok(Math.hypot(a.x - b.x, a.z - b.z) < 1, 'rivers share a source');
  for (const rv of net.rivers) {
    for (let i = 0; i < rv.length; i++) {
      ok(rv[i].bed <= net.terrainHeight(rv[i].x, rv[i].z) + 0.05, `bed above the ground at sample ${i}`);
    }
    for (let i = 12; i + 1 < rv.length; i++) ok(rv[i + 1].bed <= rv[i].bed + 0.5, `river flows uphill at sample ${i}`);
  }
  const L = net.lift;
  ok(L.towers.length >= 8, `towers ${L.towers.length}`);
  for (const t of L.towers) {
    ok(t.top - t.ground >= 12, `tower only ${t.top - t.ground} m tall`);
    ok(net.excessAt(t.x, t.z) > 0, 'tower outside the drivable area');
  }
  let clearest = Infinity;
  for (let k = 0; k <= 400; k++) {
    const t = k / 400;
    const x = L.x0 + (L.x1 - L.x0) * t;
    const z = L.z0 + (L.z1 - L.z0) * t;
    let y = 0;
    const pts = [{ x: L.x0, z: L.z0, y: L.y0 }, ...L.towers.map((q) => ({ x: q.x, z: q.z, y: q.top })), { x: L.x1, z: L.z1, y: L.y1 }];
    for (let i = 0; i + 1 < pts.length; i++) {
      const d0 = Math.hypot(pts[i].x - L.x0, pts[i].z - L.z0);
      const d1 = Math.hypot(pts[i + 1].x - L.x0, pts[i + 1].z - L.z0);
      const d = Math.hypot(x - L.x0, z - L.z0);
      if (d >= d0 - 1e-6 && d <= d1 + 1e-6) y = pts[i].y + (pts[i + 1].y - pts[i].y) * ((d - d0) / Math.max(1e-6, d1 - d0));
    }
    clearest = Math.min(clearest, y - net.terrainHeight(x, z));
  }
  inBand('smallest cable clearance over ground and road m', clearest, 8, 1e9);
});

/* ------------------------------------------------------------------------------------------ ground and collision */
test('MUR ground query: exact road height on the road, matches the road mesh samples, slope normal tilts with the grade', () => {
  const gs = newGroundSample();
  let worst = 0;
  for (const r of net.roads) for (let i = 0; i + 1 < r.pts.length; i += 3) {
    const a = r.pts[i];
    const b = r.pts[i + 1];
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    net.hintY = (a.y + b.y) / 2; // the player's level: picks the deck where a flyover crosses another road
    net.groundAt(mx, mz, gs);
    worst = Math.max(worst, Math.abs(gs.height - (a.y + b.y) / 2));
  }
  inBand('road height error m', worst, 0, 0.08);
  const p = pointAt(main, 300);
  net.groundAt(p.x, p.z, gs);
  ok(gs.surface.kind === 'wet' && gs.surface.grip === SURFACE_GRIP.wetAsphalt, 'wet asphalt');
  ok(Math.abs(Math.hypot(gs.nx, gs.ny, gs.nz) - 1) < 1e-6, 'unit normal');
  const along = -(gs.nx * Math.sin(p.psi) + gs.nz * Math.cos(p.psi)) / gs.ny;
  ok(Math.abs(along - p.g) < 0.01, `slope ${along} vs grade ${p.g}`);
});

test('MUR the car cannot leave the road: driving at every barrier at speed on every road keeps it inside the corridor', () => {
  const s = createState();
  const pr = newProj();
  let tested = 0;
  let hits = 0;
  let worst = -Infinity;
  for (const r of net.roads) {
    for (let i = 5; i + 5 < r.pts.length; i += 9) {
      const p = r.pts[i];
      for (const side of [-1, 1]) {
        // face outwards (left of the heading is +lateral) and floor it, with the wheel straight
        resetState(s, p.x, p.z, p.psi + (side * Math.PI) / 2);
        s.u = 30;
        for (let k = 0; k < 150; k++) {
          stepVehicle(s, { steer: 0, throttle: 1, brake: 0, handbrake: false }, DEFAULT_PARAMS, 1 / 60);
          if (net.collide(s)) hits++;
          net.project(s.x, s.z, pr);
          worst = Math.max(worst, pr.excess + CORRIDOR_CAR_RADIUS);
        }
        tested++;
      }
    }
  }
  note(`    ${tested} barrier impacts at 30 m/s, ${hits} collision steps`);
  ok(tested > 100, `tested ${tested}`);
  ok(hits >= tested, 'every run touched the barrier');
  inBand('furthest the car centre got past the allowed line m', worst, -1e9, 1e-6);
});

test('MUR barrier collision bounces: outward speed is reflected with the arena restitution, the car is put back on the line', () => {
  const p = pointAt(main, 1500);
  const s = createState();
  const lat0 = p.hw + p.sh - CORRIDOR_CAR_RADIUS + 0.2; // just past the allowed line
  resetState(s, p.x + Math.cos(p.psi) * lat0, p.z - Math.sin(p.psi) * lat0, p.psi); // near the left edge, heading along the road
  s.u = 20;
  s.w = -6; // drifting left (w is right-positive)
  const before = { x: s.x, z: s.z };
  void before;
  const hit = net.collide(s);
  ok(hit, 'hit');
  const pr = newProj();
  net.project(s.x, s.z, pr);
  inBand('lateral position after the hit m', Math.abs(pr.lat), 0, pr.limit - CORRIDOR_CAR_RADIUS + 1e-6);
  ok(s.w > -6 * BOUNCE - 0.5 || s.w > -2.5, `sideways speed reflected: w=${s.w}`);
  ok(s.u > 15, 'forward speed mostly kept');
});

test('MUR barriers hold at junction mouths too: the car can turn into a side road but not drive past its end', () => {
  const s = createState();
  const pr = newProj();
  for (const r of net.roads) {
    if (r.endOpen || net.roads.some((c) => c.parent?.road === r.id)) continue; // roads that fork onward are open by design
    const e = r.pts[r.pts.length - 1];
    resetState(s, e.x - Math.sin(e.psi) * 5, e.z - Math.cos(e.psi) * 5, e.psi);
    s.u = 25;
    for (let k = 0; k < 120; k++) {
      stepVehicle(s, { steer: 0, throttle: 1, brake: 0, handbrake: false }, DEFAULT_PARAMS, 1 / 60);
      net.collide(s);
    }
    net.project(s.x, s.z, pr);
    ok(pr.excess <= -CORRIDOR_CAR_RADIUS + 1e-3, `${r.id}: drove off the end (excess ${pr.excess})`);
    ok(Math.hypot(s.x - e.x, s.z - e.z) < (r.kind === 'pad' ? 20 : e.hw + 1.5), `${r.id}: stopped at the end wall`);
  }
});

/* ------------------------------------------------------------------------------------------ driving whole roads */
function drive(roadId: string, sFrom: number, sTo: number, maxSeconds: number): { done: boolean; hits: number; time: number; maxExcess: number; stuck: number; maxY: number; minSpeed: number } {
  const road = net.roadById(roadId);
  const game = new Game();
  const world: MapWorld = {
    spawn: { ...MURREE_SPAWN },
    ground: { sample: (x, z, out = newGroundSample()) => (net.groundAt(x, z, out), out) },
    collision: { bounds: { minX: net.minX, maxX: net.maxX, minZ: net.minZ, maxZ: net.maxZ }, resolveVehicle: (st) => net.collide(st) },
  };
  game.setWorld(world);
  const a = pointAt(road, sFrom);
  resetState(game.state, a.x, a.z, a.psi);
  game.state.u = 8;
  const pr = newProj();
  const inp: GameInput = { steer: 0, throttle: 0, brake: 0, handbrake: false, pausePressed: false, resetPressed: false } as GameInput;
  let s = sFrom;
  let t = 0;
  let stuck = 0;
  let maxExcess = -Infinity;
  let maxY = 0;
  let minSpeed = Infinity;
  const hits0 = game.wallHits;
  while (t < maxSeconds && s < sTo - 6) {
    // pure pursuit on the centreline, speed limited by upcoming curvature
    net.project(game.state.x, game.state.z, pr);
    if (pr.road === road.index) s = pr.s;
    const look = 7 + game.state.u * 0.45;
    const tp = pointAt(road, Math.min(road.length, s + look));
    const err = wrap(Math.atan2(tp.x - game.state.x, tp.z - game.state.z) - game.state.psi);
    inp.steer = Math.max(-1, Math.min(1, -err * 1.6));
    let kmax = 0;
    for (let d = 0; d <= 45; d += 9) kmax = Math.max(kmax, Math.abs(pointAt(road, Math.min(road.length, s + d)).k));
    const vt = Math.min(20, Math.sqrt(4.2 / Math.max(kmax, 1e-4)));
    const u = game.state.u;
    inp.throttle = u < vt ? 0.8 : 0;
    inp.brake = u > vt + 1.5 ? 0.7 : 0;
    game.update(1 / 60, inp);
    t += 1 / 60;
    net.project(game.state.x, game.state.z, pr);
    maxExcess = Math.max(maxExcess, pr.excess + CORRIDOR_CAR_RADIUS);
    const g = newGroundSample();
    net.groundAt(game.state.x, game.state.z, g);
    maxY = Math.max(maxY, g.height);
    minSpeed = Math.min(minSpeed, game.state.u);
    if (game.state.u < 1.0 && t > 3) stuck++;
  }
  return { done: s >= sTo - 6, hits: game.wallHits - hits0, time: t, maxExcess, stuck, maxY, minSpeed };
}

test('MUR driving the whole of Route B and Route A, start to finish, with the real vehicle model', () => {
  for (const id of ['route-b', 'route-a']) {
    const road = net.roadById(id);
    const r = drive(id, 8, road.length, 1100);
    note(`    ${id} ${road.length.toFixed(0)} m in ${r.time.toFixed(0)} s, wall hits ${r.hits}, max height ${r.maxY.toFixed(0)} m`);
    ok(r.done, `${id} did not finish (${r.time}s)`);
    ok(r.hits <= 12, `${id}: ${r.hits} wall hits`);
    ok(r.stuck < 120, `${id}: stuck for ${r.stuck} steps`);
    ok(r.maxExcess <= 1e-6, `${id}: left the corridor by ${r.maxExcess}`);
  }
});

test('MUR driving the start road and the finish run to their ends', () => {
  for (const id of ['start', 'finish-run']) {
    const road = net.roadById(id);
    const r = drive(id, id === 'start' ? 2 : 6, road.length, 120);
    note(`    ${id}: ${road.length.toFixed(0)} m, ${r.time.toFixed(0)} s, hits ${r.hits}`);
    ok(r.done, `${id} not finished`);
    ok(r.maxExcess <= 1e-6, `${id}: left the corridor`);
  }
});

test('MUR the car can drive from the main road into a side road and back (junctions are open both ways)', () => {
  const pr = newProj();
  for (const r of net.roads) {
    if (!r.parent || r.parent.side === 0) continue;
    // points along the first 25 m of the side road must all be inside the drivable corridor
    for (let s = 0; s < 25; s += 2) {
      const p = pointAt(r, s);
      ok(net.project(p.x, p.z, pr) && pr.excess < -3, `${r.id} s=${s} not inside (${pr.excess})`);
    }
    // and the junction mouth: the parent's edge at the junction is open to the side road
    const par = net.roadById(r.parent.road);
    const j = pointAt(par, r.parent.s);
    const edge = j.hw + j.sh - 0.5;
    const x = j.x + r.parent.side * Math.cos(j.psi) * edge;
    const z = j.z - r.parent.side * Math.sin(j.psi) * edge;
    ok(net.inside(x, z, 0), `${r.id}: parent edge at its junction`);
  }
});

/* ------------------------------------------------------------------------------------------------- environment */
test('MUR trees: deterministic, tier-scaled, never on the road, in a building, or on the viewpoint', () => {
  const pr = newProj();
  const p = pointAt(routeA, 6000);
  const x0 = Math.floor(p.x / 96) * 96;
  const z0 = Math.floor(p.z / 96) * 96;
  const lo = net.trees(x0, z0, 96, 9);
  const hi = net.trees(x0, z0, 96, 5.5);
  const again = net.trees(x0, z0, 96, 9);
  ok(JSON.stringify(lo) === JSON.stringify(again), 'deterministic');
  ok(hi.length > lo.length * 1.4, `density scales with the tier: ${lo.length} low, ${hi.length} high`);
  note(`    forest chunk: ${lo.length} trees low, ${hi.length} high`);
  for (const t of hi) {
    net.project(t.x, t.z, pr);
    ok(pr.excess > 3, `tree ${pr.excess} m from the corridor`);
    ok(Math.abs(t.y - net.terrainHeight(t.x, t.z)) < 1e-9, 'tree on the ground');
    ok(!net.nearBuilding(t.x, t.z, 0), 'not inside a building');
  }
  const pad = net.padCentre;
  const around = net.trees(Math.floor(pad.x / 96) * 96, Math.floor(pad.z / 96) * 96, 96, 5.5);
  ok(around.every((t) => Math.hypot(t.x - pad.x, t.z - pad.z) >= 70), 'viewpoint stays open');
});

test('MUR town buildings: along the start of the route, clear of every corridor, heights vary', () => {
  ok(net.lots.length > 100, `lots ${net.lots.length}`);
  const floors = new Set(net.lots.map((l) => l.floors));
  ok(floors.size >= 3, 'varied heights');
  const sides = new Set(net.lots.filter((l) => l.roadId === 'start').map((l) => l.side));
  ok(sides.size === 2, 'both sides');
  for (const l of net.lots) {
    const f = [Math.sin(l.psi), Math.cos(l.psi)];
    const a = [Math.cos(l.psi), -Math.sin(l.psi)];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = l.x + a[0] * u * l.w / 2 + f[0] * v * l.d / 2;
      const z = l.z + a[1] * u * l.w / 2 + f[1] * v * l.d / 2;
      ok(net.excessAt(x, z) >= 0.2 - 1e-9, `${l.roadId} lot corner inside a road corridor`);
    }
  }
  // buildings follow the hillside: frontage heights are the road heights, which differ along the street
  const ys = net.lots.filter((l) => l.roadId === 'start' || l.roadId === 'route-b').map((l) => l.y);
  inBand('height range of frontages m', Math.max(...ys) - Math.min(...ys), 3, 60);
  ok(net.houses.length >= 20, 'hillside houses');
});

test('MUR modular buildings: every building is made of kit parts and no two neighbours match', () => {
  let pairs = 0;
  const kinds = new Set<string>();
  const walls = new Set<number>();
  const floors = new Set<number>();
  const prevBy = new Map<string, Lot>();
  for (const l of net.lots) {
    const p = l.plan;
    ok(p.bays >= 2 && p.ground.length === p.bays && p.upper.length === p.floors - 1, 'plan shape');
    ok(p.upper.every((row) => row.length === p.bays), 'rows');
    for (const part of [...p.ground, ...p.upper.flat()]) kinds.add(part);
    walls.add(p.wall);
    floors.add(p.floors);
    ok(l.floors === p.floors && l.wallColour === p.wall, 'lot mirrors its plan');
    const k = `${l.roadId}/${l.side}`;
    const prev = prevBy.get(k);
    if (prev) {
      pairs++;
      ok(distinctNeighbours(prev.plan, l.plan), `neighbours on ${k} match (${prev.plan.floors}/${l.plan.floors} floors)`);
      ok(prev.plan.wall !== p.wall, 'wall colour differs');
    }
    prevBy.set(k, l);
  }
  note(`    ${net.lots.length} buildings, ${pairs} neighbour pairs checked, ${walls.size} wall colours, floors ${[...floors].sort().join(',')}`);
  for (const k of ['shop', 'door', 'window', 'balcony']) ok(kinds.has(k), `part kind ${k} used`);
  ok(walls.size >= 8 && floors.size >= 4, 'mixed colours and heights');
});

test('MUR bounce light: the street lights up low walls, and a wall picks up the colour of the building across from it', () => {
  const wall: [number, number, number] = [1, 0, 0];
  const low = bounceTint(wall, 1, null, 0);
  const high = bounceTint(wall, 20, null, 0);
  ok(low[0] > high[0] * 3 && low[0] > 0.05, `low ${low[0]} high ${high[0]}`);
  const up = bounceTint([0, 1, 0], 1, null, 0);
  const down = bounceTint([0, -1, 0], 1, null, 0);
  ok(up[0] === 0 && down[0] > low[0], 'roofs get nothing, undersides get the most');
  const red = bounceTint(wall, 10, 0xc83030, 8);
  const none = bounceTint(wall, 10, null, 0);
  ok(red[0] > none[0] * 1.5 && red[0] > red[2] * 3, 'a red opposite wall adds red');
  const far = bounceTint(wall, 10, 0xc83030, 30);
  ok(far[0] < red[0] && far[0] > none[0], 'less when far');
  for (const v of [...low, ...red]) ok(v >= 0 && v < 0.6, `bounded ${v}`);
});

test('MUR signs, boulders and the tower are on the ground beside the road, never in the corridor', () => {
  ok(net.signs.length >= 3, `signs ${net.signs.length}`);
  ok(net.signs.some((s) => s.kind === 'speed'), 'speed signs');
  for (const s of net.signs) ok(net.excessAt(s.x, s.z) > -0.01, 'sign outside the drivable area');
  ok(net.boulders.length >= 40, `boulders ${net.boulders.length}`);
  for (const b of net.boulders) ok(net.excessAt(b.x, b.z) >= 1.5 - 1e-9, 'boulder clear of the road');
});

test('MUR surface grip numbers are defined for the new surfaces and ordered sensibly', () => {
  ok(SURFACE_GRIP.wetAsphalt < 1 && SURFACE_GRIP.wetAsphalt > SURFACE_GRIP.shoulder && SURFACE_GRIP.shoulder > SURFACE_GRIP.grass, 'order');
});

/* ------------------------------------------------------------------------------------------------ Route C and flyovers */
const routeC = net.roadById('route-c');
const flyZones = routeC.zones.filter((z) => z.kind === 'flyover');

test('MUR Route C: a separate third route from the start road to the finish road, about 29 km, narrower and bendier than A and B', () => {
  ok(routeC.parent?.road === 'start' && routeC.parent.side !== 0 && Math.abs(routeC.parent.s - C_START_S) < 1e-6, 'leaves the start road through a side junction');
  const p0 = routeC.pts[0];
  const sp = pointAt(start, C_START_S);
  ok(Math.hypot(p0.x - sp.x, p0.z - sp.z) <= sp.hw + 0.6 && Math.hypot(p0.x - sp.x, p0.z - sp.z) >= sp.hw - 0.6, 'starts at the edge of the start road');
  const e = routeC.pts[routeC.pts.length - 1];
  const j = pointAt(finishRoad, C_JOIN_S);
  ok(Math.hypot(e.x - j.x, e.z - j.z) <= j.hw + 1, `ends on the finish road (${Math.hypot(e.x - j.x, e.z - j.z).toFixed(1)} m from its centre line)`);
  ok(Math.abs(e.y - j.y) < 0.05, `joins at the finish road's height (${e.y.toFixed(2)} vs ${j.y.toFixed(2)})`);
  ok(routeC.endOpen, 'open end');
  inBand('Route C length m', routeC.length, 27000, 31000);
  note(`    A journey ${(start.length + routeA.length + finishRoad.length + finishRun.length).toFixed(0)} m, B journey ${(start.length + routeB.length + finishRoad.length + finishRun.length).toFixed(0)} m, C journey ${(C_START_S + routeC.length + (finishRoad.length - C_JOIN_S) + finishRun.length).toFixed(0)} m, unique network ${net.totalLength().toFixed(0)} m`);
  let maxG = 0;
  let maxK = 0;
  let prevPsi = routeC.pts[0].psi;
  for (const p of routeC.pts) {
    maxG = Math.max(maxG, Math.abs(p.g));
    maxK = Math.max(maxK, Math.abs(p.k));
    ok(Math.abs(wrap(p.psi - prevPsi)) < 0.1, 'no kinks');
    prevPsi = p.psi;
  }
  ok(maxG <= 0.06, `grade ${maxG.toFixed(3)}`);
  ok(1 / maxK >= 60, `radius ${(1 / maxK).toFixed(0)} m`);
  ok(routeC.pts[400].hw * 2 < routeA.pts[400].hw * 2, 'narrower than Route A');
  const tight = (r: Road): number => r.pts.filter((p) => Math.abs(p.k) > 1 / 200).length / r.pts.length;
  ok(tight(routeC) > tight(routeB), `more bends than Route B (${tight(routeC).toFixed(3)} vs ${tight(routeB).toFixed(3)})`);
  for (let i = 1; i < routeC.pts.length; i++) {
    const a = routeC.pts[i - 1];
    const b = routeC.pts[i];
    ok(Math.abs(b.y - a.y) < 0.2, 'continuous height');
  }
});

test('MUR flyovers: Route C passes over Routes A and B at every crossing, with clearance, level decks and gentle ramps', () => {
  ok(flyZones.length === 3, `flyovers ${flyZones.length}`);
  const under = new Set<string>();
  for (const p of routeC.pts) {
    for (const r of [routeA, routeB, start, finishRoad]) {
      const pr = newProj();
      // nearest point of the other road: brute force in a window around the same place
      for (let i = 0; i < r.pts.length; i += 1) {
        const q = r.pts[i];
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < p.hw + p.sh + q.hw + q.sh + 2) {
          if (r === start || r === finishRoad) {
            if (p.s > 100 && p.s < routeC.length - 100) ok(false, `Route C meets ${r.id} away from its ends at s=${p.s.toFixed(0)}`);
            continue;
          }
          ok(p.zone === 3, `Route C crosses ${r.id} at s=${p.s.toFixed(0)} without being on a flyover`);
          ok(p.y - q.y >= FLYOVER_CLEARANCE, `clearance ${(p.y - q.y).toFixed(1)} m over ${r.id}`);
          ok(q.zone !== 2, 'never over a tunnel');
          under.add(r.id);
        }
      }
      void pr;
    }
  }
  ok(under.has('route-a') && under.has('route-b'), 'crosses both A and B');
  let maxG = 0;
  for (const z of flyZones) {
    ok(z.s1 - z.s0 >= 90 && z.s1 - z.s0 <= 400, `deck length ${z.s1 - z.s0} m`);
    for (const p of routeC.pts) if (p.s >= z.s0 - 700 && p.s <= z.s1 + 700) maxG = Math.max(maxG, Math.abs(p.g));
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of routeC.pts) if (p.s >= z.s0 && p.s <= z.s1) { lo = Math.min(lo, p.g); hi = Math.max(hi, p.g); }
    ok(hi - lo < 0.02, `deck is level (grade ${lo.toFixed(3)}..${hi.toFixed(3)})`);
  }
  ok(maxG <= 0.06, `ramp grade ${maxG.toFixed(3)}`);
});

/** Drive a kinematic car along a road (either way, with a lateral offset) through the real corridor and ground code. */
function driveRoad(r: Road, reverse: boolean, lateral: number, s0 = 0, s1 = r.length): { maxJump: number; worstErr: number; moved: number } {
  const st = createState();
  const gs = newGroundSample();
  net.hintY = NaN;
  let prevH = NaN;
  let maxJump = 0;
  let worstErr = 0;
  let moved = 0;
  const n = Math.floor((s1 - s0) / 2);
  for (let k = 0; k <= n; k++) {
    const s = reverse ? s1 - k * 2 : s0 + k * 2;
    const p = pointAt(r, s);
    st.x = p.x + Math.cos(p.psi) * lateral;
    st.z = p.z - Math.sin(p.psi) * lateral;
    st.psi = reverse ? p.psi + Math.PI : p.psi;
    if (k === 0) net.hintY = p.y;
    const bx = st.x;
    const bz = st.z;
    net.collide(st);
    moved = Math.max(moved, Math.hypot(st.x - bx, st.z - bz));
    net.groundAt(st.x, st.z, gs);
    worstErr = Math.max(worstErr, Math.abs(gs.height - p.y));
    if (prevH === prevH) maxJump = Math.max(maxJump, Math.abs(gs.height - prevH));
    prevH = gs.height;
  }
  return { maxJump, worstErr, moved };
}

test('MUR flyovers: driving over each flyover both ways keeps the car on the deck, with no height jumps and no invisible walls', () => {
  for (const z of flyZones) for (const reverse of [false, true]) for (const lat of [0, -5, 5]) {
    const res = driveRoad(routeC, reverse, lat, Math.max(0, z.s0 - 500), Math.min(routeC.length, z.s1 + 500));
    ok(res.worstErr < 0.2, `on the deck (err ${res.worstErr.toFixed(2)} m, ${reverse ? 'reverse' : 'forward'}, lat ${lat})`);
    ok(res.maxJump < 0.3, `no height jump (${res.maxJump.toFixed(2)})`);
    ok(res.moved < 0.01, `no wall inside the corridor (${res.moved.toFixed(3)})`);
  }
  note(`    flyover decks: ${flyZones.map((z) => `${z.s0}-${z.s1} m`).join(', ')}`);
});

test('MUR flyovers: the roads underneath stay drivable and never snap to the deck above, in both directions', () => {
  let checked = 0;
  for (const r of [routeA, routeB]) {
    for (const z of flyZones) {
      // the crossed road: where it lies under this deck
      const mid = pointAt(routeC, (z.s0 + z.s1) / 2);
      let best = Infinity;
      let at = 0;
      for (const q of r.pts) {
        const d = Math.hypot(q.x - mid.x, q.z - mid.z);
        if (d < best) { best = d; at = q.s; }
      }
      if (best > 200) continue;
      checked++;
      for (const reverse of [false, true]) for (const lat of [0, -6, 6]) {
        const res = driveRoad(r, reverse, lat, Math.max(0, at - 400), Math.min(r.length, at + 400));
        ok(res.worstErr < 0.2, `${r.id} under the flyover: ground is the road (err ${res.worstErr.toFixed(2)})`);
        ok(res.moved < 0.01, `${r.id}: no invisible wall under the deck (${res.moved.toFixed(3)})`);
      }
    }
  }
  ok(checked >= 3, `crossed roads checked ${checked}`);
  ok(LAYER_SEPARATION < FLYOVER_CLEARANCE, 'layers separate cleanly');
});

test('MUR flyovers: the terrain under a deck follows the road below, not the deck', () => {
  for (const z of flyZones) {
    const m = pointAt(routeC, (z.s0 + z.s1) / 2);
    const h = net.terrainHeight(m.x, m.z);
    ok(h < m.y - 4, `ground ${h.toFixed(1)} well below the deck ${m.y.toFixed(1)}`);
  }
});

test('MUR flyovers: no cliff beside the deck where the embankment meets the ground under it (slope stays gentle, roads below keep their own height)', () => {
  for (const z of flyZones) for (const lat of [14, 22, 34]) for (const [from, to] of [[z.s0 - 60, z.s0 + 120], [z.s1 - 120, z.s1 + 60]]) {
    let prev = NaN;
    let worst = 0;
    for (let s = from; s <= to; s += 3) {
      const p = pointAt(routeC, Math.max(0, Math.min(routeC.length, s)));
      const qx = p.x + Math.cos(p.psi) * lat;
      const qz = p.z - Math.sin(p.psi) * lat;
      const h = net.terrainHeight(qx, qz);
      // beside the crossed road its own embankment is what shapes the ground; only the deck's own end is judged here
      const nearOther = [routeA, routeB].some((r) => r.pts.some((q, i) => i % 3 === 0 && Math.hypot(q.x - qx, q.z - qz) < 45));
      if (prev === prev && !nearOther) worst = Math.max(worst, Math.abs(h - prev) / 3);
      prev = h;
    }
    ok(worst < 0.55, `terrain slope along the deck edge (lateral ${lat} m) ${worst.toFixed(2)}`);
  }
});

test('MUR Route C is driven start to finish: the whole route stays in the corridor and reaches the finish road', () => {
  const res = driveRoad(routeC, false, 0);
  ok(res.worstErr < 0.2 && res.moved < 0.01 && res.maxJump < 0.3, `full drive ok (err ${res.worstErr.toFixed(2)}, moved ${res.moved.toFixed(3)}, jump ${res.maxJump.toFixed(2)})`);
  const e = routeC.pts[routeC.pts.length - 1];
  const pr = newProj();
  net.hintY = e.y;
  net.project(e.x, e.z, pr, net.hintY);
  ok(net.roads[pr.road].id === 'route-c' || net.roads[pr.road].id === 'finish-road', 'the end lies on the road network');
  const back = driveRoad(routeC, true, 0);
  ok(back.worstErr < 0.2 && back.moved < 0.01, 'and the same in reverse');
});

void run();
