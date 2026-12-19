/** One shared description of driver input, whatever device produced it. */
export interface InputState {
  /** -1 (left) to 1 (right). */
  steer: number;
  /** 0 to 1. */
  throttle: number;
  /** 0 to 1. */
  brake: number;
  handbrake: boolean;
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
