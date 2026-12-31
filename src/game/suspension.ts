/**
 * Visual body suspension. The car body sits on springs: it leans out of a turn, dips its nose when braking and squats when accelerating,
 * rides over bumps and crests and settles afterwards. This is drawing only. Nothing here is read by the vehicle physics, collision or
 * handling, and the wheels are kept on the road by the renderer (see CarView.setBody).
 *
 * Three independent spring-damper systems (roll, pitch, heave). Roll and pitch are driven by the car's own acceleration; heave is driven by
 * the vertical acceleration of the road under the car, so a steady slope does nothing and a crest or a dip makes the body move.
 */
export interface SuspensionTuning {
  /** Natural frequency (Hz) and damping ratio of each mode. */
  rollHz: number;
  rollZeta: number;
  pitchHz: number;
  pitchZeta: number;
  heaveHz: number;
  heaveZeta: number;
  /** Radians of lean per m/s^2 of lateral acceleration, and of pitch per m/s^2 of longitudinal acceleration. */
  rollGain: number;
  pitchGain: number;
  /** Hard limits so no input can ever tip the body past a believable range. */
  maxRoll: number;
  maxPitch: number;
  maxHeave: number;
}

/** About 3 degrees of lean at 1 g of cornering and 2 degrees of pitch at 1 g of braking, at the natural frequencies below. */
export const DEFAULT_SUSPENSION: SuspensionTuning = {
  rollHz: 1.6,
  rollZeta: 0.38,
  pitchHz: 1.4,
  pitchZeta: 0.4,
  heaveHz: 1.9,
  heaveZeta: 0.35,
  rollGain: 0.0054,
  pitchGain: 0.0036,
  maxRoll: 0.07,
  maxPitch: 0.05,
  maxHeave: 0.1,
};

const TAU = Math.PI * 2;
const MAX_STEP = 1 / 120;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export class BodySuspension {
  /** Roll about the car's forward axis, radians. Positive lifts the left side (a lean to the right, as in a left turn). */
  roll = 0;
  /** Rotation about the car's side axis, radians. Positive tips the nose down. */
  pitch = 0;
  /** Body height relative to the road, metres. */
  heave = 0;
  private vRoll = 0;
  private vPitch = 0;
  private vHeave = 0;
  private uPrev = Number.NaN;
  private yPrev = Number.NaN;
  private vyF = 0;
  private vyPrev = 0;
  private axF = 0;
  private ayGF = 0;

  constructor(readonly tuning: SuspensionTuning = DEFAULT_SUSPENSION) {}

  reset(): void {
    this.roll = this.pitch = this.heave = 0;
    this.vRoll = this.vPitch = this.vHeave = 0;
    this.uPrev = this.yPrev = Number.NaN;
    this.vyF = this.vyPrev = this.axF = this.ayGF = 0;
  }

  /**
   * Advance by dt seconds. u: forward speed (m/s), r: yaw rate (rad/s) in the vehicle's own convention, where positive turns right, groundY: road height under the car (m).
   * Call once per drawn frame. A large dt or a jump in ground height (a respawn) restarts the springs instead of kicking the body.
   */
  update(dt: number, u: number, r: number, groundY: number): void {
    if (!(dt > 1e-5) || !Number.isFinite(u) || !Number.isFinite(r) || !Number.isFinite(groundY)) return;
    const t = this.tuning;
    if (dt > 0.25 || Number.isNaN(this.uPrev) || Math.abs(groundY - this.yPrev) > 2.5 || Math.abs(u - this.uPrev) > 30) {
      this.reset();
      this.uPrev = u;
      this.yPrev = groundY;
      return;
    }
    // inputs, lightly smoothed so one noisy frame cannot kick the body
    const k = Math.min(1, dt / 0.04);
    this.axF += (clamp((u - this.uPrev) / dt, -14, 14) - this.axF) * k;
    const vy = (groundY - this.yPrev) / dt;
    this.vyF += (vy - this.vyF) * k;
    this.ayGF += (clamp((this.vyF - this.vyPrev) / dt, -30, 30) - this.ayGF) * k;
    this.vyPrev = this.vyF;
    this.uPrev = u;
    this.yPrev = groundY;
    const aLat = clamp(-u * r, -14, 14); // acceleration towards the left: a right turn (r > 0) pulls to the right, so the sign flips
    const rollTarget = t.rollGain * aLat;
    const pitchTarget = -t.pitchGain * this.axF;
    const wR = TAU * t.rollHz;
    const wP = TAU * t.pitchHz;
    const wH = TAU * t.heaveHz;
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(left, MAX_STEP);
      left -= h;
      this.vRoll += (wR * wR * (rollTarget - this.roll) - 2 * t.rollZeta * wR * this.vRoll) * h;
      this.roll += this.vRoll * h;
      this.vPitch += (wP * wP * (pitchTarget - this.pitch) - 2 * t.pitchZeta * wP * this.vPitch) * h;
      this.pitch += this.vPitch * h;
      this.vHeave += (-wH * wH * this.heave - 2 * t.heaveZeta * wH * this.vHeave - this.ayGF) * h;
      this.heave += this.vHeave * h;
    }
    this.roll = clamp(this.roll, -t.maxRoll, t.maxRoll);
    this.pitch = clamp(this.pitch, -t.maxPitch, t.maxPitch);
    this.heave = clamp(this.heave, -t.maxHeave, t.maxHeave);
  }
}
