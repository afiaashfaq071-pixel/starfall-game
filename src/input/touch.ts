import type { InputSource, InputState } from './types';
import { TouchTracker, type ButtonId } from './touch-tracker';

export interface TouchEventLog {
  t: number; // performance.now() ms
  type: string; // down, up, cancel, lostcapture, move-slide, clear:<reason>
  id: number;
  button: ButtonId | null;
  pointers: number;
}

/**
 * On-screen multi-touch input using Pointer Events. Every finger is tracked by its own pointer id,
 * so several buttons can be held at once. Anything that could leave a finger "stuck"
 * (cancel, lost capture, blur, hidden tab, orientation or fullscreen change) releases everything.
 */
export interface WheelHooks {
  down(id: number, x: number, y: number): void;
  move(id: number, x: number, y: number): void;
  up(id: number): void;
  /** Every finger was released at once (blur, orientation change, layout switch). */
  clear(): void;
}

export class TouchSource implements InputSource {
  readonly tracker = new TouchTracker();
  onChange: (() => void) | null = null;
  onLog: ((e: TouchEventLog) => void) | null = null;

  private readonly onDown = (e: PointerEvent): void => {
    e.preventDefault();
    try {
      this.layer.setPointerCapture(e.pointerId);
    } catch {
      /* capture can fail for synthetic pointers; tracking still works */
    }
    this.tracker.down(e.pointerId, this.hit(e.clientX, e.clientY));
    if (this.tracker.pointers.get(e.pointerId) === 'wheel') this.wheelHooks?.down(e.pointerId, e.clientX, e.clientY);
    this.updateWheel(e);
    this.emit('down', e.pointerId);
  };
  private readonly onMove = (e: PointerEvent): void => {
    if (!this.tracker.pointers.has(e.pointerId)) return;
    const before = this.tracker.pointers.get(e.pointerId);
    if (before === 'wheel') this.wheelHooks?.move(e.pointerId, e.clientX, e.clientY);
    this.updateWheel(e);
    this.tracker.move(e.pointerId, this.hit(e.clientX, e.clientY));
    if (this.tracker.pointers.get(e.pointerId) !== before) this.emit('move-slide', e.pointerId);
  };
  private readonly onUp = (e: PointerEvent): void => {
    this.release(e.pointerId, 'up');
  };
  private readonly onCancel = (e: PointerEvent): void => {
    this.release(e.pointerId, 'cancel');
  };
  private readonly onLost = (e: PointerEvent): void => {
    this.release(e.pointerId, 'lostcapture');
  };
  private readonly onContext = (e: Event): void => e.preventDefault();
  private readonly onBlur = (): void => this.clearAll('blur');
  private readonly onVisibility = (): void => {
    if (document.hidden) this.clearAll('hidden');
  };
  private readonly onGeometry = (): void => this.clearAll('geometry');

  constructor(
    private readonly layer: HTMLElement,
    private readonly hit: (x: number, y: number) => ButtonId | null,
    /** Steering value (-1..1) for a touch at x, y on the wheel. Optional: without it the wheel stays at 0. */
    private readonly wheelAt: ((x: number, y: number) => number) | null = null,
    /** Rotational wheel: the owner tracks the finger angle around the wheel centre. */
    private readonly wheelHooks: WheelHooks | null = null,
  ) {
    layer.addEventListener('pointerdown', this.onDown);
    layer.addEventListener('pointermove', this.onMove);
    layer.addEventListener('pointerup', this.onUp);
    layer.addEventListener('pointercancel', this.onCancel);
    layer.addEventListener('lostpointercapture', this.onLost);
    layer.addEventListener('contextmenu', this.onContext);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('fullscreenchange', this.onGeometry);
    document.addEventListener('webkitfullscreenchange', this.onGeometry);
    window.addEventListener('orientationchange', this.onGeometry);
  }

  /** A finger that pressed the wheel keeps steering wherever it moves, until it lifts. */
  private updateWheel(e: PointerEvent): void {
    if (this.tracker.pointers.get(e.pointerId) === 'wheel' && this.wheelAt) {
      this.tracker.setWheel(e.pointerId, this.wheelAt(e.clientX, e.clientY));
      this.onChange?.();
    }
  }

  private release(id: number, type: string): void {
    if (!this.tracker.pointers.has(id)) return;
    const b = this.tracker.pointers.get(id) ?? null;
    this.tracker.up(id);
    if (b === 'wheel') this.wheelHooks?.up(id);
    this.emit(type, id, b);
  }

  private clearAll(reason: string): void {
    if (this.tracker.pointers.size === 0) return;
    this.tracker.clear();
    this.wheelHooks?.clear();
    this.emit(`clear:${reason}`, -1, null);
  }

  private emit(type: string, id: number, button?: ButtonId | null): void {
    this.onChange?.();
    this.onLog?.({
      t: performance.now(),
      type,
      id,
      button: button === undefined ? (this.tracker.pointers.get(id) ?? null) : button,
      pointers: this.tracker.pointers.size,
    });
  }

  /** Extra steering added by the owner (the rotational wheel, which keeps returning to zero after release). */
  steerExtra: (() => number) | null = null;

  update(state: InputState): void {
    this.tracker.fill(state);
    if (this.steerExtra) {
      const v = this.steerExtra();
      if (Math.abs(v) > Math.abs(state.steer)) state.steer = v;
    }
  }

  reset(): void {
    this.clearAll('reset');
  }

  dispose(): void {
    const l = this.layer;
    l.removeEventListener('pointerdown', this.onDown);
    l.removeEventListener('pointermove', this.onMove);
    l.removeEventListener('pointerup', this.onUp);
    l.removeEventListener('pointercancel', this.onCancel);
    l.removeEventListener('lostpointercapture', this.onLost);
    l.removeEventListener('contextmenu', this.onContext);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    document.removeEventListener('fullscreenchange', this.onGeometry);
    document.removeEventListener('webkitfullscreenchange', this.onGeometry);
    window.removeEventListener('orientationchange', this.onGeometry);
    this.tracker.clear();
  }
}
