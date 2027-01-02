import { clamp } from './mathx';
import type { VehicleParams } from './params';
import type { VehicleState } from './vehicle';

/** Fixed-size smoke particle pool. Nothing is allocated after construction; the oldest particle is reused. */
export class SmokePool {
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vz: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array; // 0 means the slot is free
  readonly size: Float32Array;
  /** Random spin of the puff, so neighbouring puffs do not look stamped from one picture. */
  readonly rot: Float32Array;
  private head = 0;

  constructor(readonly max: number) {
    this.x = new Float32Array(max);
    this.y = new Float32Array(max);
    this.z = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vz = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
  }

  spawn(x: number, z: number, vx: number, vz: number, size: number, life: number, baseY = 0, rot = 0): void {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    this.x[i] = x;
    this.y[i] = 0.75 + baseY; // billboards are up to about 1.5 m wide, so they start high enough not to be cut off by the ground
    this.z[i] = z;
    this.vx[i] = vx;
    this.vz[i] = vz;
    this.size[i] = size;
    this.rot[i] = rot;
    this.age[i] = 0;
    this.life[i] = life;
  }

  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.life[i] = 0;
        continue;
      }
      this.x[i] += this.vx[i] * dt;
      this.z[i] += this.vz[i] * dt;
      this.y[i] += 0.5 * dt;
    }
  }

  alive(): number {
    let n = 0;
    for (let i = 0; i < this.max; i++) if (this.life[i] > 0) n++;
    return n;
  }

  clear(): void {
    this.life.fill(0);
    this.head = 0;
  }
}

/**
 * Ring buffer of skid-mark quads in one preallocated Float32Array. When it is full the oldest quad
 * is overwritten. `version` increments whenever the data changes so the view uploads only then.
 */
export class SkidBuffer {
  readonly positions: Float32Array;
  count = 0;
  version = 0;
  private head = 0;

  constructor(readonly maxQuads: number) {
    this.positions = new Float32Array(maxQuads * 12);
  }

  addSegment(x0: number, z0: number, x1: number, z1: number, halfWidth: number, baseY = 0): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (!(len > 1e-4)) return;
    const nx = (-dz / len) * halfWidth;
    const nz = (dx / len) * halfWidth;
    const y = 0.045 + baseY;
    const o = this.head * 12;
    const p = this.positions;
    p[o] = x0 + nx;
    p[o + 1] = y;
    p[o + 2] = z0 + nz;
    p[o + 3] = x0 - nx;
    p[o + 4] = y;
    p[o + 5] = z0 - nz;
    p[o + 6] = x1 - nx;
    p[o + 7] = y;
    p[o + 8] = z1 - nz;
    p[o + 9] = x1 + nx;
    p[o + 10] = y;
    p[o + 11] = z1 + nz;
    this.head = (this.head + 1) % this.maxQuads;
    if (this.count < this.maxQuads) this.count++;
    this.version++;
  }

  clear(): void {
    this.positions.fill(0);
    this.count = 0;
    this.head = 0;
    this.version++;
  }
}

/**
 * Triangle indices for the skid quads. Each quad's corners are p0+n, p0-n, p1-n, p1+n (see addSegment);
 * with that layout this order makes both triangles face up (+y), so they are visible from above
 * and are not removed by back-face culling.
 */
export function skidIndices(quads: number): Uint16Array {
  const index = new Uint16Array(quads * 6);
  for (let q = 0; q < quads; q++) {
    const v = q * 4;
    index.set([v, v + 2, v + 1, v, v + 3, v + 2], q * 6);
  }
  return index;
}

export interface EffectsConfig {
  smokeMax: number;
  skidQuads: number;
}

export const LOW_EFFECTS: EffectsConfig = { smokeMax: 96, skidQuads: 600 };

const WHEEL_TRACK = 0.95;
const SKID_STEP = 0.35; // metres between skid points
const SKID_HALF_WIDTH = 0.14;
const SMOKE_RATE = 14; // particles per second per rear wheel at full intensity, at walking pace
/** Along the wheel's path a puff is left at least this often (m), so at speed the puffs overlap into one continuous plume. */
const SMOKE_SPACING = 0.55;

/** Smoke and skid marks driven by rear-axle slip. Updated once per physics step. */
export class Effects {
  enabled = true;
  readonly smoke: SmokePool;
  readonly skid: SkidBuffer;
  intensity = 0;
  /** Height of the ground under the car, set by the game each step so smoke and skid marks sit on sloping roads. 0 on flat maps. */
  baseY = 0;
  private acc = [0, 0];
  private last = [{ x: 0, z: 0, ok: false }, { x: 0, z: 0, ok: false }];
  private seed = 12345;

  constructor(cfg: EffectsConfig = LOW_EFFECTS) {
    this.smoke = new SmokePool(cfg.smokeMax);
    this.skid = new SkidBuffer(cfg.skidQuads);
  }

  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  clear(): void {
    this.smoke.clear();
    this.skid.clear();
    this.acc[0] = this.acc[1] = 0;
    this.last[0].ok = this.last[1].ok = false;
    this.intensity = 0;
  }

  update(dt: number, s: VehicleState, p: VehicleParams, handbrake: boolean): void {
    this.smoke.update(dt);
    if (!this.enabled) return;

    const speed = Math.hypot(s.u, s.w);
    const rearSlip = Math.abs(s.w - p.b * s.r);
    let k = speed >= 3 ? clamp((rearSlip - 1.5) / 5, 0, 1) : 0;
    if (handbrake && speed > 4) k = Math.max(k, 0.6);
    this.intensity = k;

    const sp = Math.sin(s.psi);
    const cp = Math.cos(s.psi);
    const ax = s.x - p.b * sp;
    const az = s.z - p.b * cp;
    const vx = s.u * sp - s.w * cp;
    const vz = s.u * cp + s.w * sp;

    for (let w = 0; w < 2; w++) {
      const side = w === 0 ? -1 : 1;
      const wx = ax + side * -cp * WHEEL_TRACK;
      const wz = az + side * sp * WHEEL_TRACK;
      const l = this.last[w];

      if (k > 0.35) {
        if (!l.ok) {
          l.x = wx;
          l.z = wz;
          l.ok = true;
        } else if (Math.hypot(wx - l.x, wz - l.z) >= SKID_STEP) {
          this.skid.addSegment(l.x, l.z, wx, wz, SKID_HALF_WIDTH, this.baseY);
          l.x = wx;
          l.z = wz;
        }
      } else {
        l.ok = false; // the next skid starts a new segment instead of joining the old one
      }

      if (k > 0.05) {
        this.acc[w] += Math.max(SMOKE_RATE, speed / SMOKE_SPACING) * k * dt;
        while (this.acc[w] >= 1) {
          this.acc[w] -= 1;
          this.smoke.spawn(wx, wz, vx * 0.2 + (this.rnd() - 0.5) * 0.7, vz * 0.2 + (this.rnd() - 0.5) * 0.7, 0.9 + this.rnd() * 0.5, 0.75 + this.rnd() * 0.45, this.baseY, this.rnd() * 6.2832);
        }
      }
    }
  }
}
