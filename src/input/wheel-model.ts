/**
 * Rotational steering wheel model. Pure maths, no DOM, so it is unit tested.
 *
 * The visual wheel follows the finger around the wheel centre and can turn a full circle each way (plus or minus 360 degrees).
 * The vehicle steering is a separate mapping: full lock at about plus or minus 135 degrees, clamped beyond that, so spinning the
 * wheel further cannot make the car uncontrollable. After release a critically damped spring brings the wheel back to the centre
 * in about a quarter of a second, and the steering value follows the wheel, so it returns smoothly to zero too.
 */

export const WHEEL_MAX_RAD = 2 * Math.PI; // +/- 360 degrees of visual rotation
export const FULL_LOCK_RAD = (135 * Math.PI) / 180; // wheel angle that gives full vehicle steering lock
/** Spring frequency. A critically damped spring settles to 2% in about 5.8 / omega seconds, so 23 gives about 0.25 s. */
export const RETURN_OMEGA = 23;
const MIN_RADIUS_FRACTION = 0.15; // finger movement this close to the centre gives no usable angle and is ignored

/** Smallest signed difference between two angles, in -PI..PI. */
export function angleDelta(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Angle of a point around a centre: 0 at the top, increasing clockwise on screen (y grows downwards). */
export function pointAngle(dx: number, dy: number): number {
  return Math.atan2(dx, -dy);
}

/** Vehicle steering (-1..1) for a wheel angle in radians. Linear up to full lock, then clamped. */
export function steerFromAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  return Math.max(-1, Math.min(1, angle / FULL_LOCK_RAD));
}

export class WheelModel {
  /** Visual wheel angle in radians, clamped to plus or minus WHEEL_MAX_RAD. */
  angle = 0;
  private velocity = 0;
  private held = false;
  private lastRaw = 0;
  private fingerUnwrapped = 0;
  private offset = 0;
  private lastMs = -1;

  get grabbed(): boolean {
    return this.held;
  }

  /** Vehicle steering from the current wheel angle. */
  get steer(): number {
    return steerFromAngle(this.angle);
  }

  /** A finger touched the wheel at dx, dy from its centre. The wheel keeps its current angle: no jump, even mid-return. */
  grab(dx: number, dy: number): void {
    this.held = true;
    this.velocity = 0;
    this.lastRaw = pointAngle(dx, dy);
    this.fingerUnwrapped = this.lastRaw;
    this.offset = this.angle - this.fingerUnwrapped;
  }

  /** The finger moved to dx, dy from the wheel centre. radius is the wheel radius, used to ignore the dead centre. */
  drag(dx: number, dy: number, radius: number): void {
    if (!this.held) return;
    if (Math.hypot(dx, dy) < radius * MIN_RADIUS_FRACTION) return;
    const raw = pointAngle(dx, dy);
    this.fingerUnwrapped += angleDelta(this.lastRaw, raw); // crossing the +/-PI boundary adds a small step, never a 2PI jump
    this.lastRaw = raw;
    let a = this.fingerUnwrapped + this.offset;
    if (a > WHEEL_MAX_RAD || a < -WHEEL_MAX_RAD) {
      a = Math.max(-WHEEL_MAX_RAD, Math.min(WHEEL_MAX_RAD, a));
      this.offset = a - this.fingerUnwrapped; // at the stop: reversing the finger turns the wheel back at once
    }
    this.angle = a;
  }

  release(): void {
    this.held = false;
    this.velocity = 0;
  }

  /** Advance the return spring to the time nowMs. Safe to call several times per frame: it only moves by the elapsed time. */
  step(nowMs: number): void {
    const dt = this.lastMs < 0 ? 0 : Math.max(0, Math.min(0.1, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    if (this.held || dt === 0) return;
    this.advance(dt);
  }

  /** Critically damped spring towards 0, exact for any dt. */
  advance(dt: number): void {
    if (this.angle === 0 && this.velocity === 0) return;
    const w = RETURN_OMEGA;
    const x0 = this.angle;
    const v0 = this.velocity;
    const e = Math.exp(-w * dt);
    const c = v0 + w * x0;
    this.angle = (x0 + c * dt) * e;
    this.velocity = (v0 - w * c * dt) * e;
    if (Math.abs(this.angle) < 1e-4 && Math.abs(this.velocity) < 1e-3) {
      this.angle = 0;
      this.velocity = 0;
    }
  }

  /** Put the wheel at rest in the centre. */
  reset(): void {
    this.angle = 0;
    this.velocity = 0;
    this.held = false;
    this.lastMs = -1;
  }
}
