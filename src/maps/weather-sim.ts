import type { WeatherPreset } from './types';
import type { EffectiveQuality } from './map-quality';

// Pure particle simulation for rain and snow. No Three.js here, so it is unit tested in Node.
// Particles live in a box that follows the camera. All arrays are allocated once and reused.

export type Precipitation = 'rain' | 'snow';

export interface WeatherSpec {
  kind: Precipitation;
  count: number;
  /** Half-width of the box in x and z, metres. */
  half: number;
  /** Height of the box, metres. */
  height: number;
  /** Fall speed, metres per second. */
  fall: number;
  /** Sideways drift, metres per second. */
  wind: number;
  /** Streak length in metres (rain only). */
  streak: number;
}

const BASE_COUNT: Record<Precipitation, number> = { rain: 1400, snow: 1800 };

/** What to simulate for a weather preset at a quality, or null when nothing should fall (clear, cloudy, undecided). */
export function weatherSpec(w: WeatherPreset, q: EffectiveQuality): WeatherSpec | null {
  if (w.kind !== 'rain' && w.kind !== 'snow') return null;
  const count = Math.round(BASE_COUNT[w.kind] * q.particleScale * w.intensity);
  if (count <= 0) return null;
  return w.kind === 'rain'
    ? { kind: 'rain', count, half: 14, height: 16, fall: 22, wind: 2.5, streak: 1.1 }
    : { kind: 'snow', count, half: 14, height: 14, fall: 1.7, wind: 0.6, streak: 0 };
}

/** Small deterministic generator so a map always looks the same. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ParticleField {
  /** xyz per particle, world space. This array is uploaded as the point positions. */
  readonly positions: Float32Array;
  private readonly phase: Float32Array;
  private time = 0;

  constructor(readonly spec: WeatherSpec, seed: number, cx = 0, cz = 0) {
    const n = spec.count;
    this.positions = new Float32Array(n * 3);
    this.phase = new Float32Array(n);
    const rnd = mulberry32(seed);
    for (let i = 0; i < n; i++) {
      this.positions[i * 3] = cx + (rnd() * 2 - 1) * spec.half;
      this.positions[i * 3 + 1] = rnd() * spec.height;
      this.positions[i * 3 + 2] = cz + (rnd() * 2 - 1) * spec.half;
      this.phase[i] = rnd() * Math.PI * 2;
    }
  }

  /** Advance by dt seconds (clamped, so returning from a background tab cannot fling particles) around the camera at (cx, cz). */
  update(dt: number, cx: number, cz: number): void {
    const d = Math.min(Math.max(dt, 0), 0.1);
    const { half, height, fall, wind, kind } = this.spec;
    const p = this.positions;
    const span = half * 2;
    this.time += d;
    const t = this.time;
    for (let i = 0; i < this.spec.count; i++) {
      const k = i * 3;
      let x = p[k];
      let y = p[k + 1] - fall * d;
      let z = p[k + 2];
      x += wind * d;
      if (kind === 'snow') {
        const s = this.phase[i];
        x += Math.sin(t * 0.9 + s) * 0.35 * d;
        z += Math.cos(t * 0.7 + s) * 0.35 * d;
      }
      if (y < 0) y += height;
      // Wrap into the box centred on the camera.
      x = cx + ((((x - cx + half) % span) + span) % span) - half;
      z = cz + ((((z - cz + half) % span) + span) % span) - half;
      p[k] = x;
      p[k + 1] = y;
      p[k + 2] = z;
    }
  }

  /** Rain: write head and tail points (2 per particle) into `out`, which must hold count * 6 floats. */
  writeStreaks(out: Float32Array): void {
    const { streak, fall, wind, count } = this.spec;
    const len = Math.hypot(fall, wind) || 1;
    const dx = (wind / len) * streak;
    const dy = (fall / len) * streak;
    const p = this.positions;
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      const o = i * 6;
      out[o] = p[k];
      out[o + 1] = p[k + 1];
      out[o + 2] = p[k + 2];
      out[o + 3] = p[k] - dx;
      out[o + 4] = p[k + 1] + dy;
      out[o + 5] = p[k + 2];
    }
  }
}
