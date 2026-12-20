import { clamp, smoothstep } from './mathx';

export interface CameraParams {
  back: number; // m behind the car
  up: number; // m above the ground
  lookAhead: number; // m ahead of the car that the camera looks at
  lookHeight: number;
  followRate: number; // 1/s, how fast the camera yaw follows its target
  travelBlend: number; // 0..1, how much the camera leans toward the travel direction at speed
  fovLow: number;
  fovHigh: number;
}

export const DEFAULT_CAMERA: CameraParams = {
  back: 7,
  up: 2.8,
  lookAhead: 4,
  lookHeight: 1,
  followRate: 6,
  travelBlend: 0.65,
  fovLow: 60,
  fovHigh: 68,
};

function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Third-person chase camera maths. Pure: no Three.js, so it can be tested in Node. */
export class CameraRig {
  yaw = 0;
  fov = DEFAULT_CAMERA.fovLow;
  x = 0;
  y = DEFAULT_CAMERA.up;
  z = 0;
  lookX = 0;
  lookY = DEFAULT_CAMERA.lookHeight;
  lookZ = 0;

  constructor(readonly params: CameraParams = DEFAULT_CAMERA) {}

  /** Snap to the car with no smoothing, for example after a reset. */
  snap(px: number, pz: number, psi: number): void {
    this.yaw = psi;
    this.fov = this.params.fovLow;
    this.place(px, pz);
  }

  /**
   * px, pz, psi: interpolated car pose. u, w: body-frame velocity. frameDt: real frame time in seconds.
   * Above about 5 m/s the camera yaw leans from the heading toward the travel direction, so in a
   * drift you see where the car is going and not only where its nose points.
   */
  update(frameDt: number, px: number, pz: number, psi: number, u: number, w: number): void {
    const dt = clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, 0.1);
    const speed = Math.hypot(u, w);
    let target = psi;
    if (u > 0) {
      const vx = u * Math.sin(psi) - w * Math.cos(psi);
      const vz = u * Math.cos(psi) + w * Math.sin(psi);
      const course = Math.atan2(vx, vz);
      target = psi + wrap(course - psi) * this.params.travelBlend * smoothstep(5, 10, speed);
    }
    // Exponential smoothing by real frame time, so it feels the same at 30 or 60 FPS.
    const k = 1 - Math.exp(-this.params.followRate * dt);
    this.yaw = wrap(this.yaw + wrap(target - this.yaw) * k);
    const fovTarget = this.params.fovLow + (this.params.fovHigh - this.params.fovLow) * smoothstep(10, 35, speed);
    this.fov += (fovTarget - this.fov) * k;
    this.place(px, pz);
  }

  private place(px: number, pz: number): void {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.x = px - fx * this.params.back;
    this.y = this.params.up;
    this.z = pz - fz * this.params.back;
    this.lookX = px + fx * this.params.lookAhead;
    this.lookY = this.params.lookHeight;
    this.lookZ = pz + fz * this.params.lookAhead;
  }
}
