import type { InputSource, InputState } from './types';

/** Combines all input sources into one reusable state object (no per-frame allocation). */
export class InputManager {
  readonly state: InputState = {
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    resetPressed: false,
    pausePressed: false,
  };
  private readonly sources: InputSource[] = [];

  add(source: InputSource): void {
    this.sources.push(source);
  }

  /** Call once per physics step. */
  poll(): InputState {
    const s = this.state;
    s.steer = 0;
    s.throttle = 0;
    s.brake = 0;
    s.handbrake = false;
    s.resetPressed = false;
    s.pausePressed = false;
    for (const src of this.sources) src.update(s);
    return s;
  }

  resetAll(): void {
    for (const src of this.sources) src.reset();
  }

  dispose(): void {
    for (const src of this.sources) src.dispose();
    this.sources.length = 0;
  }
}
