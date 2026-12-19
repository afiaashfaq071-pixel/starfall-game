// Phase 1 keeps quality deliberately minimal: one tier, LOW, the default on
// both minimum devices. Medium and High are reserved names only; they are
// added after Phase 3 real-device measurements, not before.

export interface QualityTier {
  readonly name: 'low';
  /** Upper limit for devicePixelRatio. Fill rate is the first bottleneck on phones. */
  readonly maxPixelRatio: number;
  /** Render cap in frames per second. 0 means uncapped (PC testing only). */
  readonly targetFps: number;
}

export const LOW: QualityTier = {
  name: 'low',
  maxPixelRatio: 1,
  targetFps: 30,
};

/** `?fps=30|60|0` overrides the render cap for testing; everything else stays on LOW. */
export function resolveTier(search: string): QualityTier {
  const raw = new URLSearchParams(search).get('fps');
  if (raw === null) return LOW;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 240) return LOW;
  return { ...LOW, targetFps: Math.round(n) };
}
