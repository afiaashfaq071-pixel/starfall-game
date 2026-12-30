import { ok, run, test } from './harness';
import { developmentMaps, findMap, getMap, isMapId, mapsForMode, officialMaps, UnknownMapError, validateMaps } from '../src/maps/registry';
import { resolveMapQuality } from '../src/maps/map-quality';
import { FlatGround, SquareWallCollision, newGroundSample } from '../src/maps/world';
import { LOW } from '../src/quality';
import { ARENA_HALF, CAR_RADIUS, collideWalls } from '../src/game/arena';
import { Game } from '../src/game/game';
import { createState } from '../src/game/vehicle';
import type { GameMode, MapDefinition } from '../src/maps/types';

// The approved list, written out independently of the source so a wrong edit there is caught.
const EXPECTED: Record<string, GameMode> = {
  karachi: 'explore',
  lahore: 'explore',
  murree: 'explore',
  kashmir: 'explore',
  texas: 'driving',
  mumbai: 'driving',
  islamabad: 'driving',
  'new-york': 'drifting',
  melbourne: 'drifting',
};

const clone = (d: MapDefinition, patch: Partial<MapDefinition>): MapDefinition => ({ ...d, ...patch });

test('MAPS exactly nine official maps with the approved mode assignment', () => {
  const all = officialMaps();
  ok(all.length === 9, `count ${all.length}`);
  for (const d of all) ok(EXPECTED[d.id] === d.mode, `${d.id} is ${d.mode}, expected ${EXPECTED[d.id]}`);
  for (const id of Object.keys(EXPECTED)) ok(all.some((d) => d.id === id), `missing ${id}`);
});

test('MAPS mode counts are 4 explore, 3 driving, 2 drifting with the right members', () => {
  const names = (m: GameMode) => mapsForMode(m).map((d) => d.id).sort().join(',');
  ok(mapsForMode('explore').length === 4 && names('explore') === 'kashmir,karachi,lahore,murree'.split(',').sort().join(','), names('explore'));
  ok(mapsForMode('driving').length === 3 && names('driving') === 'islamabad,mumbai,texas', names('driving'));
  ok(mapsForMode('drifting').length === 2 && names('drifting') === 'melbourne,new-york', names('drifting'));
});

test('MAPS lookups: by id, by mode, validity checks', () => {
  ok(getMap('lahore').name === 'Lahore', 'getMap');
  ok(findMap('new-york')?.mode === 'drifting', 'findMap');
  ok(isMapId('texas') && isMapId('test-arena'), 'isMapId valid');
  for (const d of officialMaps()) ok(getMap(d.id) === d, `identity ${d.id}`);
});

test('MAPS invalid ids are rejected, including prototype names', () => {
  for (const bad of ['', 'Karachi', ' karachi', 'karachi ', 'paris', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'new york', 'newyork']) {
    ok(findMap(bad) === undefined, `findMap accepted "${bad}"`);
    ok(!isMapId(bad), `isMapId accepted "${bad}"`);
    let threw: unknown = null;
    try {
      getMap(bad);
    } catch (e) {
      threw = e;
    }
    ok(threw instanceof UnknownMapError && threw.requested === bad, `getMap did not throw UnknownMapError for "${bad}"`);
  }
});

test('MAPS the test arena is a development map and never in selection lists', () => {
  const dev = developmentMaps();
  ok(dev.length === 2 && dev[0].id === 'test-arena' && dev[1].id === 'test-road' && dev.every((d) => d.mode === 'test' && d.buildStatus === 'test-map'), 'dev maps');
  ok(!officialMaps().some((d) => d.id === 'test-arena' || d.id === 'test-road'), 'in official');
  for (const m of ['explore', 'driving', 'drifting'] as GameMode[]) ok(!mapsForMode(m).some((d) => d.id === 'test-arena' || d.id === 'test-road'), `in ${m}`);
});

test('MAPS none of the nine is claimed as built', () => {
  for (const d of officialMaps()) {
    if (d.id === 'murree') ok(d.buildStatus === 'built' && d.content === 'murree', 'murree is the first built city');
    else ok(d.buildStatus === 'not-built' && d.content === 'unbuilt', `${d.id} claims content`);
  }
});

test('MAPS ids, names and descriptions are unique and populated', () => {
  const all = [...officialMaps(), ...developmentMaps()];
  for (const key of ['id', 'name', 'description'] as const) ok(new Set(all.map((d) => d[key])).size === all.length, `duplicate ${key}`);
  for (const d of all) ok(d.description.length > 20 && d.inspiration.length > 0, `${d.id} fields`);
});

test('MAPS confirmed environment facts are kept and unconfirmed ones stay open', () => {
  const w = (id: string) => getMap(id).weather;
  ok(w('karachi').kind === 'clear' && w('lahore').kind === 'clear' && w('murree').kind === 'rain' && w('kashmir').kind === 'snow', 'confirmed weather');
  for (const id of ['karachi', 'lahore', 'murree', 'kashmir']) ok(getMap(id).weather.decision === 'confirmed', `${id} decision`);
  for (const id of ['texas', 'mumbai', 'islamabad', 'new-york', 'melbourne']) {
    const d = getMap(id);
    ok(d.weather.kind === 'undecided' && d.weather.decision === 'awaiting-approval', `${id} weather invented`);
    ok(d.environment.timeOfDay === 'undecided' && d.environment.decision === 'awaiting-approval', `${id} environment invented`);
  }
  ok(getMap('lahore').landmarks.some((l) => l.id === 'minar-e-pakistan'), 'Minar-e-Pakistan');
  ok(getMap('islamabad').scenery.includes('margalla-hills'), 'Margalla Hills');
  for (const id of ['texas', 'mumbai', 'islamabad', 'new-york', 'melbourne']) ok(getMap(id).lighting.provisional, `${id} lighting not marked provisional`);
});

test('MAPS drifting maps list planned stunt content, other maps do not, and driving maps leave drifting undecided', () => {
  for (const id of ['new-york', 'melbourne']) {
    const f = getMap(id).features;
    ok(f.drifting === 'enabled' && f.stunts.includes('ramps') && f.stunts.includes('stunt-structures'), `${id} features`);
  }
  for (const id of ['karachi', 'lahore', 'murree', 'kashmir']) ok(getMap(id).features.drifting === 'enabled', `${id} must allow drifting`);
  for (const id of ['texas', 'mumbai', 'islamabad']) ok(getMap(id).features.drifting === 'undecided', `${id} drifting decision invented`);
});

test('MAPS the shipped data passes validation, and bad data is caught', () => {
  const off = officialMaps();
  const dev = developmentMaps();
  ok(validateMaps(off, dev).length === 0, validateMaps(off, dev).join('; '));
  const moved = off.map((d) => (d.id === 'karachi' ? clone(d, { mode: 'driving' }) : d));
  ok(validateMaps(moved, dev).some((p) => p.includes('karachi')), 'moved city not caught');
  ok(validateMaps(moved, dev).some((p) => p.includes('mode explore')), 'count not caught');
  ok(validateMaps(off.slice(1), dev).length > 0, 'missing map not caught');
  ok(validateMaps([...off, clone(off[0], { id: 'karachi' })], dev).some((p) => p.includes('duplicate')), 'duplicate not caught');
  ok(validateMaps(off, [clone(dev[0], { mode: 'explore' })]).length > 0, 'dev map in a mode not caught');
  ok(validateMaps(off.map((d) => (d.id === 'texas' ? clone(d, { sky: { ...d.sky, fogNear: 300 } }) : d)), dev).length > 0, 'fog not caught');
  ok(validateMaps([...off, { ...off[0], id: 'paris' as MapDefinition['id'] }], dev).length > 0, 'unofficial map not caught');
});

test('QUALITY no override gives the Low tier values, an override wins, Low is unchanged from before P1.1', () => {
  const d = getMap('karachi');
  const q = resolveMapQuality(d, LOW);
  ok(q.drawDistance === 400 && q.shadowQuality === 'off' && q.particleScale === LOW.particleScale && q.visibilityScale === 1, 'defaults');
  const o = resolveMapQuality(clone(d, { qualityOverrides: { low: { drawDistance: 150, particleScale: 0.5 } } }), LOW);
  ok(o.drawDistance === 150 && o.particleScale === 0.5 && o.textureMaxSize === LOW.textureMaxSize, 'override');
  const other = resolveMapQuality(clone(d, { qualityOverrides: { high: { drawDistance: 900 } } }), LOW);
  ok(other.drawDistance === 400, 'override for another tier leaked');
  ok(LOW.name === 'low' && LOW.maxPixelRatio === 1 && LOW.targetFps === 30, 'LOW changed');
});

test('WORLD flat ground reuses its output and reports height 0', () => {
  const g = new FlatGround();
  const out = newGroundSample();
  const r = g.sample(12, -7, out);
  ok(r === out && r.height === 0 && r.ny === 1 && r.surface.grip === 1, 'sample');
});

test('WORLD arena collision matches the original collideWalls exactly', () => {
  const c = new SquareWallCollision(ARENA_HALF);
  ok(c.bounds.maxX === ARENA_HALF && c.bounds.minZ === -ARENA_HALF, 'bounds');
  for (let k = 0; k < 40; k++) {
    const a = createState();
    a.x = (k % 5) * 50 - 100 + 3;
    a.z = (k % 7) * 40 - 120 + 5;
    a.psi = k * 0.7;
    a.u = 20;
    a.w = 3;
    a.r = 1;
    const b = { ...a };
    const ha = collideWalls(a);
    const hb = c.resolveVehicle(b);
    ok(ha === hb && a.x === b.x && a.z === b.z && a.u === b.u && a.w === b.w && a.r === b.r, `mismatch case ${k}`);
  }
  const s = createState();
  s.x = ARENA_HALF + 5;
  ok(c.resolveVehicle(s) && s.x === ARENA_HALF - CAR_RADIUS, 'clamp');
});

test('WORLD game defaults to the old arena and setWorld moves the car to the new spawn', () => {
  const g = new Game();
  ok(g.collision.bounds.maxX === ARENA_HALF && g.spawn.x === 0, 'defaults');
  const before = g.resetCount;
  g.state.x = 50;
  g.setWorld({ spawn: { x: 10, z: -20, psi: 1 }, ground: new FlatGround(), collision: new SquareWallCollision(300) });
  ok(g.state.x === 10 && g.state.z === -20 && g.state.psi === 1 && g.prev.x === 10 && g.resetCount === before + 1, 'spawn');
  g.state.x = 150;
  g.update(1 / 60, { steer: 0, throttle: 0, brake: 0, handbrake: false, resetPressed: false, pausePressed: false });
  ok(g.wallHits === 0, 'new bounds not used');
  g.update(1 / 60, { steer: 0, throttle: 0, brake: 0, handbrake: false, resetPressed: true, pausePressed: false });
  ok(g.state.x === 10, 'reset goes to spawn');
});

void run();
