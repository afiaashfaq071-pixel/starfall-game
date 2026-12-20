/** One shared description of driver input, whatever device produced it. */
export interface InputState {
  /** -1 (left) to 1 (right). */
  steer: number;
  /** 0 to 1. */
  throttle: number;
  /** 0 to 1. */
  brake: number;
  handbrake: boolean;
  /** One-shot: true for the single physics step after the key or button was pressed. */
  resetPressed: boolean;
  pausePressed: boolean;
}

/**
 * An input device. update() adds its current values into the shared state, so
 * several sources (keyboard, touch, later gamepad) can run at once.
 */
export interface InputSource {
  update(state: InputState): void;
  /** Release listeners and clear held inputs. */
  dispose(): void;
  /** Clear held inputs, for example when the page loses focus. */
  reset(): void;
}
