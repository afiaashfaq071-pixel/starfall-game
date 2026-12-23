/** Pure maths for the speedometer dial. No DOM, so it is unit tested. */

/** Top of the printed scale in km/h. The vehicle's absolute clamp is 60 m/s (216 km/h), so the needle never pins. */
export const SPEEDO_MAX_KMH = 240;
/** The dial sweeps 240 degrees: from -120 (bottom left) through 0 (straight up) to +120 (bottom right). */
export const SPEEDO_SWEEP_DEG = 240;
export const SPEEDO_MAJOR_STEP = 40;
export const SPEEDO_MINOR_STEP = 20;
/** The red zone at the top of the scale starts here. */
export const SPEEDO_REDLINE_KMH = 200;

export function msToKmh(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, ms * 3.6) : 0;
}

/** Needle angle in degrees from straight up. Clamped to the scale, 0 km/h = -120, max = +120. */
export function speedToAngle(kmh: number): number {
  const k = Math.max(0, Math.min(SPEEDO_MAX_KMH, Number.isFinite(kmh) ? kmh : 0));
  return -SPEEDO_SWEEP_DEG / 2 + (k / SPEEDO_MAX_KMH) * SPEEDO_SWEEP_DEG;
}

export interface DialTick {
  readonly kmh: number;
  readonly major: boolean;
}

export function dialTicks(): DialTick[] {
  const out: DialTick[] = [];
  for (let v = 0; v <= SPEEDO_MAX_KMH; v += SPEEDO_MINOR_STEP) out.push({ kmh: v, major: v % SPEEDO_MAJOR_STEP === 0 });
  return out;
}

/** Point on a circle around (cx, cy). Angle is degrees from straight up, clockwise. */
export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}
