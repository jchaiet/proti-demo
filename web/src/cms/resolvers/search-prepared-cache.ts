import "server-only";

// Process-local retention only. These are conservative accounting limits, not
// measurements of V8 heap usage. Source freshness always comes from Next.
export const PREPARED_SEARCH_MAX_BYTES = 96 * 1024 * 1024;
export const PREPARED_SEARCH_MAX_ENTRIES = 8;
export const PREPARED_SEARCH_RETENTION_MS = 60_000;

interface Entry<T> {
  revision: string;
  value: T;
  bytes: number;
  expiresAt: number;
}

/** Bounded LRU. No timers, source reads, promises or query-specific state. */
export class PreparedSearchCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private bytes = 0;

  constructor(
    private readonly limits = {
      maxBytes: PREPARED_SEARCH_MAX_BYTES,
      maxEntries: PREPARED_SEARCH_MAX_ENTRIES,
      retentionMs: PREPARED_SEARCH_RETENTION_MS,
    },
    private readonly now = () => performance.now(),
  ) {}

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.bytes -= entry.bytes;
    this.entries.delete(key);
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.remove(key);
    }
  }

  read(key: string, revision: string): T | undefined {
    this.pruneExpired(this.now());
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.revision !== revision) {
      this.remove(key);
      return undefined;
    }
    // Promote without extending the entry's lifetime.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  write(key: string, revision: string, value: T, bytes: number): void {
    const now = this.now();
    this.pruneExpired(now);
    this.remove(key);
    if (!Number.isFinite(bytes) || bytes < 0 || bytes > this.limits.maxBytes) {
      return;
    }
    while (
      this.entries.size > 0 &&
      (this.entries.size >= this.limits.maxEntries ||
        this.bytes + bytes > this.limits.maxBytes)
    ) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    if (this.limits.maxEntries <= 0) return;
    this.entries.set(key, {
      revision,
      value,
      bytes,
      expiresAt: now + this.limits.retentionMs,
    });
    this.bytes += bytes;
  }
}
