/**
 * In-game speedometer: an analog dial with a needle and a digital km/h readout. A separate HUD component.
 * Built once as SVG; per update it changes one transform and one text node, and only when the value changed.
 * Provisional style: no gameplay reference screenshot was available, so this is a GRIPLINE-styled dial (black, silver, red).
 */
import { SPEEDO_MAX_KMH, SPEEDO_REDLINE_KMH, SPEEDO_SWEEP_DEG, dialTicks, polar, speedToAngle } from '../game/speedo';

const NS = 'http://www.w3.org/2000/svg';
const C = 100;

function node(name: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

export class Speedometer {
  readonly root = document.createElement('div');
  private readonly needle: SVGElement;
  private readonly digits: SVGTextElement;
  private lastAngle = NaN;
  private lastText = '';

  constructor(parent: HTMLElement) {
    this.root.className = 'speedo';
    this.root.setAttribute('role', 'img');
    this.root.setAttribute('aria-label', 'Speedometer');
    const svg = node('svg', { viewBox: '0 0 200 200', class: 'speedo__svg', 'aria-hidden': 'true' });
    svg.append(node('circle', { cx: '100', cy: '100', r: '96', class: 'speedo__face' }), node('circle', { cx: '100', cy: '100', r: '96', class: 'speedo__ring' }));

    // red zone on the outer edge
    const a0 = speedToAngle(SPEEDO_REDLINE_KMH);
    const a1 = speedToAngle(SPEEDO_MAX_KMH);
    const [x0, y0] = polar(C, C, 90, a0);
    const [x1, y1] = polar(C, C, 90, a1);
    svg.append(node('path', { d: `M ${x0.toFixed(2)} ${y0.toFixed(2)} A 90 90 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`, class: 'speedo__red' }));

    for (const t of dialTicks()) {
      const a = speedToAngle(t.kmh);
      const [ox, oy] = polar(C, C, 86, a);
      const [ix, iy] = polar(C, C, t.major ? 72 : 78, a);
      svg.append(node('line', { x1: ox.toFixed(2), y1: oy.toFixed(2), x2: ix.toFixed(2), y2: iy.toFixed(2), class: t.major ? 'speedo__tick speedo__tick--major' : 'speedo__tick' }));
      if (t.major) {
        const [lx, ly] = polar(C, C, 60, a);
        const label = node('text', { x: lx.toFixed(2), y: (ly + 4).toFixed(2), class: 'speedo__num' });
        label.textContent = String(t.kmh);
        svg.append(label);
      }
    }

    this.digits = node('text', { x: '100', y: '142', class: 'speedo__digits' }) as SVGTextElement;
    this.digits.textContent = '0';
    const unit = node('text', { x: '100', y: '160', class: 'speedo__unit' });
    unit.textContent = 'KM/H';
    this.needle = node('g', { class: 'speedo__needle' });
    this.needle.append(node('line', { x1: '100', y1: '108', x2: '100', y2: '22', class: 'speedo__hand' }));
    svg.append(this.digits, unit, this.needle, node('circle', { cx: '100', cy: '100', r: '7', class: 'speedo__hub' }));
    this.root.append(svg);
    parent.append(this.root);
    this.set(0);
  }

  /** Show a speed in km/h. */
  set(kmh: number): void {
    const angle = speedToAngle(kmh);
    if (Math.abs(angle - this.lastAngle) >= 0.4 || Number.isNaN(this.lastAngle)) {
      this.lastAngle = angle;
      (this.needle as SVGElement & ElementCSSInlineStyle).style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }
    const text = String(Math.round(Math.max(0, kmh)));
    if (text !== this.lastText) {
      this.lastText = text;
      this.digits.textContent = text;
    }
  }

  /** Sweep angle in degrees, exposed for tests. */
  static readonly SWEEP = SPEEDO_SWEEP_DEG;
}
