// Tiny test harness so tests need no dependency and no @types/node.
declare const process: { exit(code: number): never; argv: string[] };

type Fn = () => void | Promise<void>;
const tests: Array<{ name: string; fn: Fn }> = [];
const notes: string[] = [];

export function test(name: string, fn: Fn): void {
  tests.push({ name, fn });
}

/** Record a measured value so it appears in the report. */
export function note(line: string): void {
  notes.push(line);
}

export function ok(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

export function inBand(label: string, value: number, lo: number, hi: number): void {
  note(`    ${label}: ${Number.isFinite(value) ? value.toFixed(3) : String(value)} (band ${lo} to ${hi})`);
  ok(Number.isFinite(value) && value >= lo && value <= hi, `${label} = ${value} outside ${lo}..${hi}`);
}

export async function run(): Promise<void> {
  let failed = 0;
  for (const t of tests) {
    notes.length = 0;
    try {
      await t.fn();
      console.log(`PASS  ${t.name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${t.name}\n      ${(e as Error).message}`);
    }
    for (const n of notes) console.log(n);
  }
  console.log(`\n${tests.length - failed} passed, ${failed} failed, ${tests.length} total`);
  process.exit(failed ? 1 : 0);
}
