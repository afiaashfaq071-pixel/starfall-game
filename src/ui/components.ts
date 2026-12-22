import { ICONS, type IconName } from './icons';

export type ButtonKind = 'primary' | 'secondary' | 'plain';

export interface ButtonOptions {
  label: string;
  kind?: ButtonKind;
  icon?: IconName;
  small?: boolean;
  iconOnly?: boolean;
  /** Screen readers get this instead of the label for icon-only buttons. */
  ariaLabel?: string;
  onClick?: () => void;
}

/** One button builder for every screen, so sizes, states and focus rings stay consistent. */
export function button(o: ButtonOptions): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = ['ui-btn', o.kind === 'primary' ? 'ui-btn--primary' : o.kind === 'secondary' ? 'ui-btn--secondary' : '', o.small ? 'ui-btn--small' : '', o.iconOnly ? 'ui-btn--icon' : ''].filter(Boolean).join(' ');
  if (o.icon) b.insertAdjacentHTML('beforeend', ICONS[o.icon]);
  if (!o.iconOnly) {
    const s = document.createElement('span');
    s.textContent = o.label;
    b.append(s);
  }
  if (o.iconOnly || o.ariaLabel) b.setAttribute('aria-label', o.ariaLabel ?? o.label);
  if (o.onClick) b.addEventListener('click', o.onClick);
  return b;
}

/** Mark a button as the selected option (red edge). Only one in a group should be selected. */
export function setSelected(group: Iterable<HTMLElement>, selected: HTMLElement | null): void {
  for (const b of group) {
    const on = b === selected;
    b.classList.toggle('is-selected', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function chip(icon: IconName, text: string): { root: HTMLElement; value: HTMLElement } {
  const root = el('div', 'ui-chip');
  root.insertAdjacentHTML('beforeend', ICONS[icon]);
  const value = el('span', undefined, text);
  root.append(value);
  return { root, value };
}

export interface ProgressBar {
  root: HTMLElement;
  /** fraction 0..1, a real ratio supplied by the caller */
  set(fraction: number): void;
}

export function progressBar(): ProgressBar {
  const root = el('div', 'progress');
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', '100');
  const bar = el('div', 'progress__bar');
  root.append(bar);
  return {
    root,
    set(f) {
      const c = Math.min(1, Math.max(0, Number.isFinite(f) ? f : 0));
      bar.style.width = `${(c * 100).toFixed(1)}%`;
      root.setAttribute('aria-valuenow', String(Math.round(c * 100)));
    },
  };
}
