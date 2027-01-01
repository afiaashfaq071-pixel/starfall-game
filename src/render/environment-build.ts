import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  SRGBColorSpace,
} from 'three';
import type { BuildContext } from '../maps/runtime';
import type { EnvironmentStats, MapEnvironmentRuntime } from '../maps/world';
import type { DayLook } from '../game/time-of-day';
import { ParticleField, mulberry32, weatherSpec } from '../maps/weather-sim';
import { addOwned } from './map-build';

// Everything here is created for one map, added with addOwned, and disposed when the map unloads.
// A map with no gradient sky, ridges, clouds or precipitation (the neutral placeholders and the test arena) builds nothing.

const DOME_RADIUS = 300; // inside the Low far plane (400) so it is never clipped
const RIDGE_FAR_RADIUS = 340;
const RIDGE_NEAR_RADIUS = 320;
const RIDGE_SEGMENTS = 96;
const MAX_CLOUDS = 24;

const DOME_SEGMENTS = { minimal: [8, 6], standard: [16, 10], full: [32, 16] } as const;
const CLOUD_FACTOR = { minimal: 0.35, standard: 0.7, full: 1 } as const;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Soft round sprite used for clouds and snowflakes. Size comes from the quality's texture policy. */
function makeSprite(size: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(c);
}

function lerpColor(out: Color, a: Color, b: Color, t: number): void {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

function buildDome(horizon: Color, zenith: Color, seg: readonly [number, number]): Mesh {
  const geo = new SphereGeometry(DOME_RADIUS, seg[0], seg[1]);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(Math.max(pos.getY(i) / DOME_RADIUS, 0), 1);
    lerpColor(c, horizon, zenith, Math.pow(t, 0.6));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  const mat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false, depthTest: false });
  const dome = new Mesh(geo, mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

/** A ring of peaks: height from a few summed sine waves, deterministic per map. Base fades into the horizon colour. */
function buildRidge(radius: number, heightM: number, peak: Color, haze: Color, seed: number, order: number): Mesh {
  const rnd = mulberry32(seed);
  const waves = [0, 1, 2].map((k) => ({ f: 3 + k * 4 + Math.floor(rnd() * 3), p: rnd() * Math.PI * 2, a: 1 / (1 + k) }));
  const norm = waves.reduce((s, w) => s + w.a, 0);
  const n = RIDGE_SEGMENTS;
  const pos = new Float32Array((n + 1) * 2 * 3);
  const col = new Float32Array((n + 1) * 2 * 3);
  const base = new Color();
  lerpColor(base, peak, haze, 0.7);
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2;
    let h = 0;
    for (const w of waves) h += w.a * (0.5 + 0.5 * Math.sin(th * w.f + w.p));
    h = (0.35 + 0.65 * (h / norm)) * heightM;
    const x = Math.sin(th) * radius;
    const z = Math.cos(th) * radius;
    const k = i * 6;
    pos[k] = x; pos[k + 1] = -25; pos[k + 2] = z; // base, below the horizon
    pos[k + 3] = x; pos[k + 4] = h; pos[k + 5] = z; // peak
    col[k] = base.r; col[k + 1] = base.g; col[k + 2] = base.b;
    col[k + 3] = peak.r; col[k + 4] = peak.g; col[k + 5] = peak.b;
  }
  const idx = new Uint16Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setIndex(new BufferAttribute(idx, 1));
  const mesh = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false, depthWrite: false, depthTest: false }));
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  return mesh;
}

export function buildEnvironment(ctx: BuildContext): MapEnvironmentRuntime | undefined {
  const { def, quality } = ctx;
  const sky = def.sky;
  const fx = quality.environmentEffects;
  const spec = weatherSpec(def.weather, quality);
  const cloudCount = sky.zenithColor === undefined ? 0 : Math.round(MAX_CLOUDS * def.weather.cloudCover * CLOUD_FACTOR[fx]);
  if (sky.zenithColor === undefined && !sky.ridge && !spec) return undefined;

  const horizon = new Color(sky.skyColor);
  let skyNodes: Mesh[] = [];
  let ridgeLayers = 0;
  let dome: Mesh | null = null;
  const ridges: Mesh[] = [];
  let stars: Points | null = null;
  if (sky.zenithColor !== undefined) {
    dome = addOwned(ctx, buildDome(horizon, new Color(sky.zenithColor), DOME_SEGMENTS[fx]));
    skyNodes = [dome];
    if (fx !== 'minimal') {
      // a few stars that only show at night (and only through a thin cloud cover)
      const rnd = mulberry32(hashString(def.id) ^ 0x5741);
      const n = fx === 'full' ? 220 : 110;
      const sp = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const el = 0.12 + rnd() * 1.4;
        sp[i * 3] = Math.cos(a) * Math.cos(el) * (DOME_RADIUS - 6);
        sp[i * 3 + 1] = Math.sin(el) * (DOME_RADIUS - 6);
        sp[i * 3 + 2] = Math.sin(a) * Math.cos(el) * (DOME_RADIUS - 6);
      }
      const sg = new BufferGeometry();
      sg.setAttribute('position', new BufferAttribute(sp, 3));
      const sm = new PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false });
      stars = addOwned(ctx, new Points(sg, sm));
      stars.renderOrder = -9.5;
      stars.frustumCulled = false;
      stars.visible = false;
      skyNodes.push(stars as unknown as Mesh);
    }
  }
  if (sky.ridge) {
    const seed = hashString(def.id);
    const fogC = new Color(sky.fogColor);
    if (fx !== 'minimal') {
      skyNodes.push(addOwned(ctx, buildRidge(RIDGE_FAR_RADIUS, sky.ridge.heightM * 0.8, new Color(sky.ridge.farColor), fogC, seed, -9)));
      ridgeLayers++;
    }
    skyNodes.push(addOwned(ctx, buildRidge(RIDGE_NEAR_RADIUS, sky.ridge.heightM, new Color(sky.ridge.nearColor), fogC, seed ^ 0x9e3779b9, -8)));
    ridgeLayers++;
    for (const n of skyNodes) if (n !== dome && n !== (stars as unknown)) ridges.push(n);
  }

  const sprite = cloudCount > 0 || spec?.kind === 'snow' ? ctx.resources.shared('env.sprite', () => makeSprite(Math.max(32, Math.round(quality.textureMaxSize / 8)))) : null;

  let clouds: Points | null = null;
  if (cloudCount > 0 && sprite) {
    const rnd = mulberry32(hashString(def.id) ^ 0x51ed270b);
    const p = new Float32Array(cloudCount * 3);
    for (let i = 0; i < cloudCount; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 150 + rnd() * 130;
      p[i * 3] = Math.sin(a) * r;
      p[i * 3 + 1] = 55 + rnd() * 80;
      p[i * 3 + 2] = Math.cos(a) * r;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(p, 3));
    const cover = def.weather.cloudCover;
    const mat = new PointsMaterial({ map: sprite, size: 150, color: sky.cloudColor ?? 0xffffff, transparent: true, opacity: 0.35 + 0.5 * cover, depthWrite: false, depthTest: false, fog: false });
    clouds = addOwned(ctx, new Points(geo, mat));
    clouds.renderOrder = -7;
    clouds.frustumCulled = false;
  }

  let field: ParticleField | null = null;
  let precip: Points | LineSegments | null = null;
  let streaks: Float32Array | null = null;
  let streakAttr: BufferAttribute | null = null;
  let pointAttr: BufferAttribute | null = null;
  if (spec) {
    field = new ParticleField(spec, hashString(def.id) ^ 0x1234abcd);
    const geo = new BufferGeometry();
    if (spec.kind === 'rain') {
      streaks = new Float32Array(spec.count * 6);
      field.writeStreaks(streaks);
      streakAttr = new BufferAttribute(streaks, 3);
      streakAttr.setUsage(DynamicDrawUsage);
      geo.setAttribute('position', streakAttr);
      precip = new LineSegments(geo, new LineBasicMaterial({ color: 0xc2ccd6, transparent: true, opacity: 0.5, depthWrite: false }));
    } else if (sprite) {
      pointAttr = new BufferAttribute(field.positions, 3);
      pointAttr.setUsage(DynamicDrawUsage);
      geo.setAttribute('position', pointAttr);
      precip = new Points(geo, new PointsMaterial({ map: sprite, size: 0.11, color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    }
    if (precip) {
      precip.frustumCulled = false; // positions change every frame
      precip.renderOrder = 5;
      addOwned(ctx, precip);
    }
  }

  const stats: EnvironmentStats = {
    weather: spec && precip ? spec.kind : 'none',
    particles: spec && precip ? spec.count : 0,
    clouds: clouds ? cloudCount : 0,
    ridgeLayers,
    skyGradient: sky.zenithColor !== undefined,
  };

  return {
    update(dt, cx, cy, cz) {
      for (const n of skyNodes) n.position.set(cx, cy, cz);
      if (clouds) {
        clouds.position.set(cx, 0, cz);
        clouds.rotation.y += dt * 0.004;
      }
      if (field && precip) {
        field.update(dt, cx, cz);
        if (streaks && streakAttr) {
          field.writeStreaks(streaks);
          streakAttr.needsUpdate = true;
        } else if (pointAttr) pointAttr.needsUpdate = true;
      }
    },
    describe: () => stats,
    setLook(look: DayLook) {
      if (dome) {
        const geo = dome.geometry as BufferGeometry;
        const pos = geo.getAttribute('position');
        const col = geo.getAttribute('color') as BufferAttribute;
        const hz = new Color().setRGB(look.horizon[0], look.horizon[1], look.horizon[2], SRGBColorSpace);
        const zn = new Color().setRGB(look.zenith[0], look.zenith[1], look.zenith[2], SRGBColorSpace);
        const c = new Color();
        for (let i = 0; i < pos.count; i++) {
          const t = Math.pow(Math.min(Math.max(pos.getY(i) / DOME_RADIUS, 0), 1), 0.6);
          lerpColor(c, hz, zn, t);
          col.setXYZ(i, c.r, c.g, c.b);
        }
        col.needsUpdate = true;
      }
      if (stars) {
        const a = Math.max(0, look.night - 0.35) / 0.65;
        const vis = a * (1 - 0.85 * def.weather.cloudCover);
        stars.visible = vis > 0.02;
        (stars.material as PointsMaterial).opacity = vis;
      }
      // ridges: dim with the light, warm at twilight
      const b = look.brightness;
      const w = look.twilight * 0.55;
      for (const r of ridges) (r.material as MeshBasicMaterial).color.setRGB(b * (1 - w) + w * Math.min(1, look.horizon[0] * 1.3), b * (1 - w) + w * Math.min(1, look.horizon[1] * 1.3) * 0.9, b * (1 - w) + w * Math.min(1, look.horizon[2] * 1.3) * 0.8, SRGBColorSpace);
      if (clouds) (clouds.material as PointsMaterial).color.setRGB(look.cloud[0], look.cloud[1], look.cloud[2], SRGBColorSpace);
      if (precip && spec?.kind === 'rain') (precip.material as LineBasicMaterial).color.setRGB(0.76 * look.brightness, 0.8 * look.brightness, 0.84 * look.brightness, SRGBColorSpace);
    },
  };
}
