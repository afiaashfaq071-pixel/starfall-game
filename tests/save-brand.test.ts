import { ok, run, test } from './harness';
import { BEST_KEY, LEGACY_BEST_KEY, loadBest, migrateBest, saveBest, type StorageLike } from '../src/save/best-score';

declare const require: (m: string) => { readFileSync(p: string): { length: number }; createHash(a: string): { update(d: unknown): { digest(f: string): string } } };

class MemStorage implements StorageLike {
  data = new Map<string, string>();
  failWrites = false;
  swallowWrites = false;
  getItem(k: string): string | null {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    if (!this.swallowWrites) this.data.set(k, v);
  }
}

test('SAVE the old best score is copied to the new key and the old key is kept', () => {
  const s = new MemStorage();
  s.data.set(LEGACY_BEST_KEY, '1234');
  ok(migrateBest(s) === 'migrated', 'result');
  ok(s.getItem(BEST_KEY) === '1234', 'new key value');
  ok(s.getItem(LEGACY_BEST_KEY) === '1234', 'legacy key must not be deleted');
  ok(loadBest(s) === 1234, 'load');
});

test('SAVE migration is idempotent and the new key wins over the old one', () => {
  const s = new MemStorage();
  s.data.set(LEGACY_BEST_KEY, '500');
  migrateBest(s);
  saveBest(s, 900);
  ok(migrateBest(s) === 'not-needed', 'second run');
  ok(loadBest(s) === 900 && s.getItem(LEGACY_BEST_KEY) === '500', 'new value overwritten by legacy');
});

test('SAVE no legacy value, junk values and missing storage all give 0 without writing', () => {
  const s = new MemStorage();
  ok(migrateBest(s) === 'no-legacy-value' && loadBest(s) === 0 && s.data.size === 0, 'empty');
  for (const junk of ['abc', '-5', '0', 'NaN', 'Infinity', '']) {
    const j = new MemStorage();
    j.data.set(LEGACY_BEST_KEY, junk);
    ok(migrateBest(j) === 'no-legacy-value' && loadBest(j) === 0 && j.getItem(BEST_KEY) === null, `junk "${junk}"`);
  }
  ok(loadBest(null) === 0, 'null storage');
  saveBest(null, 10);
});

test('SAVE a failed or lost write never loses the old score', () => {
  const s = new MemStorage();
  s.data.set(LEGACY_BEST_KEY, '777');
  s.failWrites = true;
  ok(migrateBest(s) === 'failed', 'throwing write');
  ok(loadBest(s) === 777 && s.getItem(LEGACY_BEST_KEY) === '777', 'fallback to legacy');
  const t = new MemStorage();
  t.data.set(LEGACY_BEST_KEY, '321');
  t.swallowWrites = true;
  ok(migrateBest(t) === 'failed', 'silently dropped write is detected by the read-back');
  ok(loadBest(t) === 321, 'fallback');
  saveBest(s, 5); // must not throw
});

test('SAVE storage that throws on read does not crash', () => {
  const bad: StorageLike = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
  };
  ok(loadBest(bad) === 0 && migrateBest(bad) === 'failed', 'reads');
});

test('BRAND the approved logo and splash are present and byte-identical to the supplied files', () => {
  const fs = require('fs');
  const crypto = require('crypto');
  const expected: Array<[string, string, number]> = [
    ['public/assets/branding/gripline-logo.jpg', '7f8523608d7d819b9047df8f05cb4cf15da8d2acef2ea5198a523086157d49eb', 279362],
    ['public/assets/branding/gripline-banner.jpg', '8f265e7e7ca0af36f941768b005f591efe05f193937ceacf51bef746934e2a51', 224378],
    ['public/assets/branding/gripline-splash.jpg', 'fcfbfd6a2f774cc7083c849387aaaa9341248b91e572d1a3d097b68f0635eee8', 258765],
  ];
  for (const [path, sha, size] of expected) {
    const data = fs.readFileSync(path);
    ok(data.length === size, `${path} size ${data.length}`);
    ok(crypto.createHash('sha256').update(data).digest('hex') === sha, `${path} hash changed`);
  }
});

void run();
