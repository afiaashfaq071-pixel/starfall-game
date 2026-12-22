import type { EffectiveQuality } from '../maps/map-quality';
import type { MapDefinition } from '../maps/types';

/** Concrete renderer values for one map at one quality. Pure, so it can be unit tested without WebGL. */
export interface RenderSettings {
  cameraNear: number;
  cameraFar: number;
  fogNear: number;
  fogFar: number;
  shadowsEnabled: boolean;
  /** Shadow map resolution in pixels (0 when off). */
  shadowMapSize: number;
  /** Soft (PCF soft) filtering instead of plain PCF. */
  shadowSoft: boolean;
  /** Half-width in metres of the area around the car that receives shadows. */
  shadowExtent: number;
}

export function renderSettings(def: Pick<MapDefinition, 'sky'>, q: EffectiveQuality): RenderSettings {
  const cameraFar = q.drawDistance;
  // A longer far plane needs a longer near plane or distant flat surfaces (grid on ground) flicker from depth precision.
  const cameraNear = Math.max(0.3, (0.3 * cameraFar) / 400);
  const fogFar = Math.min(def.sky.fogFar * q.visibilityScale, cameraFar * 0.9);
  const fogNear = Math.min(def.sky.fogNear * q.visibilityScale, fogFar * 0.95);
  const on = q.shadowQuality !== 'off';
  return {
    cameraNear,
    cameraFar,
    fogNear,
    fogFar,
    shadowsEnabled: on,
    shadowMapSize: !on ? 0 : q.shadowQuality === 'high' ? 2048 : 1024,
    shadowSoft: q.shadowQuality === 'high',
    shadowExtent: q.shadowQuality === 'high' ? 55 : 40,
  };
}
