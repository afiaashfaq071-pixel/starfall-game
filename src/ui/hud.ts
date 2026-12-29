import type { Game } from '../game/game';
import { msToKmh } from '../game/speedo';
import { Speedometer } from './speedometer';
import { Gearbox } from '../game/gearbox';

const STATE_TEXT: Record<string, string> = {
  idle: '',
  qualifying: 'Drift!',
  active: 'Drifting',
  grace: 'Keep it going...',
  banked: 'Banked',
  failed: 'Chain lost',
};

function el(cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement('div');
  e.className = cls;
  parent.append(e);
  return e;
}

/** How long the rear lights stay lit after a gear change (ms). */
const SHIFT_FLASH_MS = 220;

/** Lightweight DOM HUD. It updates at 20 Hz and writes text only when it changed. */
export class Hud {
  private readonly root = document.createElement('div');
  private readonly total: HTMLElement;
  private readonly chain: HTMLElement;
  private readonly status: HTMLElement;
  private readonly best: HTMLElement;
  private readonly speedo: Speedometer;
  private readonly angle: HTMLElement;
  private readonly hint: HTMLElement;
  private last = 0;
  private seenShifts = 0;
  private flashUntil = 0;
  private readonly gearbox = new Gearbox();
  private readonly cache = new Map<HTMLElement, string>();

  constructor() {
    this.root.id = 'hud';
    const top = el('top', this.root);
    this.total = el('total', top);
    this.chain = el('chain', top);
    this.status = el('status', top);
    this.best = el('best', top);
    this.angle = el('angle', top); // stacked in the same column, so it can never overlap the best-score line
    this.speedo = new Speedometer(this.root);
    this.hint = el('hint', this.root);
    this.hint.textContent = 'W/S throttle and brake   A/D steer   Space handbrake   R retry   Esc pause';
    document.body.append(this.root);
    setTimeout(() => this.hint.classList.add('fade'), 9000);
  }

  private set(e: HTMLElement, text: string): void {
    if (this.cache.get(e) === text) return;
    this.cache.set(e, text);
    e.textContent = text;
  }

  /** True for a moment after each gear change: the rear lights blink once. This is a visual cue only; no brake is applied. */
  shiftFlash(nowMs: number): boolean {
    return nowMs < this.flashUntil;
  }

  update(nowMs: number, game: Game): void {
    if (nowMs - this.last < 50) return;
    const dtMs = nowMs - this.last;
    this.last = nowMs;
    const s = game.state;
    const sc = game.score;
    this.set(this.total, String(Math.round(sc.total)));
    const live = sc.state === 'active' || sc.state === 'grace';
    this.set(this.chain, live ? `+${Math.round(sc.chain)}  x${sc.multiplier}` : sc.state === 'banked' || sc.state === 'failed' ? `${sc.state === 'banked' ? '+' : ''}${Math.round(sc.lastResult)}` : '');
    this.set(this.status, game.paused ? 'Paused' : STATE_TEXT[sc.state] ?? '');
    this.set(this.best, `Best ${Math.round(sc.best)}`);
    this.gearbox.update(msToKmh(Math.hypot(s.u, s.w)), dtMs / 1000, s.u < 0);
    if (this.gearbox.shifts !== this.seenShifts) {
      this.seenShifts = this.gearbox.shifts;
      this.flashUntil = nowMs + SHIFT_FLASH_MS;
    }
    this.speedo.set(msToKmh(Math.hypot(s.u, s.w)), this.gearbox.label, this.gearbox.rpm);
    this.set(this.angle, `${Math.round(Math.abs((s.beta * 180) / Math.PI))}\u00b0`);
    this.root.dataset.state = sc.state;
  }
}
