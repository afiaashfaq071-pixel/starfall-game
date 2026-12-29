/**
 * Display-only automatic gearbox and rev counter for the HUD. It reads the car's speed and never feeds anything back into the physics,
 * so top speed, acceleration and handling are exactly what they were. Five forward gears: the engine revs climb through each gear, drop at
 * the shift and climb again, like a real car. Pure and Node-testable.
 */
/** Speed (km/h) at which each gear reaches the shift rpm. Gear 5 tops out near the car's top speed (about 135 km/h). */
export const GEAR_SPEED_AT_REDLINE_KMH = [40, 66, 92, 118, 146] as const;
export const RPM_IDLE = 900;
export const RPM_REDLINE = 7000;
export const RPM_DIAL_MAX = 8000;
/** Shift up above this fraction of the gear's top speed, down below this fraction of it (a wide gap, so it never hunts). */
export const UPSHIFT_AT = 0.93;
export const DOWNSHIFT_AT = 0.37;
/** Minimum time between two shifts (seconds). */
export const SHIFT_HOLD_S = 0.3;

export type GearLabel = '1' | '2' | '3' | '4' | '5' | 'R';

export class Gearbox {
  gear = 1;
  rpm = RPM_IDLE;
  reverse = false;
  /** Counts every gear change, so a caller can notice a shift (for the tail-light blink). */
  shifts = 0;
  private since = 1;

  /** kmh: speed along the car (>= 0); backwards: the car is rolling in reverse. dt: seconds since the last call. */
  update(kmh: number, dt: number, backwards = false): void {
    const speed = Number.isFinite(kmh) ? Math.max(0, kmh) : 0;
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.5) : 0;
    this.since += step;
    this.reverse = backwards && speed > 0.5;
    if (this.reverse) this.gear = 1;
    else {
      const top = GEAR_SPEED_AT_REDLINE_KMH;
      if (this.since >= SHIFT_HOLD_S) {
        if (this.gear < top.length && speed > top[this.gear - 1] * UPSHIFT_AT) {
          this.gear++;
          this.shifts++;
          this.since = 0;
        } else if (this.gear > 1 && speed < top[this.gear - 1] * DOWNSHIFT_AT) {
          this.gear--;
          this.shifts++;
          this.since = 0;
        }
      }
    }
    const target = Math.max(RPM_IDLE, (speed / GEAR_SPEED_AT_REDLINE_KMH[this.gear - 1]) * RPM_REDLINE);
    const k = 1 - Math.exp(-9 * step);
    this.rpm += (Math.min(target, RPM_DIAL_MAX) - this.rpm) * k;
  }

  get label(): GearLabel {
    return this.reverse ? 'R' : (String(this.gear) as GearLabel);
  }
}

/** Needle angle for an rpm value on a dial that sweeps 240 degrees (-120 .. +120 from straight up). */
export function rpmToAngle(rpm: number): number {
  const r = Math.max(0, Math.min(RPM_DIAL_MAX, Number.isFinite(rpm) ? rpm : 0));
  return -120 + (r / RPM_DIAL_MAX) * 240;
}
