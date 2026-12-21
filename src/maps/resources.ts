export interface Disposable {
  dispose(): void;
}

export interface DisposeReport {
  disposed: number;
  errors: unknown[];
}

/**
 * Tracks everything a map owns so it can be released together. The same object registered twice is
 * disposed once. Disposal runs newest first, continues past errors, and is safe to call twice.
 */
export class ResourceTracker {
  private items: Disposable[] = [];
  private seen = new Set<Disposable>();
  private sharedItems = new Map<string, Disposable>();
  private done = false;

  get count(): number {
    return this.items.length;
  }

  get isDisposed(): boolean {
    return this.done;
  }

  own<T extends Disposable>(item: T): T {
    if (this.done) throw new Error('ResourceTracker already disposed');
    if (!this.seen.has(item)) {
      this.seen.add(item);
      this.items.push(item);
    }
    return item;
  }

  /** Register a cleanup that is not a resource object. */
  cleanup(fn: () => void): void {
    this.own({ dispose: fn });
  }

  /** One instance per key for the life of the map, for example a material used by many meshes. */
  shared<T extends Disposable>(key: string, create: () => T): T {
    const existing = this.sharedItems.get(key);
    if (existing) return existing as T;
    const made = this.own(create());
    this.sharedItems.set(key, made);
    return made;
  }

  disposeAll(): DisposeReport {
    if (this.done) return { disposed: 0, errors: [] };
    this.done = true;
    const errors: unknown[] = [];
    let disposed = 0;
    for (let i = this.items.length - 1; i >= 0; i--) {
      try {
        this.items[i].dispose();
        disposed++;
      } catch (e) {
        errors.push(e);
      }
    }
    this.items = [];
    this.seen.clear();
    this.sharedItems.clear();
    return { disposed, errors };
  }
}
