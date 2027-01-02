import { ROUTE_NAMES, type MurreeProgress } from '../game/murree-checkpoints';

/** Checkpoint counter (route, "Checkpoint 7 / 31", a progress bar) and the pop-up notices. Writes the DOM only when text changes. */
export class CheckpointHud {
  private readonly root = document.createElement('div');
  private readonly route = document.createElement('div');
  private readonly count = document.createElement('div');
  private readonly bar = document.createElement('i');
  private readonly next = document.createElement('div');
  private readonly toast = document.createElement('div');
  private toastUntil = 0;
  private last = 0;
  private cache = '';

  constructor() {
    this.root.id = 'cp-hud';
    this.route.className = 'cp-route';
    this.count.className = 'cp-count';
    this.next.className = 'cp-next';
    const bar = document.createElement('div');
    bar.className = 'cp-bar';
    bar.append(this.bar);
    this.root.append(this.route, this.count, bar, this.next);
    this.toast.id = 'cp-toast';
    document.body.append(this.root, this.toast);
  }

  private show(html: string, warn: boolean, nowMs: number, ms: number): void {
    this.toast.innerHTML = html;
    this.toast.classList.toggle('warn', warn);
    this.toast.classList.add('show');
    this.toastUntil = nowMs + ms;
  }

  update(nowMs: number, progress: MurreeProgress | null): void {
    if (!progress) {
      this.root.style.display = 'none';
      this.toast.classList.remove('show');
      return;
    }
    for (const e of progress.drain()) {
      if (e.kind === 'checkpoint') this.show(`CHECKPOINT ${e.n} / ${e.total}<small>${ROUTE_NAMES[e.route]}</small>`, false, nowMs, 2200);
      else if (e.kind === 'finish') this.show(`MURREE COMPLETED<small>${ROUTE_NAMES[e.route]} &middot; all ${e.total} checkpoints done</small>`, false, nowMs, 6500);
      else this.show(`FINISH LOCKED<small>${e.remaining} checkpoint${e.remaining === 1 ? '' : 's'} left to take first</small>`, true, nowMs, 2600);
    }
    if (nowMs > this.toastUntil) this.toast.classList.remove('show');
    if (nowMs - this.last < 100) return;
    this.last = nowMs;
    const c = progress.counts();
    const key = `${c.route}|${c.done}|${c.total}|${c.finishUnlocked}`;
    if (key === this.cache) return;
    this.cache = key;
    this.root.style.display = 'block';
    if (!c.route) {
      this.route.textContent = 'Start road';
      this.count.textContent = 'Choose a route';
      this.bar.style.width = '0%';
      this.next.textContent = '';
      return;
    }
    this.route.textContent = ROUTE_NAMES[c.route];
    this.count.textContent = c.next?.kind === 'finish' ? 'FINISH OPEN' : `Checkpoint ${c.done} / ${c.total}`;
    this.bar.style.width = `${Math.round((100 * c.done) / c.total)}%`;
    this.next.textContent = c.done >= c.total ? 'Route complete' : c.finishUnlocked ? 'Finish line unlocked' : `${c.total - 1 - Math.min(c.done, c.total - 1)} more, then the finish`;
  }
}
