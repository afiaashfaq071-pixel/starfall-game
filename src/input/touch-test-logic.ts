import type { ButtonId } from './touch-tracker';

export interface PatternDef {
  id: string;
  title: string;
  instruction: string;
  /** Sequence of exact button sets that must be seen, in order. */
  steps: ButtonId[][];
  /** Seconds each step must be held. */
  holdSec: number[];
  /** Fingers that must be down in the first step (pattern F adds an extra finger on empty screen). */
  minPointers?: number;
  trials: number;
}

export const PATTERNS: PatternDef[] = [
  { id: 'A', title: 'GAS + LEFT + HANDBRAKE', instruction: 'Press all three together and hold 1 s, then lift all fingers.', steps: [['left', 'accel', 'handbrake']], holdSec: [1], trials: 20 },
  { id: 'B', title: 'GAS + RIGHT + BRAKE', instruction: 'Press all three together and hold 1 s, then lift all fingers.', steps: [['right', 'accel', 'brake']], holdSec: [1], trials: 20 },
  { id: 'C', title: 'FOUR FINGERS: LEFT + GAS + BRAKE + HANDBRAKE', instruction: 'Press all four together and hold 1 s, then lift all fingers.', steps: [['left', 'accel', 'brake', 'handbrake']], holdSec: [1], trials: 20 },
  {
    id: 'D',
    title: 'STAGGERED RELEASE',
    instruction: 'Hold all four, then lift one finger at a time in this order: LEFT, GAS, BRAKE (about 0.3 s apart). The rest must stay active.',
    steps: [['left', 'accel', 'brake', 'handbrake'], ['accel', 'brake', 'handbrake'], ['brake', 'handbrake'], ['handbrake']],
    holdSec: [0.5, 0.2, 0.2, 0.3],
    trials: 20,
  },
  { id: 'E', title: 'SLIDE LEFT TO RIGHT WHILE HOLDING GAS', instruction: 'Hold GAS, put another finger on LEFT, slide it to RIGHT without lifting.', steps: [['left', 'accel'], ['right', 'accel']], holdSec: [0.5, 0.5], trials: 20 },
  { id: 'F', title: 'EXTRA FINGER ON EMPTY SCREEN', instruction: 'Hold LEFT + GAS + BRAKE + HANDBRAKE, then put a fifth finger or palm on empty screen. Hold 1 s.', steps: [['left', 'accel', 'brake', 'handbrake']], holdSec: [1], minPointers: 5, trials: 20 },
];

export interface TrialResult {
  pattern: string;
  trial: number;
  pass: boolean;
  detail: string;
  ms: number;
}

export type Phase = 'idle' | 'running' | 'release' | 'done';

const same = (a: readonly ButtonId[], b: readonly ButtonId[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const TIMEOUT_MS = 8000;
const DEVIATION_MS = 400;

/** Judges touch trials from the live button set. Pure: feed it tick() with the current state. */
export class TrialRunner {
  phase: Phase = 'idle';
  patternIndex = 0;
  trial = 1;
  readonly results: TrialResult[] = [];
  private step = 0;
  private stepStart = 0;
  private trialStart = 0;
  private holdSince = -1;
  private deviantSince = -1;
  private cancelBase = 0;

  get pattern(): PatternDef {
    return PATTERNS[this.patternIndex];
  }

  start(now: number, cancels: number): void {
    if (this.phase === 'done') return;
    this.phase = 'running';
    this.beginTrial(now, cancels);
  }

  private beginTrial(now: number, cancels: number): void {
    this.step = 0;
    this.trialStart = now;
    this.stepStart = now;
    this.holdSince = -1;
    this.deviantSince = -1;
    this.cancelBase = cancels;
  }

  private finish(now: number, cancels: number, pass: boolean, detail: string): void {
    this.results.push({ pattern: this.pattern.id, trial: this.trial, pass, detail, ms: Math.round(now - this.trialStart) });
    void cancels;
    this.phase = 'release';
  }

  summary(): Array<{ id: string; pass: number; fail: number; trials: number }> {
    return PATTERNS.map((p) => {
      const r = this.results.filter((x) => x.pattern === p.id);
      return { id: p.id, pass: r.filter((x) => x.pass).length, fail: r.filter((x) => !x.pass).length, trials: p.trials };
    });
  }

  tick(now: number, held: readonly ButtonId[], pointers: number, cancels: number): void {
    const p = this.pattern;
    if (this.phase === 'release') {
      if (pointers === 0) {
        if (this.trial >= p.trials) {
          this.patternIndex++;
          this.trial = 1;
          this.phase = this.patternIndex >= PATTERNS.length ? 'done' : 'idle';
        } else {
          this.trial++;
          this.phase = 'running';
          this.beginTrial(now, cancels);
        }
      }
      return;
    }
    if (this.phase !== 'running') return;

    if (cancels > this.cancelBase) return this.finish(now, cancels, false, 'a touch was cancelled by the browser or system');
    const cur = p.steps[this.step];
    const prev = this.step > 0 ? p.steps[this.step - 1] : null;
    const need = this.step === 0 ? (p.minPointers ?? 0) : 0;
    const matches = same(held, cur) && pointers >= need;

    if (matches) {
      this.deviantSince = -1;
      if (this.holdSince < 0) this.holdSince = now;
      if (now - this.holdSince >= p.holdSec[this.step] * 1000) {
        if (this.step === p.steps.length - 1) return this.finish(now, cancels, true, 'ok');
        this.step++;
        this.holdSince = -1;
        this.stepStart = now;
      }
      return;
    }
    this.holdSince = -1;
    // Before the pattern first appears the user is still placing fingers; after that, only the previous or current set is allowed.
    if (this.step > 0 && !(prev && same(held, prev))) {
      if (this.deviantSince < 0) this.deviantSince = now;
      if (now - this.deviantSince > DEVIATION_MS) return this.finish(now, cancels, false, `unexpected buttons during step ${this.step + 1}: ${held.join('+') || 'none'}`);
    } else {
      this.deviantSince = -1;
    }
    if (now - this.stepStart > TIMEOUT_MS) this.finish(now, cancels, false, `timeout in step ${this.step + 1}, buttons seen: ${held.join('+') || 'none'}`);
  }
}
