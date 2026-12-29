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

/** The four player cameras, in the order the button and the C key cycle through them. There is no drone camera. */
export const CAMERA_MODES = ['chase', 'official', 'cockpit', 'hood'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];
export const DEFAULT_CAMERA_MODE: CameraMode = 'chase';
export const CAMERA_LABEL: Record<CameraMode, string> = { chase: 'Chase', official: 'Official', cockpit: 'Cockpit', hood: 'Hood' };

/** Chase -> Official -> Cockpit -> Hood -> Chase. */
export function nextCameraMode(m: CameraMode): CameraMode {
  return CAMERA_MODES[(CAMERA_MODES.indexOf(m) + 1) % CAMERA_MODES.length];
}

/** Official: a closer third-person camera behind the car. The car fills more of the screen than in Chase. */
export const OFFICIAL_CAMERA: CameraParams = {
  back: 4.7,
  up: 1.7,
  lookAhead: 3.2,
  lookHeight: 0.9,
  followRate: 7,
  travelBlend: 0.55,
  fovLow: 58,
  fovHigh: 66,
};

/**
 * Cameras fixed to the car (Cockpit, Hood). Offsets are in metres in the car's own frame at scale 1: forward from the model
 * origin, left of the centre line, up from the ground. The GT-R is left-hand drive; its steering wheel centre is 0.32 m ahead of the
 * origin, 0.35 m left of the centre line and 0.78 m above the ground (read from the supplied model).
 */
export interface SeatPose {
  forward: number;
  left: number;
  up: number;
  /** Where the view points, ahead of the camera (m) and at what height. */
  aimAhead: number;
  aimUp: number;
  fovLow: number;
  fovHigh: number;
  /** Camera near plane (m). Close to the dashboard the default would cut it away. */
  near: number;
}

export const COCKPIT_POSE: SeatPose = { forward: 0.12, left: 0.35, up: 1.08, aimAhead: 30, aimUp: -3.6, fovLow: 80, fovHigh: 86, near: 0.06 };
export const HOOD_POSE: SeatPose = { forward: 1.1, left: 0, up: 1.32, aimAhead: 30, aimUp: 1.05, fovLow: 66, fovHigh: 74, near: 0.1 };

/** How long a switch between two cameras takes. */
export const CAMERA_TRANSITION_S = 0.45;

function wrap(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

interface Pose {
  x: number;
  y: number;
  z: number;
  lx: number;
  ly: number;
  lz: number;
  fov: number;
}

/** Camera maths for the four modes. Pure: no Three.js, so it can be tested in Node. */
export class CameraRig {
  yaw = 0;
  fov = DEFAULT_CAMERA.fovLow;
  x = 0;
  y = DEFAULT_CAMERA.up;
  z = 0;
  lookX = 0;
  lookY = DEFAULT_CAMERA.lookHeight;
  lookZ = 0;
  /** Near plane the current mode wants (m); 0 means no override: the map's own near plane applies. */
  near = 0;
  /** Visual scale of the car: the seat offsets grow with it. */
  carScale = 1;

  private _mode: CameraMode = DEFAULT_CAMERA_MODE;
  private blend = CAMERA_TRANSITION_S; // seconds into the current transition; at CAMERA_TRANSITION_S the transition is over
  private readonly from: Pose = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 60 };
  private readonly to: Pose = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, fov: 60 };
  private chaseParams: CameraParams;

  constructor(readonly params: CameraParams = DEFAULT_CAMERA) {
    this.chaseParams = params;
  }

  get mode(): CameraMode {
    return this._mode;
  }

  /** True while the camera is blending from the previous mode. */
  get transitioning(): boolean {
    return this.blend < CAMERA_TRANSITION_S;
  }

  /** Switch camera. The view eases from where it is now to the new mode, so nothing jumps. Does not touch the car. */
  setMode(m: CameraMode): void {
    if (m === this._mode) return;
    this.from.x = this.x;
    this.from.y = this.y;
    this.from.z = this.z;
    this.from.lx = this.lookX;
    this.from.ly = this.lookY;
    this.from.lz = this.lookZ;
    this.from.fov = this.fov;
    this._mode = m;
    this.blend = 0;
  }

  private get cur(): CameraParams {
    return this._mode === 'official' ? OFFICIAL_CAMERA : this.chaseParams;
  }

  private seat(): SeatPose | null {
    return this._mode === 'cockpit' ? COCKPIT_POSE : this._mode === 'hood' ? HOOD_POSE : null;
  }

  /** Snap to the car with no smoothing, for example after a reset. Also ends any transition. */
  snap(px: number, pz: number, psi: number): void {
    this.yaw = psi;
    this.blend = CAMERA_TRANSITION_S;
    this.fovS = this.seat()?.fovLow ?? this.cur.fovLow;
    this.compute(px, pz, psi, this.fovS, this.to);
    this.apply(this.to);
  }

  /** Back to the default (Chase) camera with no transition. Called at the start of each driving session. */
  reset(): void {
    this._mode = DEFAULT_CAMERA_MODE;
    this.blend = CAMERA_TRANSITION_S;
  }

  /**
   * px, pz, psi: interpolated car pose. u, w: body-frame velocity. frameDt: real frame time in seconds.
   * Above about 5 m/s the chase yaw leans from the heading toward the travel direction, so in a
   * drift you see where the car is going and not only where its nose points. Cockpit and Hood look
   * exactly along the car, because they are part of it.
   */
  update(frameDt: number, px: number, pz: number, psi: number, u: number, w: number): void {
    const dt = clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, 0.1);
    const speed = Math.hypot(u, w);
    let target = psi;
    if (u > 0) {
      const vx = u * Math.sin(psi) - w * Math.cos(psi);
      const vz = u * Math.cos(psi) + w * Math.sin(psi);
      const course = Math.atan2(vx, vz);
      target = psi + wrap(course - psi) * this.cur.travelBlend * smoothstep(5, 10, speed);
    }
    // Exponential smoothing by real frame time, so it feels the same at 30 or 60 FPS.
    const rate = this.cur.followRate;
    const k = 1 - Math.exp(-rate * dt);
    this.yaw = wrap(this.yaw + wrap(target - this.yaw) * k);

    const seat = this.seat();
    const fovLow = seat ? seat.fovLow : this.cur.fovLow;
    const fovHigh = seat ? seat.fovHigh : this.cur.fovHigh;
    const fovTarget = fovLow + (fovHigh - fovLow) * smoothstep(10, 35, speed);
    this.fovS += (fovTarget - this.fovS) * k; // eased with the same smoothing as the yaw
    this.compute(px, pz, psi, this.fovS, this.to);
    if (this.blend < CAMERA_TRANSITION_S) {
      this.blend = Math.min(CAMERA_TRANSITION_S, this.blend + dt);
      const t = smoothstep(0, 1, this.blend / CAMERA_TRANSITION_S);
      const f = this.from;
      const o = this.to;
      this.x = f.x + (o.x - f.x) * t;
      this.y = f.y + (o.y - f.y) * t;
      this.z = f.z + (o.z - f.z) * t;
      this.lookX = f.lx + (o.lx - f.lx) * t;
      this.lookY = f.ly + (o.ly - f.ly) * t;
      this.lookZ = f.lz + (o.lz - f.lz) * t;
      this.fov = f.fov + (o.fov - f.fov) * t;
    } else {
      this.apply(this.to); // fixed to the car (or already eased): no extra lag
    }
    this.near = seat ? seat.near : 0;
  }

  private fovS = DEFAULT_CAMERA.fovLow;

  private apply(p: Pose): void {
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.lookX = p.lx;
    this.lookY = p.ly;
    this.lookZ = p.lz;
    this.fov = p.fov;
  }

  /** The pose the current mode wants right now. */
  private compute(px: number, pz: number, psi: number, fov: number, out: Pose): void {
    const seat = this.seat();
    if (seat) {
      const s = this.carScale;
      const fx = Math.sin(psi);
      const fz = Math.cos(psi);
      const lx = Math.cos(psi); // car's left in world X, Z is -sin
      const lz = -Math.sin(psi);
      out.x = px + fx * seat.forward * s + lx * seat.left * s;
      out.z = pz + fz * seat.forward * s + lz * seat.left * s;
      out.y = seat.up * s;
      out.lx = out.x + fx * seat.aimAhead;
      out.lz = out.z + fz * seat.aimAhead;
      out.ly = seat.aimUp * s;
    } else {
      const p = this.cur;
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      out.x = px - fx * p.back;
      out.y = p.up;
      out.z = pz - fz * p.back;
      out.lx = px + fx * p.lookAhead;
      out.ly = p.lookHeight;
      out.lz = pz + fz * p.lookAhead;
    }
    out.fov = fov;
  }
}
