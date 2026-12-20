import type { InputState } from './types';

export type ButtonId = 'left' | 'right' | 'accel' | 'brake' | 'handbrake' | 'pause' | 'reset';

const STEER: ReadonlySet<ButtonId> = new Set<ButtonId>(['left', 'right']);

/**
 * Pure multi-touch bookkeeping: which pointer is on which on-screen button.
 * No DOM, so the simultaneous-touch rules can be tested in Node.
 * A pointer with button null is touching empty screen; it is tracked but does nothing.
 */
export class TouchTracker {
  readonly pointers = new Map<number, ButtonId | null>();
  private resetQueued = false;
  private pauseQueued = false;

  down(id: number, button: ButtonId | null): void {
    this.pointers.set(id, button);
    if (button === 'reset') this.resetQueued = true;
    else if (button === 'pause') this.pauseQueued = true;
  }

  /** A finger may slide between the two steering buttons. All other buttons stay with the pointer that pressed them. */
  move(id: number, button: ButtonId | null): void {
    const cur = this.pointers.get(id);
    if (cur === undefined || cur === null) return;
    if (STEER.has(cur) && button !== null && STEER.has(button) && button !== cur) this.pointers.set(id, button);
  }

  up(id: number): void {
    this.pointers.delete(id);
  }

  /** Release everything, for example on blur, orientation change or fullscreen change. */
  clear(): void {
    this.pointers.clear();
    this.resetQueued = false;
    this.pauseQueued = false;
  }

  held(button: ButtonId): boolean {
    for (const b of this.pointers.values()) if (b === button) return true;
    return false;
  }

  /** Buttons currently held, in a fixed order. */
  heldSet(): ButtonId[] {
    const order: ButtonId[] = ['left', 'right', 'accel', 'brake', 'handbrake'];
    return order.filter((b) => this.held(b));
  }

  /** Add this device's input into the shared state (same contract as the keyboard). */
  fill(state: InputState): void {
    const steer = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    if (Math.abs(steer) > Math.abs(state.steer)) state.steer = steer;
    if (this.held('accel')) state.throttle = 1;
    if (this.held('brake')) state.brake = 1;
    if (this.held('handbrake')) state.handbrake = true;
    if (this.resetQueued) state.resetPressed = true;
    if (this.pauseQueued) state.pausePressed = true;
    this.resetQueued = false;
    this.pauseQueued = false;
  }
}
