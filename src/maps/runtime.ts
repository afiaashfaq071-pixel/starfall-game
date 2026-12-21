import type { QualityTier } from '../quality';
import { resolveMapQuality, type EffectiveQuality } from './map-quality';
import { getMap } from './registry';
import { ResourceTracker, type DisposeReport } from './resources';
import type { ContentId, MapDefinition } from './types';
import type { MapWorld } from './world';

/** Anything nodes can be added to and removed from. A Three.js Scene satisfies this. */
export interface SceneHost {
  add(node: object): void;
  remove(node: object): void;
}

/** What a content builder receives. */
export interface BuildContext {
  readonly def: MapDefinition;
  readonly quality: EffectiveQuality;
  readonly resources: ResourceTracker;
  /** Add a node to the scene. The runtime removes it again on unload. */
  add(node: object): void;
}

/** A module that creates the scene content for a map and returns its simulation world. */
export interface MapContent {
  build(ctx: BuildContext): MapWorld;
}

export type ContentLoader = (id: ContentId) => Promise<MapContent>;

export interface LoadedMap {
  readonly def: MapDefinition;
  readonly world: MapWorld;
  readonly resources: ResourceTracker;
}

export type RuntimeState = 'idle' | 'loading' | 'ready' | 'error';

export class MapLoadCancelledError extends Error {
  constructor(readonly mapId: string) {
    super(`Loading map "${mapId}" was replaced by a newer request`);
    this.name = 'MapLoadCancelledError';
  }
}

export interface RuntimeHooks {
  /** Called after the previous map is gone and before content is built, so the environment is ready. */
  onEnvironment?(def: MapDefinition, quality: EffectiveQuality): void;
  /** Called first thing in unload(), before the map's objects are removed and disposed. */
  onUnload?(): void;
}

/**
 * Holds at most one map in memory. Loading a map first unloads the current one, so two maps never
 * coexist (this matters on a 4 GB phone). Repeated requests for the map already loading or loaded do
 * no extra work.
 */
export class MapRuntime {
  private _state: RuntimeState = 'idle';
  private _current: LoadedMap | null = null;
  private _error: unknown = null;
  private nodes: object[] = [];
  private seq = 0;
  private pending: { id: string; promise: Promise<LoadedMap> } | null = null;
  loads = 0;
  unloads = 0;
  lastDispose: DisposeReport | null = null;

  constructor(
    private readonly host: SceneHost,
    private readonly loadContent: ContentLoader,
    private tier: QualityTier,
    private readonly hooks: RuntimeHooks = {},
  ) {}

  get state(): RuntimeState {
    return this._state;
  }
  get current(): LoadedMap | null {
    return this._current;
  }
  get lastError(): unknown {
    return this._error;
  }

  /** Change the quality used by the next load. Call reload() to rebuild the current map with it. */
  setTier(tier: QualityTier): void {
    this.tier = tier;
  }

  /** Unload and load the current map again, for example after a quality change. Rejects if no map is loaded. */
  reload(): Promise<LoadedMap> {
    const id = this._current?.def.id;
    if (!id) return Promise.reject(new Error('No map is loaded'));
    this.unload();
    return this.load(id);
  }

  /**
   * Load a map by id. Rejects with UnknownMapError for a bad id WITHOUT touching the current map.
   * A newer load() or an unload() cancels this one, which then rejects with MapLoadCancelledError.
   */
  load(id: string): Promise<LoadedMap> {
    let def: MapDefinition;
    try {
      def = getMap(id);
    } catch (e) {
      return Promise.reject(e);
    }
    if (this._state === 'ready' && this._current?.def.id === id) return Promise.resolve(this._current);
    if (this._state === 'loading' && this.pending?.id === id) return this.pending.promise;

    this.unload(); // also cancels any load in flight
    const mySeq = this.seq;
    this._state = 'loading';
    this._error = null;
    const promise = this.build(def, mySeq);
    this.pending = { id, promise };
    return promise;
  }

  /** Remove the current map from the scene and dispose everything it owned. Cancels a load in flight. */
  unload(): DisposeReport | null {
    this.seq++;
    this.pending = null;
    this.hooks.onUnload?.();
    const cur = this._current;
    this._current = null;
    this._state = 'idle';
    if (!cur) return null;
    const report = this.teardown(cur.resources);
    this.unloads++;
    return report;
  }

  private teardown(resources: ResourceTracker): DisposeReport {
    for (const n of this.nodes) {
      try {
        this.host.remove(n);
      } catch {
        /* a failed removal must not stop disposal */
      }
    }
    this.nodes = [];
    const report = resources.disposeAll();
    this.lastDispose = report;
    return report;
  }

  private async build(def: MapDefinition, mySeq: number): Promise<LoadedMap> {
    let resources: ResourceTracker | null = null;
    try {
      const quality = resolveMapQuality(def, this.tier);
      this.hooks.onEnvironment?.(def, quality);
      const content = await this.loadContent(def.content);
      if (mySeq !== this.seq) throw new MapLoadCancelledError(def.id);

      resources = new ResourceTracker();
      const res = resources;
      const ctx: BuildContext = {
        def,
        quality,
        resources: res,
        add: (node) => {
          this.host.add(node);
          this.nodes.push(node);
        },
      };
      const world = content.build(ctx);
      if (mySeq !== this.seq) throw new MapLoadCancelledError(def.id); // cannot normally happen: build is synchronous

      const loaded: LoadedMap = { def, world, resources: res };
      this._current = loaded;
      this._state = 'ready';
      this.pending = null;
      this.loads++;
      return loaded;
    } catch (e) {
      if (resources) this.teardown(resources); // roll back a partly built map
      if (mySeq === this.seq && !(e instanceof MapLoadCancelledError)) {
        this._state = 'error';
        this._error = e;
        this.pending = null;
      }
      throw e;
    }
  }
}
