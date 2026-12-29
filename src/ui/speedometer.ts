/**
 * In-game dial in the style of a modern racing game: a thin ticked rev ring (0 to 8, red zone at the end), a gear number in a box on top,
 * a large speed readout (km/h) in the middle, and the gearbox mode underneath. The needle is a short bright marker on the rim and shows rpm.
 * Built once as SVG; per update it changes one transform and two text nodes, and only when a value changed. Same place and size as before.
 */
import { RPM_DIAL_MAX, RPM_REDLINE, rpmToAngle } from '../game/gearbox';
import { polar } from '../game/speedo';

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
  private readonly gearText: SVGTextElement;
  private lastAngle = NaN;
  private lastText = '';
  private lastGear = '';

  constructor(parent: HTMLElement) {
    this.root.className = 'speedo';
    this.root.setAttribute('role', 'img');
    this.root.setAttribute('aria-label', 'Speedometer and gear');
    const svg = node('svg', { viewBox: '0 0 200 200', class: 'speedo__svg', 'aria-hidden': 'true' });
    svg.append(node('circle', { cx: '100', cy: '100', r: '96', class: 'speedo__face' }));

    const arc = (r: number, k0: number, k1: number, cls: string): SVGElement => {
      const [x0, y0] = polar(C, C, r, rpmToAngle(k0));
      const [x1, y1] = polar(C, C, r, rpmToAngle(k1));
      const large = rpmToAngle(k1) - rpmToAngle(k0) > 180 ? 1 : 0;
      return node('path', { d: `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`, class: cls });
    };
    svg.append(arc(94, 0, RPM_REDLINE, 'speedo__ring'), arc(94, RPM_REDLINE, RPM_DIAL_MAX, 'speedo__red'));

    for (let v = 0; v <= RPM_DIAL_MAX; v += 200) {
      const major = v % 1000 === 0;
      const a = rpmToAngle(v);
      const [ox, oy] = polar(C, C, 90, a);
      const [ix, iy] = polar(C, C, major ? 80 : 85, a);
      svg.append(node('line', { x1: ox.toFixed(2), y1: oy.toFixed(2), x2: ix.toFixed(2), y2: iy.toFixed(2), class: (major ? 'speedo__tick speedo__tick--major' : 'speedo__tick') + (v >= RPM_REDLINE ? ' speedo__tick--red' : '') }));
      if (major) {
        const [lx, ly] = polar(C, C, 68, a);
        const label = node('text', { x: lx.toFixed(2), y: (ly + 4).toFixed(2), class: 'speedo__num' + (v >= RPM_REDLINE ? ' speedo__num--red' : '') });
        label.textContent = String(v / 1000);
        svg.append(label);
      }
    }

    // gear box, speed, unit, mode
    svg.append(node('rect', { x: '88', y: '50', width: '24', height: '24', rx: '2', class: 'speedo__gearbox' }));
    this.gearText = node('text', { x: '100', y: '68', class: 'speedo__gear' }) as SVGTextElement;
    this.gearText.textContent = '1';
    this.digits = node('text', { x: '100', y: '115', class: 'speedo__digits' }) as SVGTextElement;
    this.digits.textContent = '0';
    const unit = node('text', { x: '100', y: '134', class: 'speedo__unit' });
    unit.textContent = 'KM/H';
    const mode = node('text', { x: '100', y: '156', class: 'speedo__mode' });
    mode.textContent = 'AUTO';
    this.needle = node('g', { class: 'speedo__needle' });
    this.needle.append(node('line', { x1: '100', y1: '4', x2: '100', y2: '18', class: 'speedo__hand' }));
    svg.append(this.gearText, this.digits, unit, mode, this.needle);
    this.root.append(svg);
    parent.append(this.root);
    this.set(0, '1', 0);
  }

  /** Show speed (km/h), the gear label and the engine rpm. */
  set(kmh: number, gear: string, rpm: number): void {
    const angle = rpmToAngle(rpm);
    if (Math.abs(angle - this.lastAngle) >= 0.4 || Number.isNaN(this.lastAngle)) {
      this.lastAngle = angle;
      (this.needle as SVGElement & ElementCSSInlineStyle).style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }
    const text = String(Math.round(Math.max(0, kmh)));
    if (text !== this.lastText) {
      this.lastText = text;
      this.digits.textContent = text;
    }
    if (gear !== this.lastGear) {
      this.lastGear = gear;
      this.gearText.textContent = gear;
    }
  }
}
