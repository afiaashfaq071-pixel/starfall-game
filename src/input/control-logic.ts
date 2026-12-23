import type { ButtonId } from './touch-tracker';
import type { ControlLayout } from '../save/settings';

/** Button ids that are shown for each layout. Brake, accelerator, pause and reset are always shown. */
export function idsForLayout(layout: ControlLayout): ButtonId[] {
  const steer: ButtonId[] = layout === 'steering' ? ['wheel'] : ['left', 'right'];
  return [...steer, 'brake', 'accel', 'pause', 'reset'];
}


/** Map a normalised wheel offset (-1..1 and beyond) to steering: dead zone near the centre, then linear, clamped. */
export function wheelValue(offset: number, deadZone = 0.08): number {
  if (!Number.isFinite(offset)) return 0;
  const a = Math.abs(offset);
  if (a <= deadZone) return 0;
  return Math.sign(offset) * Math.min(1, (a - deadZone) / (1 - deadZone));
}
