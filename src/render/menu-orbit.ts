/**
 * Manual view control for the main-menu car (pure logic, unit tested).
 * Dragging left/right turns the car around its vertical axis; dragging up/down changes the viewing angle (camera height angle),
 * within limits. While the player interacts, automatic rotation is paused. After IDLE_S seconds without touch it resumes
 * smoothly from wherever the car was left, and the viewing angle eases back to the default.
 */
export const IDLE_S = 2.5;
export const AUTO_RATE = 0.35; // rad/s, same turntable speed as before
export const YAW_PER_PX = 0.009;
export const PITCH_PER_PX = 0.0035;
/** Camera elevation offset limits in radians relative to the default view (about -5 deg to +25 deg). */
export const PITCH_MIN = -0.09;
export const PITCH_MAX = 0.44;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class MenuOrbit {
  /** Car heading offset (radians), already smoothed. */
  yaw = 0.6;
  /** Camera elevation offset (radians), already smoothed. */
  pitch = 0;
  private yawTarget = 0.6;
  private pitchTarget = 0;
  private idle = IDLE_S;
  private held = false;

  /** True while the automatic turntable is turning the car. */
  get autoActive(): boolean {
    return !this.held && this.idle >= IDLE_S;
  }
  get dragging(): boolean {
    return this.held;
  }

  begin(): void {
    this.held = true;
    this.idle = 0;
  }

  /** dx, dy in CSS pixels since the last event. Right drag turns the car to the right; dragging down raises the camera. */
  drag(dx: number, dy: number): void {
    this.idle = 0;
    this.yawTarget += dx * YAW_PER_PX;
    this.pitchTarget = clamp(this.pitchTarget + dy * PITCH_PER_PX, PITCH_MIN, PITCH_MAX);
  }

  end(): void {
    this.held = false;
    this.idle = 0;
  }

  update(dt: number): void {
    const d = Math.min(Math.max(dt, 0), 0.1);
    if (!this.held) this.idle += d;
    if (this.autoActive) {
      this.yawTarget += AUTO_RATE * d;
      // The viewing angle drifts back to the default once the player lets go for a while.
      this.pitchTarget += (0 - this.pitchTarget) * (1 - Math.exp(-d * 1.5));
    }
    const k = 1 - Math.exp(-d * 14);
    this.yaw += (this.yawTarget - this.yaw) * (this.autoActive ? 1 : k);
    this.pitch += (this.pitchTarget - this.pitch) * k;
  }

  reset(): void {
    this.yaw = this.yawTarget = 0.6;
    this.pitch = this.pitchTarget = 0;
    this.idle = IDLE_S;
    this.held = false;
  }
}
