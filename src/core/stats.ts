/**
 * Frame statistics and an exportable log for Phase 3 device testing.
 * Pure logic, no DOM, so it can be unit-tested in Node.
 */

export interface SecondSample {
  /** Milliseconds since the run started. */
  tMs: number;
  /** Frames drawn during that second. */
  fps: number;
  /** JS heap in MB where the browser reports it (Chrome only), else null. */
  heapMB: number | null;
}

export interface RecentStats {
  fps: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

const RING = 120;
const FRAME_LOG_CAPACITY = 60000; // about 33 minutes at 30 FPS
const FRAME_COLS = 3;

export class PerfStats {
  frames = 0;
  spikes = 0;
  worstMs = 0;
  logTruncated = false;
  readonly samples: SecondSample[] = [];

  private startMs = -1;
  private lastT = 0;
  private sumMs = 0;
  private readonly ring = new Float32Array(RING);
  private ringCount = 0;
  private ringIndex = 0;
  private readonly sortBuf = new Float32Array(RING);
  private readonly frameLog = new Float32Array(FRAME_LOG_CAPACITY * FRAME_COLS);
  private logCount = 0;
  private secondStart = 0;
  private secondFrames = 0;

  constructor(
    /** Frames longer than this count as spikes. */
    readonly spikeMs = 50,
    private readonly readHeapMB: () => number | null = () => null,
  ) {}

  /** Record one drawn frame. tMs is a clock in ms; dtMs is time since the previous drawn frame. */
  record(tMs: number, dtMs: number, cpuMs: number): void {
    if (this.startMs < 0) {
      this.startMs = tMs;
      this.secondStart = tMs;
    }
    const t = tMs - this.startMs;
    this.lastT = t;

    // Count seconds first, so the frame joins the correct second.
    if (tMs - this.secondStart >= 1000) {
      this.samples.push({
        tMs: Math.round(t),
        fps: this.secondFrames,
        heapMB: this.readHeapMB(),
      });
      this.secondStart = tMs;
      this.secondFrames = 0;
    }
    this.secondFrames++;

    if (dtMs <= 0) return; // first frame has no interval

    this.frames++;
    this.sumMs += dtMs;
    if (dtMs > this.spikeMs) this.spikes++;
    if (dtMs > this.worstMs) this.worstMs = dtMs;

    this.ring[this.ringIndex] = dtMs;
    this.ringIndex = (this.ringIndex + 1) % RING;
    if (this.ringCount < RING) this.ringCount++;

    if (this.logCount < FRAME_LOG_CAPACITY) {
      const o = this.logCount * FRAME_COLS;
      this.frameLog[o] = t;
      this.frameLog[o + 1] = dtMs;
      this.frameLog[o + 2] = cpuMs;
      this.logCount++;
    } else {
      this.logTruncated = true;
    }
  }

  get elapsedMs(): number {
    return Math.max(this.lastT, 0);
  }

  /** Average FPS over the whole run. */
  get runAvgFps(): number {
    return this.sumMs > 0 ? (this.frames * 1000) / this.sumMs : 0;
  }

  recent(): RecentStats {
    const n = this.ringCount;
    if (n === 0) return { fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
    let sum = 0;
    let max = 0;
    for (let i = 0; i < n; i++) {
      const v = this.ring[i];
      this.sortBuf[i] = v;
      sum += v;
      if (v > max) max = v;
    }
    const sorted = this.sortBuf.subarray(0, n).sort();
    const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
    const avg = sum / n;
    return { fps: 1000 / avg, avgMs: avg, p95Ms: p95, maxMs: max };
  }

  reset(): void {
    this.frames = 0;
    this.spikes = 0;
    this.worstMs = 0;
    this.logTruncated = false;
    this.samples.length = 0;
    this.startMs = -1;
    this.lastT = 0;
    this.sumMs = 0;
    this.ringCount = 0;
    this.ringIndex = 0;
    this.logCount = 0;
    this.secondFrames = 0;
  }

  /** CSV text: header lines starting with #, per-second samples, then per-frame rows. */
  toCsv(meta: Record<string, string | number>): string {
    const lines: string[] = ['# GRIPLINE performance log'];
    for (const [k, v] of Object.entries(meta)) lines.push(`# ${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`);
    lines.push(`# frames: ${this.frames}`);
    lines.push(`# run_avg_fps: ${this.runAvgFps.toFixed(2)}`);
    lines.push(`# spikes_over_${this.spikeMs}ms: ${this.spikes}`);
    lines.push(`# worst_frame_ms: ${this.worstMs.toFixed(1)}`);
    lines.push(`# run_seconds: ${(this.elapsedMs / 1000).toFixed(1)}`);
    if (this.logTruncated) lines.push('# per-frame log truncated at capacity');
    lines.push('# --- per-second samples ---');
    lines.push('t_ms,fps,heap_mb');
    for (const s of this.samples) lines.push(`${s.tMs},${s.fps},${s.heapMB === null ? '' : s.heapMB.toFixed(1)}`);
    lines.push('# --- per-frame ---');
    lines.push('t_ms,frame_ms,render_cpu_ms');
    for (let i = 0; i < this.logCount; i++) {
      const o = i * FRAME_COLS;
      lines.push(`${this.frameLog[o].toFixed(1)},${this.frameLog[o + 1].toFixed(2)},${this.frameLog[o + 2].toFixed(2)}`);
    }
    return lines.join('\n') + '\n';
  }
}
