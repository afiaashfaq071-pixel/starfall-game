import { approach, clamp, lerp, sign, smoothstep } from './mathx';
import { GRAVITY, type VehicleParams } from './params';

/** Driver input as the vehicle sees it. Matches the shared InputState fields it needs. */
export interface VehicleInput {
  steer: number; // -1 left .. 1 right
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: boolean;
}

/**
 * Body-frame vehicle state.
 * u forward speed (m/s), w lateral speed (right positive), r yaw rate (right positive, rad/s).
 * psi is the world heading: forward = (sin psi, cos psi), right = (-cos psi, sin psi).
 * Increasing psi turns the car left, so a positive r decreases psi.
 */
export interface VehicleState {
  x: number;
  z: number;
  psi: number;
  u: number;
  w: number;
  r: number;
  steerS: number; // smoothed steering input, -1..1
  throttleS: number; // smoothed throttle, 0..1
  hbMult: number; // rear grip multiplier from the handbrake
  delta: number; // actual front wheel angle, rad
  beta: number; // signed slip (drift) angle, rad
  faults: number; // count of non-finite recoveries; must stay 0
}

export function createState(): VehicleState {
  return { x: 0, z: 0, psi: 0, u: 0, w: 0, r: 0, steerS: 0, throttleS: 0, hbMult: 1, delta: 0, beta: 0, faults: 0 };
}

export function resetState(s: VehicleState, x = 0, z = 0, psi = 0): void {
  s.x = x;
  s.z = z;
  s.psi = psi;
  s.u = 0;
  s.w = 0;
  s.r = 0;
  s.steerS = 0;
  s.throttleS = 0;
  s.hbMult = 1;
  s.delta = 0;
  s.beta = 0;
}

export function copyState(from: VehicleState, to: VehicleState): void {
  to.x = from.x;
  to.z = from.z;
  to.psi = from.psi;
  to.u = from.u;
  to.w = from.w;
  to.r = from.r;
  to.steerS = from.steerS;
  to.throttleS = from.throttleS;
  to.hbMult = from.hbMult;
  to.delta = from.delta;
  to.beta = from.beta;
  to.faults = from.faults;
}

/** Saturating tyre curve: linear to the peak, then falling to the sliding fraction. */
export function tyreCurve(x: number, slideFrac: number): number {
  const ax = Math.abs(x);
  if (ax <= 1) return x;
  const t = Math.min((ax - 1) / 1.5, 1);
  const v = 1 - (1 - slideFrac) * (t * t * (3 - 2 * t));
  return x < 0 ? -v : v;
}

/** Engine acceleration for a full throttle at speed u. Never divides by zero. */
export function driveAccel(u: number, throttle: number, p: VehicleParams): number {
  return throttle * Math.min(p.aMax, p.power / Math.max(Math.abs(u), p.uFloor));
}

/**
 * Front wheel angle for the current steering and slide (base lock plus countersteer boost).
 * The slide is measured at the rear axle (w - b r), which is about zero in ordinary cornering
 * and large only when the rear is really sliding, so normal turns get no boost.
 */
export function wheelAngle(steerS: number, u: number, w: number, r: number, p: VehicleParams): number {
  const base = lerp(p.lockLow, p.lockHigh, smoothstep(0, 1, Math.abs(u) / p.vRef));
  const vRear = w - p.b * r;
  const betaR = Math.atan2(vRear, Math.max(u, 1));
  const c = u > 0 ? clamp(steerS * sign(vRear), 0, 1) * smoothstep(0, 1, u / 5) : 0;
  const lim = Math.min(base + p.csBoost * Math.min(Math.abs(betaR), p.csBetaCap) * c, Math.max(p.csMax, base));
  return steerS * lim;
}

/** Rear friction-circle factor. The radicand is in [1 - rhoMax^2, 1], so it cannot go negative. */
export function frictionCircle(axr: number, rearCapacity: number, p: VehicleParams): number {
  const demand = Number.isFinite(axr) && axr > 0 ? axr : 0;
  const rho = Math.min((p.kd * demand) / Math.max(rearCapacity, p.cMin), p.rhoMax);
  return Math.sqrt(1 - rho * rho);
}

function substep(s: VehicleState, inp: VehicleInput, p: VehicleParams, h: number): void {
  const steerIn = clamp(Number.isFinite(inp.steer) ? inp.steer : 0, -1, 1);
  const thr = clamp(Number.isFinite(inp.throttle) ? inp.throttle : 0, 0, 1);
  const brk = clamp(Number.isFinite(inp.brake) ? inp.brake : 0, 0, 1);
  const hb = inp.handbrake;

  // Smoothing of inputs.
  const toward = steerIn * s.steerS >= 0 && Math.abs(steerIn) > Math.abs(s.steerS);
  s.steerS = approach(s.steerS, steerIn, toward ? p.steerIn : p.steerOut, h);
  s.throttleS = approach(s.throttleS, thr, p.throttleRate, h);
  s.hbMult = approach(s.hbMult, hb ? p.hbRearMult : 1, hb ? p.hbDown : p.hbUp, h);

  const u = s.u;
  const w = s.w;
  const r = s.r;

  // Longitudinal: drive, brake, reverse, drag.
  let ax = 0;
  let driveMag = 0; // rear-driven acceleration magnitude, for the friction circle
  let decel = 0; // braking deceleration magnitude opposing motion
  let hbDecel = 0;

  if (thr > 0) {
    if (u >= -0.5) {
      const a = driveAccel(u, s.throttleS, p);
      ax += a;
      driveMag += a;
    } else {
      decel += thr * p.brakeDecel; // throttle while rolling backwards brakes first
    }
  }
  if (brk > 0) {
    if (u > 0.5) {
      decel += brk * p.brakeDecel;
    } else if (u <= 0.5) {
      const f = Math.max(0, 1 - (u / p.uRev) * (u / p.uRev));
      const a = brk * p.aRev * f;
      ax -= a;
      driveMag += a;
    }
  }
  if (hb && Math.abs(u) > 0.5) hbDecel = p.aHb * smoothstep(0.5, 2, Math.abs(u));

  const motionSign = sign(u);
  let opposing = decel + hbDecel;
  // Braking alone must stop the car, not push it backwards.
  if (opposing > 0 && ax * motionSign <= 0) {
    const maxStop = Math.abs(u) / h;
    if (opposing > maxStop) opposing = maxStop;
  }
  ax -= motionSign * opposing;
  ax -= p.cd * u * Math.abs(u) + p.crr * clamp(u / 0.5, -1, 1);

  // Steering and slip angles.
  const delta = wheelAngle(s.steerS, u, w, r, p);
  s.delta = delta;
  const cdl = Math.cos(delta);
  const sdl = Math.sin(delta);
  const vf = w + p.a * r;
  const vr = w - p.b * r;
  const alphaF = Math.atan2(vf * cdl - u * sdl, Math.max(Math.abs(u * cdl + vf * sdl), 1));
  const alphaR = Math.atan2(vr, Math.max(Math.abs(u), 1));

  // Axle forces as accelerations per unit total mass.
  const capF = p.muF * GRAVITY * p.wf;
  const capR = p.muR * s.hbMult * GRAVITY * (1 - p.wf);
  const axr = driveMag + (hb ? hbDecel : 0) + 0.3 * decel;
  const fc = frictionCircle(axr, capR, p);
  const ayF = -capF * tyreCurve(alphaF / p.alphaPk, p.slideFrac);
  const ayR = -capR * fc * tyreCurve(alphaR / p.alphaPk, p.slideFrac);

  // Semi-implicit Euler: velocities first, then positions with the new velocities.
  s.u = u + (ax - ayF * sdl + w * r) * h;
  s.w = w + (ayF * cdl + ayR - u * r) * h;
  s.r = r + ((p.a * ayF * cdl - p.b * ayR) / p.k2 - p.yawDamp * r) * h;

  // Low-speed kinematic blend, because slip angles are meaningless near standstill.
  const k = 1 - smoothstep(p.blendLo, p.blendHi, Math.abs(s.u));
  if (k > 0) {
    const rk = (s.u * Math.tan(delta)) / (p.a + p.b);
    const wk = p.b * rk;
    const lam = k * (1 - Math.exp(-h / p.tauK));
    s.r += (rk - s.r) * lam;
    s.w += (wk - s.w) * lam;
  }

  s.u = clamp(s.u, -p.maxSpeed, p.maxSpeed);

  if (!Number.isFinite(s.u + s.w + s.r)) {
    s.u = 0;
    s.w = 0;
    s.r = 0;
    s.faults++;
  }

  const sp = Math.sin(s.psi);
  const cp = Math.cos(s.psi);
  s.x += (s.u * sp - s.w * cp) * h;
  s.z += (s.u * cp + s.w * sp) * h;
  s.psi -= s.r * h;
  if (s.psi > Math.PI) s.psi -= 2 * Math.PI;
  else if (s.psi < -Math.PI) s.psi += 2 * Math.PI;
  s.beta = Math.atan2(s.w, Math.max(Math.abs(s.u), 1)) * (s.u >= 0 ? 1 : -1);
}

/** Advance the vehicle by dt seconds (one fixed physics step). */
export function stepVehicle(s: VehicleState, inp: VehicleInput, p: VehicleParams, dt: number): void {
  const n = Math.max(1, Math.floor(p.substeps));
  const h = dt / n;
  for (let i = 0; i < n; i++) substep(s, inp, p, h);
}
