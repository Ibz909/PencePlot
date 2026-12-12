/**
 * A small key-value store with expiry: the shape of Cloudflare KV, kept by
 * the Durable Object (store/core.ts) once deployed. Single reads and writes
 * are immediate and consistent, but there are no transactions: two requests
 * reading then writing one key can overwrite each other, which is
 * acceptable for a single-visitor demo.
 */
export interface KvStore {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: {
      /** Seconds from now until the key is deleted (at least 60 on Cloudflare). */
      expirationTtl?: number;
      /** Seconds since the Unix epoch at which the key is deleted. */
      expiration?: number;
    },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * A KV store held in memory, with expiry, for local development and tests.
 * Each Worker isolate would keep its own copy, so it is never used once
 * deployed: there the STORE binding is required.
 */
export function createMemoryKv(now: () => number = () => Date.now()): KvStore & { size(): number } {
  const entries = new Map<string, { value: string; expiresAt: number | null }>();

  const live = (key: string) => {
    const entry = entries.get(key);
    if (entry?.expiresAt != null && entry.expiresAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    get: (key) => Promise.resolve(live(key)?.value ?? null),
    put(key, value, options = {}) {
      const expiresAt =
        options.expiration !== undefined
          ? options.expiration * 1000
          : options.expirationTtl !== undefined
            ? now() + options.expirationTtl * 1000
            : null;
      entries.set(key, { value, expiresAt });
      return Promise.resolve();
    },
    delete(key) {
      entries.delete(key);
      return Promise.resolve();
    },
    size() {
      for (const key of [...entries.keys()]) live(key);
      return entries.size;
    },
  };
}

/** Reads a JSON value, treating a missing or unreadable one as absent. */
export async function getJson<T>(kv: KvStore, key: string): Promise<T | null> {
  const text = await kv.get(key);
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
