/**
 * Vehicle tuning parameters. Units are SI (metres, seconds, radians).
 * The values are starting guesses from the Phase 2 plan, to be tuned on real devices in M2.5.
 */
export interface VehicleParams {
  // Geometry and mass distribution
  a: number; // CG to front axle, m
  b: number; // CG to rear axle, m
  k2: number; // yaw inertia per unit mass (radius of gyration squared), m^2
  wf: number; // static front weight fraction (rear = 1 - wf)
  // Tyres
  muF: number;
  muR: number;
  alphaPk: number; // slip angle at peak grip, rad
  slideFrac: number; // grip fraction when fully sliding
  // Handbrake
  hbRearMult: number; // rear grip multiplier while handbrake is held
  hbDown: number; // multiplier fall rate, 1/s
  hbUp: number; // multiplier recovery rate, 1/s
  aHb: number; // handbrake longitudinal deceleration, m/s^2
  // Friction circle (rear)
  kd: number;
  rhoMax: number;
  cMin: number;
  // Longitudinal
  aMax: number; // m/s^2
  power: number; // m^2/s^3 (acceleration * speed limit)
  uFloor: number; // m/s, floor for the power term
  throttleRate: number; // 1/s, how fast the smoothed throttle falls when the pedal is lifted
  throttleRise: number; // 1/s, how fast it builds when the pedal is pressed (slower than the release, so the push comes on progressively)
  launchFrac: number; // share of the drive acceleration available at a standstill; it builds to 1 by launchSpeed
  launchSpeed: number; // m/s
  cd: number; // quadratic drag
  crr: number; // rolling resistance, m/s^2
  brakeDecel: number;
  aRev: number;
  uRev: number; // reverse speed limit
  maxSpeed: number; // absolute clamp
  // Steering
  lockLow: number; // rad at low speed
  lockHigh: number; // rad at vRef
  vRef: number;
  steerIn: number; // 1/s
  steerOut: number; // 1/s
  steerExpo: number; // extra steering-curve exponent reached at high speed (0 = linear)
  csBoost: number;
  csBetaCap: number;
  csMax: number;
  // Load transfer (simplified: longitudinal only)
  ltk: number; // weight fraction moved to the rear per g of acceleration (about cg height / wheelbase)
  wfMin: number; // limits on the dynamic front weight fraction
  wfMax: number;
  // Progressive yaw stability assist
  stabAy: number; // lateral acceleration the tyres can support, as a fraction of min(muF, muR) g
  stabTol: number; // tolerated yaw-rate error before the assist acts, as a fraction of the grip-supported yaw rate
  stabGain: number; // yaw deceleration per rad/s of excess yaw rate, 1/s
  stabVLo: number; // assist fades in between these speeds, m/s
  stabVHi: number;
  stabBetaLo: number; // slip angle (rad) where deliberate drifting starts to lose its permission to slide
  stabBetaHi: number; // slip angle (rad) above which the assist is always full
  stabRise: number; // how fast the drift permission is granted, 1/s
  stabFallFast: number; // how fast it is withdrawn once the wheel is released, 1/s
  stabFallSlow: number; // how fast it fades while the driver is still steering, 1/s
  // Stability and low speed
  yawDamp: number;
  blendLo: number;
  blendHi: number;
  tauK: number;
  substeps: number;
}

export const DEFAULT_PARAMS: VehicleParams = {
  a: 1.3,
  b: 1.3,
  k2: 1.69,
  wf: 0.5,
  muF: 1.15,
  muR: 1.05,
  alphaPk: 0.14,
  slideFrac: 0.75,
  hbRearMult: 0.3,
  hbDown: 16,
  hbUp: 4,
  aHb: 4,
  kd: 0.5,
  rhoMax: 0.95,
  cMin: 0.5,
  aMax: 8,
  power: 150,
  uFloor: 1,
  throttleRate: 6,
  throttleRise: 2.5,
  launchFrac: 0.55,
  launchSpeed: 8,
  cd: 0.00273,
  crr: 0.15,
  brakeDecel: 11,
  aRev: 5,
  uRev: 9,
  maxSpeed: 60,
  lockLow: 0.54,
  lockHigh: 0.12,
  vRef: 35,
  steerIn: 4,
  steerOut: 7,
  steerExpo: 0.3,
  csBoost: 0.9,
  csBetaCap: 1,
  csMax: 0.7,
  ltk: 0.01,
  wfMin: 0.35,
  wfMax: 0.65,
  stabAy: 0.9,
  stabTol: 0.12,
  stabGain: 26,
  stabVLo: 5,
  stabVHi: 10,
  stabBetaLo: 0.7,
  stabBetaHi: 1.2,
  stabRise: 10,
  stabFallFast: 6,
  stabFallSlow: 1,
  yawDamp: 1.0,
  blendLo: 1.5,
  blendHi: 4.0,
  tauK: 0.05,
  substeps: 1,
};

export const GRAVITY = 9.81;

/** Slider metadata for the ?tune=1 panel. */
export const TUNABLE: ReadonlyArray<{ key: keyof VehicleParams; min: number; max: number; step: number }> = [
  { key: 'muF', min: 0.6, max: 1.8, step: 0.01 },
  { key: 'muR', min: 0.6, max: 1.8, step: 0.01 },
  { key: 'alphaPk', min: 0.05, max: 0.3, step: 0.005 },
  { key: 'slideFrac', min: 0.4, max: 1, step: 0.01 },
  { key: 'hbRearMult', min: 0.1, max: 0.8, step: 0.01 },
  { key: 'kd', min: 0, max: 1, step: 0.01 },
  { key: 'aMax', min: 3, max: 14, step: 0.1 },
  { key: 'power', min: 60, max: 300, step: 1 },
  { key: 'brakeDecel', min: 5, max: 18, step: 0.1 },
  { key: 'lockLow', min: 0.3, max: 0.75, step: 0.01 },
  { key: 'lockHigh', min: 0.04, max: 0.3, step: 0.005 },
  { key: 'steerExpo', min: 0, max: 1.5, step: 0.05 },
  { key: 'csBoost', min: 0, max: 1.3, step: 0.05 },
  { key: 'csMax', min: 0.3, max: 0.9, step: 0.01 },
  { key: 'yawDamp', min: 0, max: 3, step: 0.05 },
  { key: 'ltk', min: 0, max: 0.3, step: 0.01 },
  { key: 'stabGain', min: 0, max: 40, step: 0.1 },
  { key: 'stabTol', min: 0, max: 1, step: 0.05 },
  { key: 'k2', min: 0.8, max: 3, step: 0.05 },
];
