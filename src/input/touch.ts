import type { InputSource, InputState } from './types';

/**
 * Placeholder for the on-screen multi-touch controls (steer, throttle, brake,
 * handbrake). Phase 1 only fixes where they plug in. The pointer handling,
 * layout and the simultaneous-touch tests are Phase 2 work, so this source
 * deliberately adds nothing to the input state yet.
 */
export class TouchSource implements InputSource {
  constructor(readonly element: HTMLElement) {}

  update(_state: InputState): void {
    // Phase 2: translate active pointers into steer / throttle / brake / handbrake.
  }

  reset(): void {
    // Phase 2: clear tracked pointers.
  }

  dispose(): void {
    // Phase 2: remove pointer listeners.
  }
}
