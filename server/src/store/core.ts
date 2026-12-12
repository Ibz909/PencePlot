import { sha256Hex } from '../lib/hmac';
import { createMemoryRateLimiter } from '../lib/memoryRateLimiter';
import {
  AI_RATE_LIMIT_PER_MINUTE,
  DAILY_NEURON_CAP,
  RATE_LIMIT_PER_MINUTE,
  RATE_LIMIT_WINDOW_SECONDS,
  VISITOR_AI_REQUESTS_PER_DAY,
} from '../limits';
import type { AiStart, DemoStoreApi, MinuteLimit } from './types';

/** The part of a Durable Object's SQL API used here, so tests can use Node's SQLite. */
export interface SqlRunner {
  exec(
    query: string,
    ...bindings: (string | number | null)[]
  ): { toArray(): Record<string, unknown>[] };
}

export interface StoreCore extends DemoStoreApi {
  /** Deletes everything expired. True while anything is left to expire later. */
  purge(): boolean;
}

/*
 * WITHOUT ROWID: the key is the table, so each write counts as one row
 * towards the free daily allowance instead of two.
 */
const TABLES = [
  'CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS daily_counts (day TEXT, action TEXT, visitor TEXT, count INTEGER NOT NULL, PRIMARY KEY (day, action, visitor)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS daily_neurons (day TEXT PRIMARY KEY, used REAL NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS daily_salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL) WITHOUT ROWID',
];

/**
 * The store's logic, separate from the Durable Object that hosts it.
 *
 * - Per-minute counts stay in memory: nothing about them is written down,
 *   and losing them when the object goes idle doesn't matter.
 * - Per-day counts must survive that, so they are written, under a hash of
 *   the visitor and a random salt made new each day. Salt and counts are
 *   deleted after the day ends, so days can't be linked to each other.
 * - Every check-and-count runs without an `await` in the middle, so two
 *   requests can't both take the last place.
 */
export function createStoreCore(sql: SqlRunner, now: () => number = () => Date.now()): StoreCore {
  for (const table of TABLES) sql.exec(table);

  const windowMs = RATE_LIMIT_WINDOW_SECONDS * 1000;
  const minute = {
    api: createMemoryRateLimiter({ limit: RATE_LIMIT_PER_MINUTE, windowMs, now }),
    ai: createMemoryRateLimiter({ limit: AI_RATE_LIMIT_PER_MINUTE, windowMs, now }),
  } satisfies Record<MinuteLimit, unknown>;

  const today = () => new Date(now()).toISOString().slice(0, 10);
  const first = (query: string, ...bindings: (string | number | null)[]) =>
    sql.exec(query, ...bindings).toArray()[0];

  /** The visitor as stored: unreadable without the day's salt, gone with it. */
  const visitorId = (day: string, visitor: string): Promise<string> => {
    sql.exec(
      'INSERT INTO daily_salts (day, salt) VALUES (?, ?) ON CONFLICT (day) DO NOTHING',
      day,
      `${crypto.randomUUID()}${crypto.randomUUID()}`,
    );
    const salt = first('SELECT salt FROM daily_salts WHERE day = ?', day)?.salt;
    return sha256Hex(`${String(salt)}\n${visitor}`);
  };

  const countOf = (day: string, action: string, id: string) =>
    Number(
      first(
        'SELECT count FROM daily_counts WHERE day = ? AND action = ? AND visitor = ?',
        day,
        action,
        id,
      )?.count ?? 0,
    );

  const addCount = (day: string, action: string, id: string) =>
    sql.exec(
      'INSERT INTO daily_counts (day, action, visitor, count) VALUES (?, ?, ?, 1) ON CONFLICT (day, action, visitor) DO UPDATE SET count = count + 1',
      day,
      action,
      id,
    );

  return {
    hit: async (limit, visitor) => (await minute[limit].limit({ key: visitor })).success,

    async countToday(action, visitor, limit) {
      const day = today();
      const id = await visitorId(day, visitor);
      if (countOf(day, action, id) >= limit) return false;
      addCount(day, action, id);
      return true;
    },

    async startAi(visitor, neurons, countRequest): Promise<AiStart> {
      const day = today();
      const id = countRequest ? await visitorId(day, visitor) : null;
      const used = Number(first('SELECT used FROM daily_neurons WHERE day = ?', day)?.used ?? 0);
      if (used + neurons > DAILY_NEURON_CAP) return { ok: false, reason: 'quota' };
      if (id !== null) {
        if (countOf(day, 'ai', id) >= VISITOR_AI_REQUESTS_PER_DAY) {
          return { ok: false, reason: 'visitor-quota' };
        }
        addCount(day, 'ai', id);
      }
      sql.exec(
        'INSERT INTO daily_neurons (day, used) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET used = used + excluded.used',
        day,
        neurons,
      );
      return { ok: true, day };
    },

    settleAi(day, difference) {
      sql.exec('UPDATE daily_neurons SET used = MAX(0, used + ?) WHERE day = ?', difference, day);
      return Promise.resolve();
    },

    get(key) {
      const row = first(
        'SELECT value FROM entries WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)',
        key,
        now(),
      );
      return Promise.resolve(typeof row?.value === 'string' ? row.value : null);
    },

    put(key, value, options = {}) {
      const expiresAt =
        options.expiration !== undefined
          ? options.expiration * 1000
          : options.expirationTtl !== undefined
            ? now() + options.expirationTtl * 1000
            : null;
      sql.exec(
        'INSERT INTO entries (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at',
        key,
        value,
        expiresAt,
      );
      return Promise.resolve();
    },

    delete(key) {
      sql.exec('DELETE FROM entries WHERE key = ?', key);
      return Promise.resolve();
    },

    purge() {
      const day = today();
      sql.exec('DELETE FROM entries WHERE expires_at <= ?', now());
      for (const table of ['daily_counts', 'daily_neurons', 'daily_salts']) {
        sql.exec(`DELETE FROM ${table} WHERE day < ?`, day);
      }
      return (
        first(
          'SELECT 1 AS found FROM entries WHERE expires_at IS NOT NULL UNION ALL SELECT 1 FROM daily_neurons UNION ALL SELECT 1 FROM daily_salts LIMIT 1',
        ) !== undefined
      );
    },
  };
}
