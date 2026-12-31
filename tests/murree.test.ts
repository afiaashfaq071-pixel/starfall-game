import { bounceTint } from '../src/game/bounce-light';
import { distinctNeighbours } from '../src/game/building-kit';
import { Game, type GameInput } from '../src/game/game';
import { BOUNCE } from '../src/game/arena';
import {
  BRIDGE_DEPTH,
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
import { newGroundSample, type MapWorld } from '../src/maps/world';
import { createState, resetState, stepVehicle } from '../src/game/vehicle';
import { DEFAULT_PARAMS } from '../src/game/params';
import { inBand, note, ok, run, test } from './harness';

const net = murreeNetwork();
const main = net.roads[0];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/* ------------------------------------------------------------------------------------------------ road system */
test('MUR the network has the four areas, eight roads, and is deterministic', () => {
  ok(net.roads.length === 8, `roads ${net.roads.length}`);
  const areas = new Set(net.roads.flatMap((r) => r.pts.map((p) => p.area)));
  ok(['approach', 'town', 'forest', 'viewpoint'].every((a) => areas.has(a as never)), [...areas].join());
  ok(murreeNetwork() === net, 'cached');
  note(`    total centreline ${net.totalLength().toFixed(0)} m, main road ${main.length.toFixed(0)} m`);
  ok(net.totalLength() > 4000, 'at least 4 km of road');
});

test('MUR roads are connected: every side road starts on its parent at the parent height', () => {
  for (const r of net.roads) {
    if (!r.parent) continue;
    const par = net.roadById(r.parent.road);
    const a = pointAt(par, r.parent.s);
    const f = r.pts[0];
    ok(Math.abs(f.y - a.y) < 0.01, `${r.id}: height step ${f.y - a.y}`);
    const d = Math.hypot(f.x - a.x, f.z - a.z);
    const want = r.parent.side === 0 ? 0 : a.hw + 0.05;
    ok(Math.abs(d - want) < 0.05, `${r.id}: start ${d} from parent centre, want ${want}`);
  }
  const vr = net.roadById('view-road');
  const end = main.pts[main.pts.length - 1];
  ok(Math.hypot(vr.pts[0].x - end.x, vr.pts[0].z - end.z) < 1e-6, 'view road continues from main');
  ok(main.endOpen && vr.endOpen, 'open ends have no end barrier');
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
      ok(ds > 2.4 && ds <= 3.001, `${r.id}[${i}] step ${ds}`);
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
  let up = 0;
  let down = 0;
  for (const r of net.roads) {
    for (let i = 1; i < r.pts.length; i++) {
      const dy = r.pts[i].y - r.pts[i - 1].y;
      const ds = r.pts[i].s - r.pts[i - 1].s;
      maxG = Math.max(maxG, Math.abs(dy / ds));
      maxStep = Math.max(maxStep, Math.abs(dy));
      if (r.id === 'main') {
        if (dy > 0) up += dy;
        else down -= dy;
      }
      ok(Math.abs(r.pts[i].g - r.pts[i - 1].g) < 0.01, `${r.id}[${i}] grade jump`);
    }
  }
  inBand('steepest grade', maxG, 0, MAX_GRADE);
  inBand('largest height step per sample m', maxStep, 0, 0.3);
  inBand('main road total climb m', up, 80, 400);
  inBand('main road total descent m', down, 5, 200);
  note(`    main road: ${up.toFixed(0)} m up, ${down.toFixed(0)} m down, top at ${Math.max(...main.pts.map((p) => p.y)).toFixed(0)} m`);
});

test('MUR widths vary by area but are never below a two-lane road', () => {
  const widths = new Set<number>();
  for (const r of net.roads) for (const p of r.pts) {
    ok(p.hw * 2 >= 8, `${r.id} width ${p.hw * 2}`);
    widths.add(Math.round(p.hw * 4) / 2);
  }
  ok(widths.size >= 4, `widths ${[...widths].join()}`);
  const town = pointAt(main, 1400);
  const appr = main.pts[10];
  ok(town.hw < appr.hw, 'the town street is narrower than the approach road');
});

test('MUR roads never overlap or run alongside each other except at junctions', () => {
  let worst = Infinity;
  for (const a of net.roads) {
    for (const b of net.roads) {
      if (b.index <= a.index) continue;
      const related = a.parent?.road === b.id || b.parent?.road === a.id || (a.parent?.road === b.parent?.road && a.parent?.s === b.parent?.s);
      for (const p of a.pts) for (const q of b.pts) {
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        const need = p.hw + q.hw + p.sh + q.sh;
        if (related) {
          const nearJunction = (r: Road, s: number): boolean => !!r.parent && Math.abs(s - 0) < 40;
          if (d < need && !(nearJunction(a, p.s) || nearJunction(b, q.s))) {
            // sibling and parent roads may only touch within 40 m of the shared junction
            const par = a.parent?.road === b.id ? b : b.parent?.road === a.id ? a : null;
            if (par) {
              const child = par === a ? b : a;
              const js = child.parent?.s ?? 0;
              const sp = par === a ? p.s : q.s;
              ok(Math.abs(sp - js) < 40, `${a.id}/${b.id} overlap away from the junction at s=${sp}`);
            }
          }
          continue;
        }
        worst = Math.min(worst, d - need);
      }
    }
  }
  inBand('smallest clear gap between unrelated road corridors m', worst, 3, 1e9);
  // main road against itself (hairpin legs)
  let selfGap = Infinity;
  for (let i = 0; i < main.pts.length; i += 2) for (let j = i; j < main.pts.length; j += 2) {
    if (main.pts[j].s - main.pts[i].s < 150) continue;
    const p = main.pts[i];
    const q = main.pts[j];
    selfGap = Math.min(selfGap, Math.hypot(p.x - q.x, p.z - q.z) - (p.hw + q.hw + p.sh + q.sh));
  }
  inBand('smallest gap between hairpin legs m', selfGap, 3, 1e9);
});

test('MUR bridges and tunnels: at least three bridges and two tunnels on straight road with a normal grade', () => {
  const bridges = main.zones.filter((z) => z.kind === 'bridge');
  const tunnels = main.zones.filter((z) => z.kind === 'tunnel');
  ok(bridges.length >= 3, `bridges ${bridges.length}`);
  ok(tunnels.length >= 2, `tunnels ${tunnels.length}`);
  for (const z of main.zones) {
    ok(z.s1 - z.s0 >= (z.kind === 'tunnel' ? 100 : 60), `${z.kind} ${z.s1 - z.s0} m`);
    for (let s = z.s0 - 4; s <= z.s1 + 4; s += 3) {
      const p = pointAt(main, s);
      ok(Math.abs(p.k) < 1e-6, `${z.kind} ${z.s0}: curved at s=${s}`);
      ok(p.area !== 'town', 'not in town');
    }
    note(`    ${z.kind} s ${z.s0}-${z.s1} (${(z.s1 - z.s0).toFixed(0)} m), road height ${pointAt(main, z.s0).y.toFixed(1)} m`);
  }
  for (const p of main.pts) {
    const inZ = main.zones.some((z) => p.s >= z.s0 - 1e-6 && p.s <= z.s1 + 1e-6);
    ok((p.zone !== 0) === inZ, `zone flag at s=${p.s}`);
  }
});

test('MUR terrain: road level on the road, a gully under every bridge, a hill over every tunnel', () => {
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
  for (const z of main.zones) {
    for (let s = z.s0 + 4; s < z.s1 - 4; s += 6) {
      const p = pointAt(main, s);
      const t = net.terrainHeight(p.x, p.z);
      if (z.kind === 'bridge') ok(p.y - t > BRIDGE_DEPTH - 1, `bridge s=${s}: ground only ${p.y - t} m below the deck`);
      else ok(t - p.y > TUNNEL_HEIGHT + 1.5, `tunnel s=${s}: roof of hill only ${t - p.y} m above the road`);
    }
  }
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
  const p = pointAt(main, 100);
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
    if (r.endOpen) continue;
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

test('MUR driving the whole main road, start to the viewpoint, with the real vehicle model', () => {
  const r = drive('main', 8, main.length, 400);
  note(`    main road ${main.length.toFixed(0)} m in ${r.time.toFixed(0)} s, wall hits ${r.hits}, max height ${r.maxY.toFixed(0)} m`);
  ok(r.done, `did not finish (${r.time}s)`);
  ok(r.hits <= 12, `${r.hits} wall hits`);
  ok(r.stuck < 120, `stuck for ${r.stuck} steps`);
  ok(r.maxExcess <= 1e-6, `left the corridor by ${r.maxExcess}`);
});

test('MUR driving each side road and the viewpoint road to their ends', () => {
  for (const id of ['church-left', 'church-right', 'hotel-lane', 'layby', 'logging-track', 'view-road']) {
    const road = net.roadById(id);
    const r = drive(id, 12, road.length, 120);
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
  const p = pointAt(main, 1900);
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

test('MUR town buildings: terraced both sides of Mall Road, clear of every corridor, heights vary', () => {
  ok(net.lots.length > 100, `lots ${net.lots.length}`);
  const floors = new Set(net.lots.map((l) => l.floors));
  ok(floors.size >= 3, 'varied heights');
  const sides = new Set(net.lots.filter((l) => l.roadId === 'main').map((l) => l.side));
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
  const ys = net.lots.filter((l) => l.roadId === 'main').map((l) => l.y);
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
  ok(net.signs.length >= 15, `signs ${net.signs.length}`);
  ok(net.signs.some((s) => s.kind === 'hairpin') && net.signs.some((s) => s.kind === 'chevron-left') && net.signs.some((s) => s.kind === 'chevron-right') && net.signs.some((s) => s.kind === 'speed'), 'sign kinds');
  for (const s of net.signs) ok(net.excessAt(s.x, s.z) > -0.01, 'sign outside the drivable area');
  ok(net.boulders.length >= 40, `boulders ${net.boulders.length}`);
  for (const b of net.boulders) ok(net.excessAt(b.x, b.z) >= 1.5 - 1e-9, 'boulder clear of the road');
});

test('MUR surface grip numbers are defined for the new surfaces and ordered sensibly', () => {
  ok(SURFACE_GRIP.wetAsphalt < 1 && SURFACE_GRIP.wetAsphalt > SURFACE_GRIP.shoulder && SURFACE_GRIP.shoulder > SURFACE_GRIP.grass, 'order');
});

void run();
