import { storageGet, storageSet } from './storage';

/**
 * One JSON document per game, kept in localStorage.
 * Writes are debounced; flush() forces one.
 */
export class SaveStore<T extends { v: number }> {
  private data: T;
  private timer: number | null = null;
  readonly maxBytes = 500 * 1024;

  constructor(
    private key: string,
    private fresh: () => T,
    private migrate: (old: unknown) => T | null = () => null,
  ) {
    this.data = this.fresh();
  }

  /** Read existing data before any write, so earlier progress is never lost. */
  load(): T {
    const raw = storageGet(this.key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const base = this.fresh();
        if (parsed && parsed.v === base.v) this.data = { ...base, ...parsed };
        else this.data = this.migrate(parsed) ?? base;
      } catch {
        this.data = this.fresh();
      }
    }
    return this.data;
  }

  get(): T {
    return this.data;
  }

  /** Mutate, then save soon. */
  update(fn: (d: T) => void, immediate = false) {
    fn(this.data);
    if (immediate) this.flush();
    else if (this.timer == null) this.timer = window.setTimeout(() => this.flush(), 400);
  }

  flush() {
    if (this.timer != null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const raw = JSON.stringify(this.data);
    if (raw.length > this.maxBytes) console.warn('[save] over budget', raw.length);
    storageSet(this.key, raw);
  }

  bytes(): number {
    return JSON.stringify(this.data).length;
  }
}
