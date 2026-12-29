import type { StorageLike } from '../save/best-score';

/**
 * Garage data and rules (pure logic, no DOM, unit tested).
 *
 * Four performance upgrades (Speed, Acceleration, Handling, Braking) each have 10 levels. Every level costs more than the
 * one before. Paint is a free colour choice. Changes are PENDING until the player confirms with DONE: DONE spends the coins
 * and saves; leaving the garage without DONE throws the pending changes away and spends nothing.
 *
 * Honest limits: no coin-earning system exists yet, so the wallet only holds what was saved earlier or granted for testing.
 * The upgrade levels are stored and shown, but they do not change driving physics yet (planned for Phase 2).
 */
export type UpgradeId = 'speed' | 'acceleration' | 'handling' | 'braking';
export const UPGRADE_IDS: readonly UpgradeId[] = ['speed', 'acceleration', 'handling', 'braking'];
export const UPGRADE_LABEL: Record<UpgradeId, string> = { speed: 'Speed', acceleration: 'Acceleration', handling: 'Handling', braking: 'Braking' };
export const MAX_LEVEL = 10;

export type GarageOption = 'speed' | 'acceleration' | 'paint' | 'handling' | 'braking';
/** Bottom row order, as requested. */
export const GARAGE_OPTIONS: readonly GarageOption[] = ['speed', 'acceleration', 'paint', 'handling', 'braking'];

/** Coins needed to go from `level` to `level + 1` (level 0..9). Strictly increasing. */
export function upgradeCost(level: number): number {
  const l = Math.max(0, Math.min(MAX_LEVEL - 1, Math.floor(level)));
  return 100 + 80 * l + 10 * l * l;
}

export interface PaintChoice {
  id: string;
  name: string;
  hex: number;
  /** Paint finish. Omitted means the standard gloss (metalness 0.2, roughness 0.3); a metallic paint sets its own. */
  finish?: { metalness: number; roughness: number };
}
/**
 * Exactly eight GT-R paints. The first is the default. Colours are tuned for the lit body, not the raw swatch.
 * The first four ids are the ones earlier versions saved, so an old save still resolves to the same paint.
 */
export const PAINTS: readonly PaintChoice[] = [
  { id: 'black', name: 'Black', hex: 0x24272d },
  { id: 'brown', name: 'Dark Brown', hex: 0x3d2515 },
  { id: 'white', name: 'White', hex: 0xe8eaee },
  { id: 'green', name: 'Dark Green', hex: 0x17502f },
  { id: 'racing-red', name: 'Racing Red', hex: 0xc3121b },
  { id: 'silver', name: 'Metallic Silver', hex: 0xaeb4bd, finish: { metalness: 0.45, roughness: 0.34 } },
  { id: 'blue', name: 'Deep Blue', hex: 0x15348a, finish: { metalness: 0.3, roughness: 0.3 } },
  { id: 'yellow', name: 'Yellow', hex: 0xe6b50c },
];
export const DEFAULT_PAINT = 'black';

export function findPaint(id: string): PaintChoice | undefined {
  return PAINTS.find((p) => p.id === id);
}

export type Levels = Record<UpgradeId, number>;
const zeroLevels = (): Levels => ({ speed: 0, acceleration: 0, handling: 0, braking: 0 });

export const COINS_KEY = 'gripline.coins';
export const GARAGE_KEY = 'gripline.garage';
/** One-time welcome balance for a brand-new player, and the marker that records it was given. */
export const STARTING_COINS = 10000;
export const WELCOME_KEY = 'gripline.welcome';
export const WELCOME_GRANTED = 'granted';

interface Saved {
  levels: Levels;
  paint: string;
}

function readInt(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

function loadSaved(storage: StorageLike | null): Saved {
  const out: Saved = { levels: zeroLevels(), paint: DEFAULT_PAINT };
  if (!storage) return out;
  try {
    const raw = storage.getItem(GARAGE_KEY);
    if (!raw) return out;
    const o = JSON.parse(raw) as { levels?: Record<string, unknown>; paint?: unknown };
    for (const id of UPGRADE_IDS) out.levels[id] = Math.min(MAX_LEVEL, readInt(o.levels?.[id]));
    if (typeof o.paint === 'string' && findPaint(o.paint)) out.paint = o.paint;
  } catch {
    /* unreadable save: start from defaults */
  }
  return out;
}

/**
 * Wallet start-up with a one-time welcome balance.
 * - Marker 'granted': the welcome balance was given before: never again, whatever the balance is now.
 * - A wallet with coins in it is an existing player's wallet: it is kept as it is, never topped up.
 * - No wallet, a damaged one, or a balance of 0 with NO upgrade ever bought: this player never owned any coins (there is no way to
 *   earn them yet, and 0 was only the old default), so they get STARTING_COINS once.
 * - A balance of 0 with upgrades bought means the coins were really spent: it stays 0.
 * - The wallet is written before the marker, so a failure in between can never lead to a second award.
 * - Without usable storage the balance exists for this session only.
 */
export function initWallet(storage: StorageLike | null): number {
  if (!storage) return STARTING_COINS;
  let raw: string | null;
  let marker: string | null;
  let hasUpgrades: boolean;
  try {
    raw = storage.getItem(COINS_KEY);
    marker = storage.getItem(WELCOME_KEY);
    hasUpgrades = UPGRADE_IDS.some((id) => loadSaved(storage).levels[id] > 0);
  } catch {
    return STARTING_COINS; // storage unreadable: session-only balance, nothing is persisted
  }
  const n = raw === null ? 0 : readInt(Number(raw));
  const put = (coins: number, mark: string): void => {
    try {
      if (String(coins) !== raw) storage.setItem(COINS_KEY, String(coins));
      storage.setItem(WELCOME_KEY, mark);
    } catch {
      /* ignore */
    }
  };
  if (marker === WELCOME_GRANTED || n > 0 || hasUpgrades) {
    put(n, marker === WELCOME_GRANTED ? WELCOME_GRANTED : '1'); // keep (and repair a damaged value) without awarding anything
    return n;
  }
  put(STARTING_COINS, WELCOME_GRANTED);
  return STARTING_COINS;
}

export type DoneResult = { ok: true; spent: number } | { ok: false; reason: 'nothing' | 'coins' | 'save'; need?: number };

export class Garage {
  private coinsV = 0;
  private saved: Saved;
  private pLevels: Levels;
  private pPaint: string;

  constructor(private readonly storage: StorageLike | null) {
    this.coinsV = initWallet(storage);
    this.saved = loadSaved(storage);
    this.pLevels = { ...this.saved.levels };
    this.pPaint = this.saved.paint;
  }

  get coins(): number {
    return this.coinsV;
  }

  /** Testing/development only: set the wallet (used by the ?coins=N link in development builds). Saved like any other change. */
  grantCoins(n: number): void {
    this.coinsV = readInt(n);
    this.writeCoins();
    try {
      this.storage?.setItem(WELCOME_KEY, WELCOME_GRANTED); // a wallet that was set by hand never receives the welcome balance later
    } catch {
      /* ignore */
    }
  }

  level(id: UpgradeId): number {
    return this.saved.levels[id];
  }
  pendingLevel(id: UpgradeId): number {
    return this.pLevels[id];
  }
  get paint(): string {
    return this.saved.paint;
  }
  get pendingPaint(): string {
    return this.pPaint;
  }

  /** Cost of the next level for this upgrade (counting pending levels), or null at the maximum. */
  nextCost(id: UpgradeId): number | null {
    const l = this.pLevels[id];
    return l >= MAX_LEVEL ? null : upgradeCost(l);
  }

  /** Total coins the pending levels would cost. */
  pendingCost(): number {
    let sum = 0;
    for (const id of UPGRADE_IDS) for (let l = this.saved.levels[id]; l < this.pLevels[id]; l++) sum += upgradeCost(l);
    return sum;
  }

  hasPending(): boolean {
    return this.pPaint !== this.saved.paint || UPGRADE_IDS.some((id) => this.pLevels[id] !== this.saved.levels[id]);
  }

  /** Add one pending level. Refused (nothing changes) at the maximum or when the wallet could not pay for it. */
  raise(id: UpgradeId): { ok: true } | { ok: false; reason: 'max' | 'coins'; need?: number } {
    const cost = this.nextCost(id);
    if (cost === null) return { ok: false, reason: 'max' };
    const total = this.pendingCost() + cost;
    if (total > this.coinsV) return { ok: false, reason: 'coins', need: total - this.coinsV };
    this.pLevels[id] += 1;
    return { ok: true };
  }

  /** Take back one pending level (never below the confirmed level). */
  lower(id: UpgradeId): boolean {
    if (this.pLevels[id] <= this.saved.levels[id]) return false;
    this.pLevels[id] -= 1;
    return true;
  }

  setPaint(id: string): boolean {
    if (!findPaint(id)) return false;
    this.pPaint = id;
    return true;
  }

  /** Confirm: spend the coins and save. Nothing is spent or changed if it cannot be paid or saved. */
  done(): DoneResult {
    if (!this.hasPending()) return { ok: false, reason: 'nothing' };
    const cost = this.pendingCost();
    if (cost > this.coinsV) return { ok: false, reason: 'coins', need: cost - this.coinsV };
    const next: Saved = { levels: { ...this.pLevels }, paint: this.pPaint };
    const coins = this.coinsV - cost;
    if (!this.write(next, coins)) return { ok: false, reason: 'save' };
    this.saved = next;
    this.coinsV = coins;
    return { ok: true, spent: cost };
  }

  /** Leave without DONE: pending changes are dropped, no coins are spent. */
  discard(): void {
    this.pLevels = { ...this.saved.levels };
    this.pPaint = this.saved.paint;
  }

  private write(s: Saved, coins: number): boolean {
    if (!this.storage) return true; // no storage (private mode): the session still works, nothing persists
    try {
      this.storage.setItem(GARAGE_KEY, JSON.stringify(s));
      this.storage.setItem(COINS_KEY, String(coins));
      return this.storage.getItem(COINS_KEY) === String(coins);
    } catch {
      return false;
    }
  }

  private writeCoins(): void {
    try {
      this.storage?.setItem(COINS_KEY, String(this.coinsV));
    } catch {
      /* ignore */
    }
  }
}

/**
 * ?coins=N from the page address: a DEVELOPMENT-ONLY testing shortcut. `isDev` must come from the build (Vite's
 * import.meta.env.DEV, false in every production build); when it is false the parameter is ignored completely.
 * Returns null when not allowed, absent or invalid.
 */
export function coinsFromQuery(search: string, isDev: boolean): number | null {
  if (!isDev) return null;
  const v = new URLSearchParams(search).get('coins');
  if (v === null || !/^\d{1,9}$/.test(v)) return null;
  return Number(v);
}

export function isUpgrade(o: GarageOption): o is UpgradeId {
  return o !== 'paint';
}
