import { Effects, SkidBuffer, SmokePool, LOW_EFFECTS, skidIndices } from '../src/game/effects';
import { Game, type GameInput } from '../src/game/game';
import { DEFAULT_PARAMS } from '../src/game/params';
import { createState } from '../src/game/vehicle';
import { inBand, note, ok, run, test } from './harness';

const DT = 1 / 60;
const gi = (steer: number, thr: number, hb: boolean): GameInput => ({ steer, throttle: thr, brake: 0, handbrake: hb, resetPressed: false, pausePressed: false });

test('smoke pool never exceeds its cap and never reallocates', () => {
  const pool = new SmokePool(LOW_EFFECTS.smokeMax);
  const refs = [pool.x, pool.y, pool.z, pool.life, pool.age, pool.size];
  const lens = refs.map((a) => a.length);
  let peak = 0;
  for (let i = 0; i < 1_000_000; i++) {
    pool.spawn(i % 50, i % 30, 1, 1, 1, 0.5 + (i % 7) * 0.1);
    if (i % 3 === 0) pool.update(DT);
    if (i % 5000 === 0) peak = Math.max(peak, pool.alive());
  }
  ok(peak <= LOW_EFFECTS.smokeMax && pool.alive() <= LOW_EFFECTS.smokeMax, 'alive particles stay at or under the cap');
  ok(refs.every((a, i) => a.length === lens[i]), 'array sizes unchanged');
  ok(pool.x === refs[0] && pool.life === refs[3], 'same arrays after one million spawns');
  note(`    peak alive ${peak} of ${pool.max}`);
});
test('smoke pool reuses the oldest slot and particles expire', () => {
  const pool = new SmokePool(4);
  for (let i = 0; i < 6; i++) pool.spawn(i, 0, 0, 0, 1, 1);
  ok(pool.x[0] === 4 && pool.x[1] === 5 && pool.x[2] === 2 && pool.x[3] === 3, 'oldest two slots were overwritten');
  for (let i = 0; i < 70; i++) pool.update(DT);
  ok(pool.alive() === 0, 'all expired after their life');
});
test('skid ring buffer wraps, keeps its size and bumps the version', () => {
  const sk = new SkidBuffer(LOW_EFFECTS.skidQuads);
  const arr = sk.positions;
  const v0 = sk.version;
  for (let i = 0; i < 3 * LOW_EFFECTS.skidQuads; i++) sk.addSegment(i * 0.4, 0, i * 0.4 + 0.4, 0.1, 0.14);
  ok(sk.count === LOW_EFFECTS.skidQuads, 'count capped');
  ok(sk.positions === arr && arr.length === LOW_EFFECTS.skidQuads * 12, 'same buffer, no growth');
  ok(sk.version === v0 + 3 * LOW_EFFECTS.skidQuads, 'version increments per segment');
  let finite = true;
  for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) finite = false;
  ok(finite, 'all values finite');
  const v1 = sk.version;
  sk.addSegment(5, 5, 5, 5, 0.14);
  ok(sk.version === v1, 'zero-length segment ignored');
});
test('REGRESSION skid quads face up for every segment direction (they were culled when wound downwards)', () => {
  const sk = new SkidBuffer(64);
  const idx = skidIndices(64);
  const dirs = 64;
  for (let i = 0; i < dirs; i++) {
    const a = (i / dirs) * Math.PI * 2;
    sk.addSegment(10, -5, 10 + Math.cos(a) * 0.4, -5 + Math.sin(a) * 0.4, 0.14);
  }
  let down = 0;
  const P = sk.positions;
  for (let t = 0; t < dirs * 6; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const ny = uz * vx - ux * vz; // y component of (b - a) x (c - a)
    if (!(ny > 0)) down++;
  }
  ok(down === 0, `${down} of ${dirs * 2} triangles face downward`);
  ok(idx.length === 64 * 6 && Math.max(...idx) === 64 * 4 - 1, 'indices cover exactly the preallocated quads');
});
test('straight driving makes no smoke and no skid marks', () => {
  const g = new Game();
  for (let i = 0; i < 60 * 4; i++) g.update(DT, gi(0, 1, false));
  ok(g.effects.smoke.alive() === 0 && g.effects.skid.count === 0, 'none expected');
});
test('a handbrake drift makes smoke and skid marks; they stay in the pools', () => {
  const g = new Game();
  for (let i = 0; i < 150; i++) g.update(DT, gi(0, 1, false));
  let maxAlive = 0;
  for (let i = 0; i < 21; i++) g.update(DT, gi(1, 0.6, true));
  for (let i = 0; i < 120; i++) {
    g.update(DT, gi(1, 0.6, false));
    maxAlive = Math.max(maxAlive, g.effects.smoke.alive());
  }
  note(`    peak smoke ${maxAlive}/${g.effects.smoke.max}, skid quads ${g.effects.skid.count}/${g.effects.skid.maxQuads}`);
  ok(maxAlive > 0 && g.effects.skid.count > 0, 'effects appeared');
  ok(maxAlive <= g.effects.smoke.max, 'pool cap respected');
});
test('skid marks are not joined across gaps', () => {
  const fx = new Effects();
  const s = createState();
  const p = { ...DEFAULT_PARAMS };
  s.u = 15;
  s.w = -6; // sliding
  for (let i = 0; i < 40; i++) {
    s.x += 0.25;
    fx.update(DT, s, p, false);
  }
  s.w = 0; // grip again, car jumps far (a reset-like move)
  for (let i = 0; i < 10; i++) fx.update(DT, s, p, false);
  s.x += 60;
  s.w = -6;
  for (let i = 0; i < 40; i++) {
    s.x += 0.25;
    fx.update(DT, s, p, false);
  }
  const a = fx.skid.positions;
  let longest = 0;
  for (let q = 0; q < fx.skid.count; q++) longest = Math.max(longest, Math.hypot(a[q * 12 + 6] - a[q * 12], a[q * 12 + 8] - a[q * 12 + 2]));
  inBand('longest single skid quad (m)', longest, 0, 1.2);
  ok(fx.skid.count > 4, 'segments created');
});
test('disabled effects spawn nothing; clear empties the pools', () => {
  const g = new Game();
  g.effects.enabled = false;
  for (let i = 0; i < 150; i++) g.update(DT, gi(0, 1, false));
  for (let i = 0; i < 60; i++) g.update(DT, gi(1, 0.6, true));
  ok(g.effects.smoke.alive() === 0 && g.effects.skid.count === 0, 'nothing when off');
  g.effects.enabled = true;
  for (let i = 0; i < 60; i++) g.update(DT, gi(1, 0.6, true));
  ok(g.effects.skid.count > 0 || g.effects.smoke.alive() > 0, 'effects return when switched on');
  g.update(DT, { ...gi(0, 0, false), resetPressed: true });
  ok(g.effects.smoke.alive() === 0 && g.effects.skid.count === 0, 'reset clears effects');
});
test('random states never produce non-finite effect data', () => {
  let seed = 3;
  const rnd = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const fx = new Effects();
  const s = createState();
  for (let i = 0; i < 100000; i++) {
    s.x = (rnd() - 0.5) * 200;
    s.z = (rnd() - 0.5) * 200;
    s.psi = (rnd() - 0.5) * 6.4;
    s.u = (rnd() - 0.3) * 60;
    s.w = (rnd() - 0.5) * 30;
    s.r = (rnd() - 0.5) * 8;
    fx.update(DT, s, DEFAULT_PARAMS, rnd() < 0.3);
  }
  const bad = [fx.smoke.x, fx.smoke.z, fx.smoke.y, fx.skid.positions].some((a) => a.some((v) => !Number.isFinite(v)));
  ok(!bad, 'all effect values finite');
});
test('effects cost per physics step', () => {
  const fx = new Effects();
  const s = createState();
  s.u = 15;
  s.w = -6;
  const n = 300000;
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    s.x += 0.25;
    fx.update(DT, s, DEFAULT_PARAMS, false);
  }
  const us = ((Date.now() - t0) / n) * 1000;
  note(`    ${us.toFixed(2)} microseconds per step on this machine (not a device result)`);
  ok(us < 200, 'cheap');
});

run();
