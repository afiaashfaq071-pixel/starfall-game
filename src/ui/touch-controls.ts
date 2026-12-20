import { TouchSource } from '../input/touch';
import type { ButtonId } from '../input/touch-tracker';

interface Def {
  id: ButtonId;
  label: string;
  cls: string;
}

const DEFS: Def[] = [
  { id: 'left', label: '\u25c0', cls: 'steer left' },
  { id: 'right', label: '\u25b6', cls: 'steer right' },
  { id: 'brake', label: 'BRAKE', cls: 'brake' },
  { id: 'accel', label: 'GAS', cls: 'accel' },
  { id: 'handbrake', label: 'HAND\nBRAKE', cls: 'handbrake' },
  { id: 'pause', label: '\u2161', cls: 'small pause' },
  { id: 'reset', label: '\u21ba', cls: 'small reset' },
];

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

  constructor() {
    this.layer.id = 'touch';
    for (const d of DEFS) {
      const b = document.createElement('div');
      b.className = `tbtn ${d.cls}`;
      b.textContent = d.label;
      this.layer.append(b);
      this.buttons.set(d.id, b);
    }
    document.body.append(this.layer);

    this.source = new TouchSource(this.layer, (x, y) => this.hit(x, y));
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
      this.rects.push({ id, l: r.left - SLOP, t: r.top - SLOP, r: r.right + SLOP, b: r.bottom + SLOP, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 });
    }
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
  }
}
