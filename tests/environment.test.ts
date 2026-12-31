import { ok, run, test } from './harness';
import { developmentMaps, getMap, officialMaps, validateEnvironment, validateMaps } from '../src/maps/registry';
import { resolveMapQuality } from '../src/maps/map-quality';
import { renderSettings } from '../src/render/render-settings';
import { ParticleField, weatherSpec } from '../src/maps/weather-sim';
import { HIGH, LOW, MEDIUM, TIERS, TIER_NAMES, resolveTier, type QualityTier } from '../src/quality';
import { MapRuntime, type BuildContext, type ContentLoader, type MapContent } from '../src/maps/runtime';
import { FlatGround, SquareWallCollision, type MapEnvironmentRuntime } from '../src/maps/world';
import type { MapDefinition } from '../src/maps/types';

const clone = (d: MapDefinition, patch: Partial<MapDefinition>): MapDefinition => ({ ...d, ...patch });
const UNDECIDED = ['texas', 'mumbai', 'islamabad', 'new-york', 'melbourne'];

// ---------- environment configuration ----------

test('ENV every map has a valid environment configuration', () => {
  for (const d of [...officialMaps(), ...developmentMaps()]) {
    const p = validateEnvironment(d);
    ok(p.length === 0, `${d.id}: ${p.join('; ')}`);
  }
});

test('ENV approved maps: Karachi and Lahore clear, Murree rain, Kashmir snow, with their approved sky features', () => {
  ok(getMap('karachi').weather.kind === 'clear' && getMap('karachi').weather.intensity === 0, 'karachi');
  ok(getMap('lahore').weather.kind === 'clear' && getMap('lahore').weather.intensity === 0, 'lahore');
  ok(getMap('murree').weather.kind === 'rain' && getMap('murree').weather.intensity > 0, 'murree');
  ok(getMap('kashmir').weather.kind === 'snow' && getMap('kashmir').weather.intensity > 0, 'kashmir');
  for (const id of ['karachi', 'lahore', 'murree', 'kashmir']) {
    const d = getMap(id);
    ok(d.sky.zenithColor !== undefined, `${id} has a gradient sky`);
    ok(!d.lighting.provisional && d.weather.decision === 'confirmed', `${id} decisions`);
  }
  ok(getMap('murree').sky.ridge !== undefined && getMap('kashmir').sky.ridge !== undefined, 'mountain backdrops');
  ok(getMap('karachi').sky.ridge === undefined && getMap('lahore').sky.ridge === undefined, 'sunny maps have no mountains');
  // Murree is overcast and short-sighted; Kashmir stays readable; sunny maps see far.
  // deliberate change (user request: no fog in front of the car in Murree): Murree now sees a little further than Kashmir, still less than the sunny maps
  ok(getMap('murree').sky.fogFar < getMap('karachi').sky.fogFar && getMap('kashmir').sky.fogFar < getMap('karachi').sky.fogFar, 'visibility ordering');
  ok(getMap('murree').weather.cloudCover > getMap('karachi').weather.cloudCover, 'cloud cover');
  ok(getMap('murree').lighting.sun.intensity < getMap('karachi').lighting.sun.intensity, 'overcast light is dimmer');
});

test('ENV Kashmir snow is visibly different from cloudy Murree rain (colour, ground, mountains)', () => {
  const k = getMap('kashmir');
  const m = getMap('murree');
  ok(k.sky.skyColor !== m.sky.skyColor && k.ground.color !== m.ground.color, 'palettes differ');
  ok(k.ground.color > 0xaaaaaa && m.ground.color < 0x555555, 'snow ground light, wet ground dark');
  ok(k.sky.ridge!.nearColor !== m.sky.ridge!.nearColor, 'ridge colours');
});

test('ENV the five undecided maps stay neutral and identical in look', () => {
  const ref = getMap(UNDECIDED[0]);
  for (const id of UNDECIDED) {
    const d = getMap(id);
    ok(d.weather.kind === 'undecided' && d.weather.intensity === 0 && d.weather.cloudCover === 0 && d.weather.decision === 'awaiting-approval', `${id} weather`);
    ok(d.sky.zenithColor === undefined && d.sky.ridge === undefined && d.sky.cloudColor === undefined, `${id} has a designed sky`);
    ok(d.lighting.provisional && d.ground.wetness === 0, `${id} lighting`);
    ok(d.sky.skyColor === ref.sky.skyColor && d.sky.fogFar === ref.sky.fogFar && d.lighting.sun.intensity === ref.lighting.sun.intensity, `${id} differs from the neutral preset`);
  }
});

test('ENV the test arena keeps the original arena environment', () => {
  const a = getMap('test-arena');
  ok(a.sky.skyColor === 0x5d6c80 && a.sky.fogColor === 0x5d6c80 && a.sky.fogNear === 70 && a.sky.fogFar === 200, 'sky and fog');
  ok(a.lighting.ambient.intensity === 1.05 && a.lighting.sun.intensity === 0.9, 'lights');
  ok(a.sky.zenithColor === undefined && a.weather.kind === 'clear' && a.weather.cloudCover === 0, 'no sky features');
});

test('ENV invalid environment configurations are rejected', () => {
  const k = getMap('karachi');
  const bad = (patch: Partial<MapDefinition>): string[] => validateEnvironment(clone(k, patch));
  ok(bad({ weather: { ...k.weather, intensity: 1.5 } }).length > 0, 'intensity > 1');
  ok(bad({ weather: { ...k.weather, intensity: -1 } }).length > 0, 'negative intensity');
  ok(bad({ weather: { ...k.weather, intensity: Number.NaN } }).length > 0, 'NaN intensity');
  ok(bad({ weather: { ...k.weather, cloudCover: 2 } }).length > 0, 'cloud cover');
  ok(bad({ weather: { kind: 'rain', decision: 'confirmed', intensity: 0, cloudCover: 0.5 } }).length > 0, 'rain without intensity');
  ok(bad({ weather: { kind: 'clear', decision: 'confirmed', intensity: 0.4, cloudCover: 0.5 } }).length > 0, 'clear with precipitation');
  ok(bad({ sky: { ...k.sky, zenithColor: 0x1000000 } }).length > 0, 'colour range');
  ok(bad({ sky: { ...k.sky, ridge: { nearColor: 1, farColor: 2, heightM: 0 } } }).length > 0, 'ridge height');
  ok(bad({ ground: { color: 0, wetness: 3 } }).length > 0, 'wetness');
  ok(bad({ lighting: { ...k.lighting, sun: { ...k.lighting.sun, position: [0, 0, 0] } } }).length > 0, 'sun position');
  const u = getMap('texas');
  ok(validateEnvironment(clone(u, { weather: { kind: 'rain', decision: 'awaiting-approval', intensity: 0.5, cloudCover: 0 } })).length > 0, 'invented rain on undecided map');
  ok(validateEnvironment(clone(u, { sky: { ...u.sky, zenithColor: 0x123456 } })).length > 0, 'invented sky on undecided map');
  ok(validateMaps(officialMaps().map((d) => (d.id === 'murree' ? clone(d, { weather: { ...d.weather, intensity: 9 } }) : d)), developmentMaps()).length > 0, 'registry accepted bad environment');
});

// ---------- graphics tiers ----------

test('QUALITY Low, Medium and High exist, are valid, and rise monotonically', () => {
  ok(TIER_NAMES.join() === 'low,medium,high' && TIERS.low === LOW && TIERS.medium === MEDIUM && TIERS.high === HIGH, 'registry');
  for (const t of [LOW, MEDIUM, HIGH]) {
    ok(t.maxPixelRatio >= 1 && t.maxPixelRatio <= 3, `${t.name} pixel ratio`);
    ok(t.drawDistance >= 100 && t.visibilityScale >= 1 && t.particleScale > 0 && t.particleScale <= 1, `${t.name} ranges`);
    ok(t.textureMaxSize >= 64 && (t.textureMaxSize & (t.textureMaxSize - 1)) === 0, `${t.name} texture size power of two`);
    ok(t.targetFps === 30, `${t.name} cap`);
  }
  ok(LOW.drawDistance < MEDIUM.drawDistance && MEDIUM.drawDistance < HIGH.drawDistance, 'draw distance');
  ok(LOW.visibilityScale < MEDIUM.visibilityScale && MEDIUM.visibilityScale < HIGH.visibilityScale, 'visibility');
  ok(LOW.particleScale < MEDIUM.particleScale && MEDIUM.particleScale < HIGH.particleScale, 'particles');
  ok(LOW.textureMaxSize < MEDIUM.textureMaxSize && MEDIUM.textureMaxSize < HIGH.textureMaxSize, 'textures');
  ok(LOW.maxPixelRatio < MEDIUM.maxPixelRatio && MEDIUM.maxPixelRatio < HIGH.maxPixelRatio, 'pixel ratio order');
  ok(LOW.shadowQuality === 'off' && MEDIUM.shadowQuality === 'low' && HIGH.shadowQuality === 'high', 'shadows');
  ok(LOW.environmentEffects === 'minimal' && MEDIUM.environmentEffects === 'standard' && HIGH.environmentEffects === 'full', 'effects');
});

test('QUALITY Low is exactly the original baseline', () => {
  ok(LOW.maxPixelRatio === 1 && LOW.targetFps === 30 && LOW.drawDistance === 400 && LOW.shadowQuality === 'off' && LOW.visibilityScale === 1, 'baseline');
  const arena = getMap('test-arena');
  const rs = renderSettings(arena, resolveMapQuality(arena, LOW));
  ok(rs.cameraFar === 400 && rs.cameraNear === 0.3 && rs.fogNear === 70 && rs.fogFar === 200 && !rs.shadowsEnabled, `arena on Low: ${JSON.stringify(rs)}`);
});

test('QUALITY ?quality picks the tier, bad values fall back to Low, ?fps is independent', () => {
  ok(resolveTier('').name === 'low' && resolveTier('?quality=medium').name === 'medium' && resolveTier('?quality=high').name === 'high', 'names');
  for (const bad of ['?quality=ultra', '?quality=', '?quality=HIGH', '?quality=constructor', '?quality=__proto__']) ok(resolveTier(bad).name === 'low', bad);
  const t = resolveTier('?quality=high&fps=60');
  ok(t.name === 'high' && t.targetFps === 60 && t.drawDistance === HIGH.drawDistance, 'fps override keeps tier');
  ok(resolveTier('?quality=medium&fps=9999').targetFps === 30, 'bad fps');
  ok(resolveTier('?fps=60').name === 'low' && resolveTier('?fps=60').targetFps === 60, 'fps alone');
});

test('QUALITY renderer settings follow the tier', () => {
  const d = getMap('karachi');
  const at = (t: QualityTier) => renderSettings(d, resolveMapQuality(d, t));
  const l = at(LOW), m = at(MEDIUM), h = at(HIGH);
  ok(l.cameraFar === 400 && m.cameraFar === 600 && h.cameraFar === 900, 'far');
  ok(l.cameraNear < m.cameraNear && m.cameraNear < h.cameraNear, 'near plane grows with far plane');
  ok(l.fogFar < m.fogFar && m.fogFar < h.fogFar, 'fog far');
  ok(!l.shadowsEnabled && l.shadowMapSize === 0 && m.shadowsEnabled && m.shadowMapSize === 1024 && !m.shadowSoft && h.shadowsEnabled && h.shadowMapSize === 2048 && h.shadowSoft, 'shadows');
  for (const r of [l, m, h]) ok(r.fogNear < r.fogFar && r.fogFar <= r.cameraFar * 0.9 && r.cameraNear > 0, 'fog inside the far plane');
});

test('QUALITY map overrides change renderer settings, only for the tier they name', () => {
  const d = clone(getMap('murree'), { qualityOverrides: { medium: { drawDistance: 300, shadowQuality: 'off', particleScale: 0.2 } } });
  const m = renderSettings(d, resolveMapQuality(d, MEDIUM));
  ok(m.cameraFar === 300 && !m.shadowsEnabled, 'override applied');
  ok(resolveMapQuality(d, MEDIUM).particleScale === 0.2, 'particle override');
  const l = renderSettings(d, resolveMapQuality(d, LOW));
  ok(l.cameraFar === 400, 'other tier unaffected');
  ok(weatherSpec(d.weather, resolveMapQuality(d, MEDIUM))!.count < weatherSpec(d.weather, resolveMapQuality(getMap('murree'), MEDIUM))!.count, 'override reduces particles');
});

// ---------- weather ----------

test('WEATHER rain and snow activate, clear, cloudy and undecided do not', () => {
  const q = resolveMapQuality(getMap('murree'), LOW);
  ok(weatherSpec(getMap('murree').weather, q)?.kind === 'rain', 'rain');
  ok(weatherSpec(getMap('kashmir').weather, q)?.kind === 'snow', 'snow');
  for (const id of ['karachi', 'lahore', 'test-arena', ...UNDECIDED]) ok(weatherSpec(getMap(id).weather, q) === null, `${id} must not precipitate`);
  ok(weatherSpec({ kind: 'cloudy', decision: 'confirmed', intensity: 0, cloudCover: 0.9 }, q) === null, 'cloudy');
  ok(weatherSpec({ kind: 'rain', decision: 'confirmed', intensity: 0, cloudCover: 0.9 }, q) === null, 'zero intensity');
});

test('WEATHER particle counts scale with the tier and the map intensity', () => {
  const w = getMap('murree').weather;
  const n = (t: QualityTier) => weatherSpec(w, resolveMapQuality(getMap('murree'), t))!.count;
  ok(n(LOW) < n(MEDIUM) && n(MEDIUM) < n(HIGH), `${n(LOW)} ${n(MEDIUM)} ${n(HIGH)}`);
  ok(n(HIGH) <= 2000 && n(LOW) >= 100, 'sane budget');
  const half = weatherSpec({ ...w, intensity: w.intensity / 2 }, resolveMapQuality(getMap('murree'), HIGH))!.count;
  ok(Math.abs(half - n(HIGH) / 2) <= 1, 'intensity scales count');
  ok(weatherSpec(getMap('kashmir').weather, resolveMapQuality(getMap('kashmir'), LOW))!.fall < weatherSpec(w, resolveMapQuality(getMap('murree'), LOW))!.fall, 'snow falls slower than rain');
});

test('WEATHER particle field stays inside its box, finite, deterministic and allocation-free', () => {
  const spec = weatherSpec(getMap('kashmir').weather, resolveMapQuality(getMap('kashmir'), HIGH))!;
  const a = new ParticleField(spec, 42, 0, 0);
  const b = new ParticleField(spec, 42, 0, 0);
  const arr = a.positions;
  let cx = 0, cz = 0;
  for (let i = 0; i < 2000; i++) {
    cx += 0.9; cz -= 0.4; // camera drives away
    a.update(1 / 30, cx, cz);
    b.update(1 / 30, cx, cz);
  }
  ok(a.positions === arr, 'array was replaced');
  let same = true;
  for (let i = 0; i < arr.length; i += 3) {
    ok(Number.isFinite(arr[i]) && Number.isFinite(arr[i + 1]) && Number.isFinite(arr[i + 2]), 'non finite');
    ok(Math.abs(arr[i] - cx) <= spec.half + 1e-3 && Math.abs(arr[i + 2] - cz) <= spec.half + 1e-3, 'left the box horizontally');
    ok(arr[i + 1] >= 0 && arr[i + 1] <= spec.height + 1e-3, 'left the box vertically');
    if (arr[i] !== b.positions[i]) same = false;
  }
  ok(same, 'not deterministic');
});

test('WEATHER a huge time step is clamped and rain streaks have the right geometry', () => {
  const spec = weatherSpec(getMap('murree').weather, resolveMapQuality(getMap('murree'), MEDIUM))!;
  const f = new ParticleField(spec, 7);
  const y0 = f.positions[1];
  f.update(1000, 0, 0); // a tab returning from the background
  const dy = y0 - f.positions[1];
  ok(Number.isFinite(dy) && (dy <= spec.fall * 0.1 + 1e-3 || dy < 0), 'not clamped');
  const out = new Float32Array(spec.count * 6);
  f.writeStreaks(out);
  for (let i = 0; i < spec.count; i++) {
    const len = Math.hypot(out[i * 6] - out[i * 6 + 3], out[i * 6 + 1] - out[i * 6 + 4]);
    ok(Math.abs(len - spec.streak) < 1e-3 && out[i * 6 + 4] > out[i * 6 + 1], `streak ${i}`);
  }
});

// ---------- lifecycle with environment ----------

function envRig() {
  const created: Array<{ disposed: number }> = [];
  let active = 0;
  const hostNodes = new Set<object>();
  const calls: string[] = [];
  const loader: ContentLoader = async () => {
    const c: MapContent = {
      build(ctx: BuildContext) {
        const weatherResource = { disposed: 0, dispose() { this.disposed++; active--; } };
        active++;
        created.push(weatherResource);
        ctx.resources.own(weatherResource);
        ctx.add({});
        const env: MapEnvironmentRuntime = { update() {}, describe: () => ({ weather: 'none', particles: 0, clouds: 0, ridgeLayers: 0, skyGradient: false }) };
        return { spawn: { ...ctx.def.spawn }, ground: new FlatGround(), collision: new SquareWallCollision(100), environment: env };
      },
    };
    return c;
  };
  const rt = new MapRuntime({ add: (n) => void hostNodes.add(n), remove: (n) => void hostNodes.delete(n) }, loader, LOW, {
    onEnvironment: (d, q) => calls.push(`env ${d.id} far ${q.drawDistance}`),
    onUnload: () => calls.push('unload'),
  });
  return { rt, created, active: () => active, hostNodes, calls };
}

test('LIFECYCLE repeated map switching never leaves more than one weather resource alive', async () => {
  const r = envRig();
  const ids = ['murree', 'kashmir', 'karachi', 'test-arena', 'murree', 'texas'];
  for (let i = 0; i < 60; i++) {
    await r.rt.load(ids[i % ids.length]);
    ok(r.active() === 1, `alive ${r.active()} at ${i}`);
  }
  r.rt.unload();
  ok(r.active() === 0 && r.created.every((c) => c.disposed === 1) && r.hostNodes.size === 0, 'leak after unload');
});

test('LIFECYCLE onUnload fires before disposal, environment hook runs per map, world carries the environment', async () => {
  const r = envRig();
  const m = await r.rt.load('murree');
  ok(m.world.environment !== undefined, 'environment missing');
  await r.rt.load('kashmir');
  ok(r.calls.join('|') === 'unload|env murree far 400|unload|env kashmir far 400', r.calls.join('|'));
});

test('LIFECYCLE a tier change rebuilds the current map with the new tier, once', async () => {
  const r = envRig();
  await r.rt.load('murree');
  const before = r.created.length;
  r.rt.setTier(HIGH);
  await r.rt.reload();
  ok(r.created.length === before + 1 && r.active() === 1, 'rebuilt once');
  ok(r.calls[r.calls.length - 1] === 'env murree far 900', r.calls.join('|'));
  ok(r.rt.current?.def.id === 'murree', 'same map');
  let err: unknown = null;
  r.rt.unload();
  try {
    await r.rt.reload();
  } catch (e) {
    err = e;
  }
  ok(err instanceof Error, 'reload with no map must reject');
});

void run();
