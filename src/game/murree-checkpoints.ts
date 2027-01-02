import { FINISH_RUNOUT } from './murree-layout';
import { MURREE_SPAWN, pointAt, newProj, type MurreeNetwork, type Proj, type Road } from './murree-map';
import type { StorageLike } from '../save/best-score';

/** The three routes. The start road is shared; Routes A and B and the finish road share the end. */
export type RouteKey = 'a' | 'b' | 'c';
export const ROUTES: readonly RouteKey[] = ['a', 'b', 'c'];
export const ROUTE_NAMES: Record<RouteKey, string> = { a: 'Route A', b: 'Route B', c: 'Route C' };
const ROAD_ROUTE: Record<string, RouteKey> = { 'route-a': 'a', 'route-b': 'b', 'route-c': 'c' };

export interface Checkpoint {
  id: number;
  kind: 'cp' | 'finish';
  road: string;
  s: number;
  x: number;
  z: number;
  y: number;
  psi: number;
  /** Half the width of the arch's road (asphalt plus shoulders). */
  half: number;
  /** The routes whose sequence contains this checkpoint. */
  routes: RouteKey[];
}

export interface CheckpointLayout {
  readonly all: Checkpoint[];
  readonly route: Record<RouteKey, Checkpoint[]>;
}

/** Distance from a zone (tunnel, bridge, flyover) a checkpoint keeps, and the furthest it is moved to get there (m). */
const ZONE_CLEAR = 45;
const ZONE_SEARCH = 320;
/** Where the shared start checkpoint and the finish line sit. */
const START_CP_S = 400;
const FINISH_S = FINISH_RUNOUT - 20;

/** Move a distance along a road out of every structure (and off the short, flared junction mouths). */
function clearOfZones(road: Road, s: number): number {
  const bad = (q: number): boolean => road.zones.some((z) => q > z.s0 - ZONE_CLEAR && q < z.s1 + ZONE_CLEAR);
  if (!bad(s)) return s;
  for (let d = 10; d <= ZONE_SEARCH; d += 10) {
    if (s - d > 150 && !bad(s - d)) return s - d;
    if (s + d < road.length - 150 && !bad(s + d)) return s + d;
  }
  return s;
}

/**
 * Checkpoints about every kilometre: one on the shared start road, a run along each route (evenly spread between a first offset and
 * an end margin so the gaps stay near 1 km, also across the shared start and the shared finish), and a finish line per route at the
 * end of the finish run. Route sequence = start checkpoint, the route's own, finish.
 */
export function buildCheckpoints(net: MurreeNetwork): CheckpointLayout {
  const all: Checkpoint[] = [];
  const make = (roadId: string, s: number, kind: 'cp' | 'finish', routes: RouteKey[]): Checkpoint => {
    const road = net.roadById(roadId);
    const p = pointAt(road, s);
    const cp: Checkpoint = { id: all.length, kind, road: roadId, s, x: p.x, z: p.z, y: p.y, psi: p.psi, half: p.hw + p.sh, routes };
    all.push(cp);
    return cp;
  };
  const startCp = make('start', START_CP_S, 'cp', [...ROUTES]);
  const own: Record<RouteKey, Checkpoint[]> = { a: [], b: [], c: [] };
  // [first offset, end margin]: chosen so the gap across each join is also about 1 km
  const plan: Record<RouteKey, [string, number, number]> = { a: ['route-a', 700, 500], b: ['route-b', 700, 500], c: ['route-c', 900, 750] };
  for (const k of ROUTES) {
    const [id, first, margin] = plan[k];
    const road = net.roadById(id);
    const span = road.length - first - margin;
    const m = Math.round(span / 1000) + 1;
    for (let i = 0; i < m; i++) own[k].push(make(id, clearOfZones(road, first + (span * i) / (m - 1)), 'cp', [k]));
  }
  const finish: Record<RouteKey, Checkpoint> = { a: make('finish-run', FINISH_S, 'finish', ['a']), b: make('finish-run', FINISH_S, 'finish', ['b']), c: make('finish-run', FINISH_S, 'finish', ['c']) };
  const route = { a: [startCp, ...own.a, finish.a], b: [startCp, ...own.b, finish.b], c: [startCp, ...own.c, finish.c] };
  return { all, route };
}

export type ProgressEvent =
  | { kind: 'checkpoint'; route: RouteKey; n: number; total: number }
  | { kind: 'finish'; route: RouteKey; total: number }
  | { kind: 'locked'; route: RouteKey; remaining: number };

export const PROGRESS_KEY = 'gripline.murree.progress';
/** Half the car's length (m): the rear of the car is this far behind the position the physics tracks. */
export const CAR_HALF_LENGTH = 2.3;

/**
 * Checkpoint progress for Murree. A checkpoint counts only when the WHOLE car has gone through its arch, forwards (the rear of the
 * car crosses the arch plane, inside the arch's width, on the arch's level). Only the next checkpoint of the route being driven can
 * count, in order; the finish line counts only once every earlier checkpoint of that route is done. Done checkpoints are saved on
 * the device and stay done across restarts, and across closing and reopening the game.
 */
export class MurreeProgress {
  readonly done = new Set<number>();
  readonly finished = new Set<RouteKey>();
  route: RouteKey | null = null;
  lastId: number | null = null;
  private events: ProgressEvent[] = [];
  private readonly prevSd = new Map<number, number>();
  private readonly tmp: Proj = newProj();
  private lockedAt = -1e9;
  private clock = 0;

  constructor(
    private readonly net: MurreeNetwork,
    readonly layout: CheckpointLayout,
    private readonly storage: StorageLike | null,
  ) {
    this.load();
  }

  private load(): void {
    try {
      const raw = this.storage?.getItem(PROGRESS_KEY);
      if (!raw) return;
      const o = JSON.parse(raw) as { done?: unknown; finished?: unknown; last?: unknown };
      if (Array.isArray(o.done)) for (const id of o.done) if (typeof id === 'number' && this.layout.all[id]) this.done.add(id);
      if (Array.isArray(o.finished)) for (const k of o.finished) if (k === 'a' || k === 'b' || k === 'c') this.finished.add(k);
      if (typeof o.last === 'number' && this.layout.all[o.last] && this.layout.all[o.last].kind === 'cp') this.lastId = o.last;
    } catch {
      /* unreadable save: start fresh */
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(PROGRESS_KEY, JSON.stringify({ done: [...this.done], finished: [...this.finished], last: this.lastId }));
    } catch {
      /* storage can be full or blocked; the game still works */
    }
  }

  /** Done (green) checkpoint? The finish arch turns green as soon as it is unlocked. */
  isDone(cp: Checkpoint): boolean {
    if (cp.kind === 'finish') return this.finished.has(cp.routes[0]) || this.finishUnlocked(cp.routes[0]);
    return this.done.has(cp.id);
  }

  private isReallyDone(cp: Checkpoint): boolean {
    return cp.kind === 'finish' ? this.finished.has(cp.routes[0]) : this.done.has(cp.id);
  }

  finishUnlocked(route: RouteKey): boolean {
    return this.layout.route[route].every((c) => c.kind === 'finish' || this.done.has(c.id));
  }

  /** The next checkpoint to take on a route (the finish once everything before it is done; null once the route is finished). */
  next(route: RouteKey): Checkpoint | null {
    for (const c of this.layout.route[route]) if (!this.isReallyDone(c)) return c;
    return null;
  }

  /** What the HUD shows: route, checkpoints done out of the route's total (the finish line is the last one). */
  counts(): { route: RouteKey | null; done: number; total: number; next: Checkpoint | null; finishUnlocked: boolean } {
    const r = this.route;
    if (!r) return { route: null, done: this.done.has(this.layout.route.a[0].id) ? 1 : 0, total: 0, next: this.done.has(this.layout.route.a[0].id) ? null : this.layout.route.a[0], finishUnlocked: false };
    const list = this.layout.route[r];
    return { route: r, done: list.filter((c) => this.isReallyDone(c)).length, total: list.length, next: this.next(r), finishUnlocked: this.finishUnlocked(r) };
  }

  /** Done, next or later, for drawing (maps, arches). 0 later, 1 next on the current route, 2 done. */
  status(cp: Checkpoint): 0 | 1 | 2 {
    if (this.isDone(cp)) return 2;
    const r = this.route;
    if (r && this.next(r)?.id === cp.id) return 1;
    return 0;
  }

  drain(): ProgressEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  private sd(cp: Checkpoint, x: number, z: number): { d: number; lat: number } {
    const dx = x - cp.x;
    const dz = z - cp.z;
    return { d: dx * Math.sin(cp.psi) + dz * Math.cos(cp.psi), lat: dx * Math.cos(cp.psi) - dz * Math.sin(cp.psi) };
  }

  /** True on the step the rear of the car crosses the arch plane, forwards, inside the arch, on its level. */
  private crossed(cp: Checkpoint, rx: number, rz: number): boolean {
    const near = Math.hypot(rx - cp.x, rz - cp.z) < 70;
    if (!near) {
      this.prevSd.delete(cp.id);
      return false;
    }
    const { d, lat } = this.sd(cp, rx, rz);
    const prev = this.prevSd.get(cp.id);
    this.prevSd.set(cp.id, d);
    if (prev === undefined || !(prev < 0) || d < 0) return false;
    if (Math.abs(lat) > cp.half) return false;
    const h = this.net.hintY;
    return !(h === h && Math.abs(h - cp.y) > 6);
  }

  /** Call once per physics step with the car's state (x, z, heading psi). */
  step(s: { x: number; z: number; psi: number }, dt = 1 / 120): void {
    this.clock += dt;
    if (this.net.project(s.x, s.z, this.tmp, this.net.hintY) && this.tmp.excess < 4) {
      const id = this.net.roads[this.tmp.road].id;
      if (ROAD_ROUTE[id]) this.route = ROAD_ROUTE[id];
      else if (id === 'start') this.route = null;
    }
    const rx = s.x - Math.sin(s.psi) * CAR_HALF_LENGTH;
    const rz = s.z - Math.cos(s.psi) * CAR_HALF_LENGTH;
    const r = this.route;
    if (!r) {
      const st = this.layout.route.a[0];
      if (!this.done.has(st.id) && this.crossed(st, rx, rz)) this.complete(st, 'a');
      return;
    }
    const nx = this.next(r);
    const list = this.layout.route[r];
    const fin = list[list.length - 1];
    if (nx && nx.kind === 'cp' && this.crossed(nx, rx, rz)) this.complete(nx, r);
    else if (nx && nx.kind === 'finish' && this.crossed(fin, rx, rz)) this.complete(fin, r);
    else if (nx && nx.kind === 'cp' && this.crossed(fin, rx, rz) && this.clock - this.lockedAt > 3) {
      this.lockedAt = this.clock;
      this.events.push({ kind: 'locked', route: r, remaining: list.filter((c) => c.kind === 'cp' && !this.done.has(c.id)).length });
    }
  }

  private complete(cp: Checkpoint, route: RouteKey): void {
    if (cp.kind === 'finish') {
      this.finished.add(route);
      this.lastId = null;
      this.events.push({ kind: 'finish', route, total: this.layout.route[route].length });
    } else {
      this.done.add(cp.id);
      this.lastId = cp.id;
      const list = this.layout.route[route];
      this.events.push({ kind: 'checkpoint', route, n: list.filter((c) => this.isReallyDone(c)).length, total: list.length });
    }
    this.prevSd.delete(cp.id);
    this.save();
  }

  /** Where a restart puts the car: just past the last checkpoint taken, or the start of the map. */
  respawn(): { x: number; z: number; psi: number } {
    this.prevSd.clear();
    const cp = this.lastId === null ? null : this.layout.all[this.lastId];
    if (!cp) {
      this.net.hintY = NaN;
      this.route = null;
      return { ...MURREE_SPAWN };
    }
    const p = pointAt(this.net.roadById(cp.road), cp.s + 9);
    this.net.hintY = p.y;
    this.route = cp.routes.length === 1 ? cp.routes[0] : null;
    return { x: p.x, z: p.z, psi: p.psi };
  }
}

let active: MurreeProgress | null = null;
/** The progress of the Murree map that is loaded (null otherwise), for the HUD and the maps. */
export const getActiveProgress = (): MurreeProgress | null => active;
export const setActiveProgress = (p: MurreeProgress | null): void => {
  active = p;
};
