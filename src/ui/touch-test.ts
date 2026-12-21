import type { TouchEventLog } from '../input/touch';
import type { TouchSource } from '../input/touch';
import { PATTERNS, TrialRunner } from '../input/touch-test-logic';

const SESSION_MS = 5 * 60 * 1000;

/**
 * ?touchtest=1: prompts target patterns, judges each trial from the live button state and logs every
 * pointer event. "Export touch log" saves a CSV. Pattern G is a 5-minute gesture-interference session.
 */
export class TouchTestPanel {
  private readonly root = document.createElement('div');
  private readonly text = document.createElement('pre');
  private readonly startBtn = document.createElement('button');
  private readonly runner = new TrialRunner();
  private readonly events: TouchEventLog[] = [];
  private cancels = 0;
  private maxPointers = 0;
  private gStart = 0;
  private gCounts = { cancel: 0, contextmenu: 0, scroll: 0, zoom: 0, selection: 0 };
  private gDone = false;
  private gResult = '';

  constructor(private readonly source: TouchSource) {
    this.root.id = 'touchtest';
    this.startBtn.type = 'button';
    this.startBtn.addEventListener('click', () => this.onStart());
    const exp = document.createElement('button');
    exp.type = 'button';
    exp.textContent = 'Export touch log';
    exp.addEventListener('click', () => this.exportCsv());
    const row = document.createElement('div');
    row.className = 'row';
    row.append(this.startBtn, exp);
    this.root.append(this.text, row);
    document.body.append(this.root);

    source.onLog = (e) => {
      this.events.push(e);
      if (e.type === 'cancel' || e.type === 'lostcapture' || e.type.startsWith('clear:')) {
        this.cancels++;
        if (this.gStart) this.gCounts.cancel++;
      }
      this.maxPointers = Math.max(this.maxPointers, e.pointers);
    };
    document.addEventListener('contextmenu', () => this.gStart && this.gCounts.contextmenu++);
    document.addEventListener('scroll', () => this.gStart && this.gCounts.scroll++, true);
    document.addEventListener('selectionchange', () => {
      if (this.gStart && String(window.getSelection() ?? '').length > 0) this.gCounts.selection++;
    });
    window.visualViewport?.addEventListener('resize', () => {
      if (this.gStart && (window.visualViewport?.scale ?? 1) !== 1) this.gCounts.zoom++;
    });
    setInterval(() => this.tick(), 50);
    this.render();
  }

  private onStart(): void {
    const now = performance.now();
    if (this.runner.phase === 'idle') this.runner.start(now, this.cancels);
    else if (this.runner.phase === 'done' && !this.gStart && !this.gDone) {
      this.gStart = now;
      this.gCounts = { cancel: 0, contextmenu: 0, scroll: 0, zoom: 0, selection: 0 };
    }
    this.render();
  }

  private tick(): void {
    const now = performance.now();
    const t = this.source.tracker;
    this.runner.tick(now, t.heldSet(), t.pointers.size, this.cancels);
    if (this.gStart && !this.gDone && now - this.gStart >= SESSION_MS) {
      this.gDone = true;
      const c = this.gCounts;
      const stuck = t.pointers.size > 0;
      const pass = c.cancel + c.contextmenu + c.scroll + c.zoom + c.selection === 0 && !stuck;
      this.gResult = `G ${pass ? 'PASS' : 'FAIL'}: cancels ${c.cancel}, context menus ${c.contextmenu}, scrolls ${c.scroll}, zoom changes ${c.zoom}, selections ${c.selection}, fingers still down at end ${t.pointers.size}`;
    }
    this.render();
  }

  private render(): void {
    const r = this.runner;
    const lines: string[] = ['TOUCH TEST'];
    if (r.phase === 'idle') {
      lines.push(`Next: pattern ${r.pattern.id}, ${r.pattern.title}`, r.pattern.instruction, 'Lift all fingers, then press Start.');
      this.startBtn.textContent = 'Start pattern ' + r.pattern.id;
    } else if (r.phase === 'running') {
      lines.push(`Pattern ${r.pattern.id}  trial ${r.trial}/${r.pattern.trials}`, r.pattern.title, r.pattern.instruction);
      this.startBtn.textContent = 'Running...';
    } else if (r.phase === 'release') {
      const last = r.results[r.results.length - 1];
      lines.push(`Trial ${last.trial}: ${last.pass ? 'PASS' : 'FAIL'}  ${last.pass ? '' : last.detail}`, 'Lift all fingers for the next trial.');
      this.startBtn.textContent = 'Waiting for release';
    } else {
      lines.push('Patterns A to F finished.');
      if (!this.gStart) {
        lines.push('Press Start for pattern G: play normally for 5 minutes (edge swipes and long presses included).');
        this.startBtn.textContent = 'Start pattern G (5 min)';
      } else if (!this.gDone) {
        const left = Math.max(0, SESSION_MS - (performance.now() - this.gStart));
        lines.push(`G running: ${Math.ceil(left / 1000)} s left`);
        this.startBtn.textContent = 'G running';
      } else {
        lines.push(this.gResult);
        this.startBtn.textContent = 'Done';
      }
    }
    const sum = r.summary().map((s) => `${s.id} ${s.pass}/${s.trials}${s.fail ? ` (${s.fail} fail)` : ''}`).join('  ');
    lines.push(sum, `Max simultaneous touches seen: ${this.maxPointers}  (device reports ${navigator.maxTouchPoints})`);
    this.text.textContent = lines.join('\n');
  }

  private exportCsv(): void {
    const q = (s: string): string => `"${s.replace(/"/g, '""')}"`;
    const rows: string[] = [
      `# GRIPLINE touch test`,
      `# exported_at,${new Date().toISOString()}`,
      `# user_agent,${q(navigator.userAgent)}`,
      `# screen,${screen.width}x${screen.height}  viewport,${window.innerWidth}x${window.innerHeight}  dpr,${window.devicePixelRatio}`,
      `# navigator.maxTouchPoints,${navigator.maxTouchPoints}  max_simultaneous_seen,${this.maxPointers}`,
      `# interference,${q(this.gResult || (this.gStart ? 'not finished' : 'not run'))}`,
      'section,t_ms_or_trial,type_or_pattern,id_or_result,button_or_detail,pointers_or_ms',
    ];
    for (const e of this.events) rows.push(`event,${e.t.toFixed(1)},${e.type},${e.id},${e.button ?? ''},${e.pointers}`);
    for (const t of this.runner.results) rows.push(`trial,${t.trial},${t.pattern},${t.pass ? 'pass' : 'fail'},${q(t.detail)},${t.ms}`);
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `drift-x-touch-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

export const TOUCH_PATTERN_COUNT = PATTERNS.length;
