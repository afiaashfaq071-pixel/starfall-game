import type { InputSource, InputState } from './types';

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const THROTTLE = ['ArrowUp', 'KeyW'];
const BRAKE = ['ArrowDown', 'KeyS'];
const HANDBRAKE = ['Space'];
const RESET = 'KeyR';
const PAUSE = 'Escape';
const HANDLED = new Set([...LEFT, ...RIGHT, ...THROTTLE, ...BRAKE, ...HANDBRAKE]);

export class KeyboardSource implements InputSource {
  private readonly down = new Set<string>();
  private resetQueued = false;
  private pauseQueued = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!e.repeat) {
      if (e.code === RESET) this.resetQueued = true;
      else if (e.code === PAUSE) this.pauseQueued = true;
    }
    if (!HANDLED.has(e.code)) return;
    e.preventDefault();
    this.down.add(e.code);
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!HANDLED.has(e.code)) return;
    e.preventDefault();
    this.down.delete(e.code);
  };
  private readonly onBlur = (): void => this.reset();
  private readonly onVisibility = (): void => {
    if (document.hidden) this.reset();
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private any(codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  update(state: InputState): void {
    const steer = (this.any(RIGHT) ? 1 : 0) - (this.any(LEFT) ? 1 : 0);
    if (Math.abs(steer) > Math.abs(state.steer)) state.steer = steer;
    if (this.any(THROTTLE)) state.throttle = 1;
    if (this.any(BRAKE)) state.brake = 1;
    if (this.any(HANDBRAKE)) state.handbrake = true;
    if (this.resetQueued) state.resetPressed = true;
    if (this.pauseQueued) state.pausePressed = true;
    this.resetQueued = false;
    this.pauseQueued = false;
  }

  reset(): void {
    this.down.clear();
    this.resetQueued = false;
    this.pauseQueued = false;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.reset();
  }
}
