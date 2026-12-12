import type { RateLimiter } from '../env';

/**
 * A fixed-window counter held in memory: `limit` requests per key in each
 * window. The Durable Object uses it too: there is only one of those, so
 * its counts cover every visitor.
 */
export function createMemoryRateLimiter({
  limit,
  windowMs,
  now = () => Date.now(),
  maxKeys = 10_000,
}: {
  limit: number;
  windowMs: number;
  now?: () => number;
  /** Caps memory use: past this many keys, expired windows are cleared. */
  maxKeys?: number;
}): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    limit({ key }) {
      const time = now();
      if (windows.size >= maxKeys) {
        for (const [k, w] of windows) if (time - w.start >= windowMs) windows.delete(k);
      }
      const current = windows.get(key);
      if (!current || time - current.start >= windowMs) {
        windows.set(key, { start: time, count: 1 });
        return Promise.resolve({ success: true });
      }
      current.count += 1;
      return Promise.resolve({ success: current.count <= limit });
    },
  };
}
