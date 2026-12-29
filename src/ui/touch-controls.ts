import { TouchSource } from '../input/touch';
import type { ButtonId } from '../input/touch-tracker';
import type { ControlLayout } from '../save/settings';
import { WheelModel } from '../input/wheel-model';

interface Def {
  id: ButtonId;
  label: string;
  cls: string;
}

/**
 * Large arrow plate for the Buttons layout: a wide angular chevron (like a fast-forward mark) in translucent silver, with a bright edge and a
 * thin inner line. A second, smaller chevron behind it gives the stacked "<<" / ">>" look. Pressed turns it racing red (CSS).
 */
const ARROW = (dir: 'left' | 'right'): string => {
  const f = (pts: number[][]): string => pts.map((p) => (dir === 'right' ? p[0] : 100 - p[0]) + ',' + p[1]).join(' ');
  const big = f([[34, 8], [58, 8], [96, 50], [58, 92], [34, 92], [72, 50]]);
  const back = f([[4, 8], [28, 8], [66, 50], [28, 92], [4, 92], [42, 50]]);
  return `<svg viewBox="0 0 100 100" aria-hidden="true" class="arrow__svg"><polygon class="arrow__back" points="${back}" stroke-linejoin="round"/><polygon class="arrow__plate" points="${big}" stroke-linejoin="round"/></svg>`;
};

/** Pedal face: an angular plate with stacked chevrons. Accelerator: tall, points up. Brake: shorter, points down, other corner cut. */
const PEDAL = (kind: 'accel' | 'brake'): string => {
  const up = kind === 'accel';
  const h = up ? 140 : 110;
  const plate = up ? '24,2 98,2 98,' + (h - 22) + ' 76,' + (h - 2) + ' 2,' + (h - 2) + ' 2,24' : '2,2 76,2 98,22 98,' + (h - 2) + ' 24,' + (h - 2) + ' 2,' + (h - 24);
  const n = up ? 3 : 2;
  let chev = '';
  for (let i = 0; i < n; i++) {
    const y = 30 + i * 22;
    chev += up ? `<path d="M24 ${y + 16}L50 ${y}L76 ${y + 16}"/>` : `<path d="M24 ${y}L50 ${y + 16}L76 ${y}"/>`;
  }
  return `<svg viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true" class="pedal__svg"><polygon class="pedal__plate" points="${plate}" stroke-linejoin="round"/><g class="pedal__chev" fill="none" stroke-linecap="round" stroke-linejoin="round">${chev}</g></svg>`;
};

/** A racing steering wheel: grey translucent rim with a thin silver inner line, three spokes (left, right, bottom) and a hub. A small red mark shows the top. */
const WHEEL_SVG =
  '<svg viewBox="0 0 100 100" aria-hidden="true" class="wheel__svg">' +
  '<circle cx="50" cy="50" r="46" fill="rgba(20,22,25,0.30)"/>' +
  '<circle cx="50" cy="50" r="43" fill="none" stroke="currentColor" stroke-width="10"/>' +
  '<circle cx="50" cy="50" r="46.6" fill="none" stroke="#d5d9de" stroke-width="1.1" opacity="0.8"/>' +
  '<circle cx="50" cy="50" r="38.4" fill="none" stroke="#d5d9de" stroke-width="1.1" opacity="0.8"/>' +
  '<path d="M9 55 Q30 46 50 50 Q70 46 91 55 M50 58V88" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<circle cx="50" cy="52" r="12.5" fill="currentColor"/>' +
  '<circle cx="50" cy="52" r="12.5" fill="none" stroke="#d5d9de" stroke-width="1.6" opacity="0.9"/>' +
  '<circle cx="50" cy="52" r="5.5" fill="rgba(20,22,25,0.55)" stroke="#d5d9de" stroke-width="1.6" opacity="0.95"/>' +
  '<rect x="46.5" y="2.5" width="7" height="11" rx="1" class="wheel__mark"/></svg>';

/** Mobile driving controls: steering (wheel or left/right buttons, by layout), brake and accelerator. No handbrake, reverse, reset or gear buttons. Pause is a separate button in the top-right corner. */
const DEFS: Def[] = [
  { id: 'wheel', label: '', cls: 'wheel' },
  { id: 'left', label: '', cls: 'steer left' },
  { id: 'right', label: '', cls: 'steer right' },
  { id: 'brake', label: 'BRAKE', cls: 'brake' },
  { id: 'accel', label: 'GAS', cls: 'accel' },
];

export const TOUCH_BUTTON_IDS: readonly ButtonId[] = DEFS.map((d) => d.id);

/** Touch is shown on touch devices, or when forced with ?touch=1 (or ?touchtest=1). */
export function wantsTouchControls(search: string): boolean {
  const q = new URLSearchParams(search);
  if (q.get('touch') === '1' || q.get('touchtest') === '1') return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

/** Landscape on-screen controls. The layer covers the screen so stray fingers never scroll or zoom the page. */
export class TouchControls {
  readonly source: TouchSource;
  private readonly layer = document.createElement('div');
  private readonly buttons = new Map<ButtonId, HTMLElement>();
  private rects: Array<{ id: ButtonId; l: number; t: number; r: number; b: number; cx: number; cy: number }> = [];

  private layout: ControlLayout;
  private wheelEl: HTMLElement | null = null;
  private readonly model = new WheelModel();
  private wheelId: number | null = null;

  constructor(layout: ControlLayout = 'steering') {
    this.layout = layout;
    this.layer.id = 'touch';
    this.layer.dataset.layout = layout;
    for (const d of DEFS) {
      const b = document.createElement('div');
      b.className = `tbtn ${d.cls}`;
      if (d.id === 'wheel') {
        b.insertAdjacentHTML('beforeend', WHEEL_SVG);
        this.wheelEl = b;
      } else if (d.id === 'left' || d.id === 'right') b.insertAdjacentHTML('beforeend', ARROW(d.id));
      else {
        b.insertAdjacentHTML('beforeend', PEDAL(d.id === 'accel' ? 'accel' : 'brake'));
        const lab = document.createElement('span');
        lab.className = 'pedal__label';
        lab.textContent = d.label;
        b.append(lab);
      }
      this.layer.append(b);
      this.buttons.set(d.id, b);
    }
    document.body.append(this.layer);

    this.source = new TouchSource(this.layer, (x, y) => this.hit(x, y), null, {
      down: (id, x, y) => this.wheelDown(id, x, y),
      move: (id, x, y) => this.wheelMove(id, x, y),
      up: (id) => this.wheelUp(id),
      clear: () => this.wheelUp(this.wheelId),
    });
    this.source.steerExtra = () => {
      this.model.step(performance.now());
      return this.layout === 'steering' ? this.model.steer : 0;
    };
    this.source.onChange = () => this.refresh();

    new ResizeObserver(() => this.measure()).observe(this.layer);
    window.addEventListener('resize', () => this.measure());
    window.addEventListener('orientationchange', () => setTimeout(() => this.measure(), 250));
    document.addEventListener('fullscreenchange', () => setTimeout(() => this.measure(), 250));
    this.measure();
  }

  /** Cached button rectangles, so a touch never forces a layout calculation. */
  private measure(): void {
    const SLOP = 8;
    this.rects = [];
    for (const [id, el] of this.buttons) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue; // hidden by the current layout: it must never be hit
      this.rects.push({ id, l: r.left - SLOP, t: r.top - SLOP, r: r.right + SLOP, b: r.bottom + SLOP, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 });
    }
  }

  /** Let go of the wheel and every finger (pause, retry). */
  releaseWheel(): void {
    this.source.reset();
    this.model.reset();
    this.paintWheel();
  }

  /** The layout in use. */
  get current(): ControlLayout {
    return this.layout;
  }

  /** Switch layout at run time: every finger is released, then the hit areas are measured again. */
  setLayout(layout: ControlLayout): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.source.reset();
    this.model.reset();
    this.layer.dataset.layout = layout;
    this.refresh();
    this.measure(); // display changes apply at once, so the new rectangles are correct immediately
  }

  private wheelRect(): { cx: number; cy: number; radius: number } | null {
    const w = this.rects.find((r) => r.id === 'wheel');
    return w ? { cx: w.cx, cy: w.cy, radius: (w.r - w.l) / 2 - 8 } : null;
  }

  /** Only the first finger on the wheel steers. A second finger on it is ignored until the first lifts. */
  private wheelDown(id: number, x: number, y: number): void {
    const w = this.wheelRect();
    if (!w || this.wheelId !== null) return;
    this.wheelId = id;
    this.model.grab(x - w.cx, y - w.cy);
  }

  private wheelMove(id: number, x: number, y: number): void {
    const w = this.wheelRect();
    if (!w || id !== this.wheelId) return;
    this.model.drag(x - w.cx, y - w.cy, w.radius);
    this.paintWheel();
  }

  private wheelUp(id: number | null): void {
    if (id === null || id !== this.wheelId) return;
    this.wheelId = null;
    this.model.release();
  }

  /** Advance the wheel's return spring and draw it. Called once per drawn frame. */
  tick(nowMs: number): void {
    this.model.step(nowMs);
    this.paintWheel();
  }

  private lastPaint = NaN;
  private paintWheel(): void {
    const deg = (this.model.angle * 180) / Math.PI;
    if (this.wheelEl && !(Math.abs(deg - this.lastPaint) <= 0.05)) {
      this.lastPaint = deg;
      this.wheelEl.style.setProperty('--wheel-turn', `${deg.toFixed(2)}deg`);
    }
  }

  /** Wheel angle in degrees and the steering it gives, for tests. */
  get wheelState(): { deg: number; steer: number } {
    return { deg: (this.model.angle * 180) / Math.PI, steer: this.model.steer };
  }

  private hit(x: number, y: number): ButtonId | null {
    let best: ButtonId | null = null;
    let bestD = Infinity;
    for (const r of this.rects) {
      if (x < r.l || x > r.r || y < r.t || y > r.b) continue;
      const d = (x - r.cx) * (x - r.cx) + (y - r.cy) * (y - r.cy);
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
    return best;
  }

  private refresh(): void {
    for (const [id, el] of this.buttons) el.classList.toggle('down', this.source.tracker.held(id));
    this.paintWheel();
  }
}

