import { TouchSource } from '../input/touch';
import type { ButtonId } from '../input/touch-tracker';
import type { ControlLayout } from '../save/settings';
import { idsForLayout, wheelValue } from '../input/control-logic';
void idsForLayout;

interface Def {
  id: ButtonId;
  label: string;
  cls: string;
}

const CHEVRON = (dir: 'left' | 'right'): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" class="tbtn__chev"><path d="${dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** A steering wheel drawn as a ring, three spokes and a hub, with a red mark at the top so its turn is easy to see. */
const WHEEL_SVG =
  '<svg viewBox="0 0 100 100" aria-hidden="true" class="wheel__svg"><circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" stroke-width="7"/>' +
  '<path d="M50 50V8M50 50L12 72M50 50L88 72" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" opacity="0.8"/>' +
  '<circle cx="50" cy="50" r="9" fill="currentColor"/><rect x="45" y="2" width="10" height="14" class="wheel__mark"/></svg>';

/** Mobile driving controls: steering (wheel or left/right buttons, by layout), brake, accelerator, plus pause and reset. No handbrake, no gear buttons. */
const DEFS: Def[] = [
  { id: 'wheel', label: '', cls: 'wheel' },
  { id: 'left', label: '', cls: 'steer left' },
  { id: 'right', label: '', cls: 'steer right' },
  { id: 'brake', label: 'BRAKE', cls: 'brake' },
  { id: 'accel', label: 'GAS', cls: 'accel' },
  { id: 'pause', label: '\u2161', cls: 'small pause' },
  { id: 'reset', label: '\u21ba', cls: 'small reset' },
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
      } else if (d.id === 'left' || d.id === 'right') b.insertAdjacentHTML('beforeend', CHEVRON(d.id));
      else b.textContent = d.label;
      this.layer.append(b);
      this.buttons.set(d.id, b);
    }
    document.body.append(this.layer);

    this.source = new TouchSource(this.layer, (x, y) => this.hit(x, y), (x) => this.wheelAt(x));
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

  /** The layout in use. */
  get current(): ControlLayout {
    return this.layout;
  }

  /** Switch layout at run time: every finger is released, then the hit areas are measured again. */
  setLayout(layout: ControlLayout): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.source.reset();
    this.layer.dataset.layout = layout;
    this.refresh();
    this.measure(); // display changes apply at once, so the new rectangles are correct immediately
  }

  /** Steering value for a finger at screen x, relative to the wheel centre: full lock at one wheel radius, small dead zone in the middle. */
  private wheelAt(x: number): number {
    const w = this.rects.find((r) => r.id === 'wheel');
    if (!w) return 0;
    const radius = (w.r - w.l) / 2 - 8;
    return wheelValue((x - w.cx) / radius);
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
    if (this.wheelEl) this.wheelEl.style.setProperty('--wheel-turn', `${(this.source.tracker.wheelValue() * 85).toFixed(1)}deg`);
  }
}

