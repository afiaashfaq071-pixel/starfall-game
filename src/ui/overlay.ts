import type { PerfStats } from '../core/stats';
import type { InputState } from '../input/types';
import { fullscreenSupported, isFullscreen, toggleFullscreen } from './fullscreen';

export interface OverlayInfo {
  /** Read each time the overlay draws, so a quality change shows at once. */
  tier: () => string;
  cap: number;
  physicsHz: number;
  loadMs: number;
  /** Current drawing-buffer size in pixels. */
  size: () => { w: number; h: number; dpr: number };
  /** Static facts written to the top of an exported log. */
  meta: () => Record<string, string | number>;
}

export interface FrameFacts {
  steps: number;
  dropped: number;
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class PerfOverlay {
  private readonly root = document.createElement('div');
  private readonly text = document.createElement('pre');
  private readonly fsBtn = document.createElement('button');
  private lastUpdate = 0;
  private statusNote = '';
  private extra: (() => string[]) | null = null;

  constructor(
    private readonly stats: PerfStats,
    private readonly info: OverlayInfo,
    private readonly input: InputState,
  ) {
    this.root.id = 'perf';

    const row = document.createElement('div');
    row.className = 'row';

    const toggle = this.button('Stats', () => this.toggle());
    toggle.classList.add('toggle');
    const exportBtn = this.button('Export log', () => this.exportCsv());
    const resetBtn = this.button('Reset', () => this.stats.reset());
    this.fsBtn.type = 'button';
    this.fsBtn.textContent = 'Fullscreen';
    this.fsBtn.addEventListener('click', () => void this.fullscreen());
    if (!fullscreenSupported()) this.fsBtn.hidden = true;

    row.append(toggle, exportBtn, resetBtn, this.fsBtn);
    this.root.append(this.text, row);
    document.body.append(this.root);

    document.addEventListener('fullscreenchange', () => this.syncFs());
    document.addEventListener('webkitfullscreenchange', () => this.syncFs());
    this.syncFs();
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  /** Extra lines shown under the performance text (for example the car state). */
  setExtra(fn: () => string[]): void {
    this.extra = fn;
  }

  toggle(): void {
    this.root.classList.toggle('collapsed');
  }

  async fullscreen(): Promise<void> {
    const ok = await toggleFullscreen();
    this.statusNote = ok ? '' : 'Fullscreen not available here';
  }

  private syncFs(): void {
    this.fsBtn.textContent = isFullscreen() ? 'Exit fullscreen' : 'Fullscreen';
  }

  private exportCsv(): void {
    const csv = this.stats.toCsv(this.info.meta());
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `drift-x-log-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  /** Call every drawn frame; the text itself refreshes only twice a second. */
  update(nowMs: number, facts: FrameFacts): void {
    if (nowMs - this.lastUpdate < 500) return;
    this.lastUpdate = nowMs;
    if (this.root.classList.contains('collapsed')) return;

    const r = this.stats.recent();
    const sz = this.info.size();
    const heap = this.stats.samples.length ? this.stats.samples[this.stats.samples.length - 1].heapMB : null;
    const cap = this.info.cap > 0 ? String(this.info.cap) : 'off';
    const i = this.input;
    const lines = [
      `GRIPLINE  P1.2  tier ${this.info.tier().toUpperCase()}`,
      `FPS ${r.fps.toFixed(1)} (cap ${cap})  run avg ${this.stats.runAvgFps.toFixed(1)}`,
      `Frame ms avg ${r.avgMs.toFixed(1)}  p95 ${r.p95Ms.toFixed(1)}  max ${r.maxMs.toFixed(1)}`,
      `Spikes >${this.stats.spikeMs} ms: ${this.stats.spikes}  worst ${this.stats.worstMs.toFixed(0)} ms`,
      `Physics ${this.info.physicsHz} Hz  steps/frame ${facts.steps}  dropped ${facts.dropped}`,
      `Buffer ${sz.w}x${sz.h}  DPR ${sz.dpr}  heap ${heap === null ? 'n/a' : heap.toFixed(0) + ' MB'}`,
      `Input S ${i.steer.toFixed(0)} T ${i.throttle.toFixed(0)} B ${i.brake.toFixed(0)} HB ${i.handbrake ? 1 : 0}`,
      `Load ${this.info.loadMs.toFixed(0)} ms  run ${fmtTime(this.stats.elapsedMs)}`,
    ];
    if (this.extra) lines.push(...this.extra());
    if (this.stats.logTruncated) lines.push('Log full: older frames kept, new ones not logged');
    if (this.statusNote) lines.push(this.statusNote);
    this.text.textContent = lines.join('\n');
  }
}
