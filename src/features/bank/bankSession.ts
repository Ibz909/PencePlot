import { z } from 'zod';
import { SESSION_KEYS } from '../../constants/storageKeys';
import { isoDateTimeSchema } from '../../models/primitives';

/**
 * The demo's connection to the simulated bank, kept in sessionStorage: it
 * lasts while the tab is open and is never written to localStorage or
 * backups. The server deletes the connection after 24 hours regardless.
 */
export const bankSessionSchema = z.object({
  linkId: z.string().min(1),
  accessToken: z.string().min(1),
  expiresAt: isoDateTimeSchema,
  institution: z.string(),
  /** The account whose transactions are imported: the current account. */
  importAccountId: z.string().min(1),
  /** The last sync's nextCursor; null before the first sync. */
  cursor: z.string().nullable(),
  /** When the last sync finished. */
  syncedAt: isoDateTimeSchema.nullable(),
});
export type BankSession = z.infer<typeof bankSessionSchema>;

/** One stored connection at a time, observable so every part of the page agrees. */
export interface BankSessionStore {
  /** The stored connection, or null. The same object until it changes. */
  get: () => BankSession | null;
  set: (session: BankSession) => void;
  clear: () => void;
  subscribe: (listener: () => void) => () => void;
}

export function createBankSessionStore({
  getStorage = () => window.sessionStorage,
  key = SESSION_KEYS.bank,
}: { getStorage?: () => Storage; key?: string } = {}): BankSessionStore {
  let loaded = false;
  let current: BankSession | null = null;
  const listeners = new Set<() => void>();

  function load(): BankSession | null {
    try {
      const raw = getStorage().getItem(key);
      if (raw === null) return null;
      const parsed = bankSessionSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
      getStorage().removeItem(key);
    } catch {
      // Blocked or unreadable storage: start without a connection.
    }
    return null;
  }

  function update(next: BankSession | null) {
    current = next;
    loaded = true;
    try {
      if (next === null) getStorage().removeItem(key);
      else getStorage().setItem(key, JSON.stringify(next));
    } catch {
      // Storage blocked: the connection still works until the page reloads.
    }
    for (const listener of listeners) listener();
  }

  return {
    get: () => {
      if (!loaded) {
        current = load();
        loaded = true;
      }
      return current;
    },
    set: (session) => {
      update(session);
    },
    clear: () => {
      update(null);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Whether a connection has passed its expiry time. */
export function hasExpired(session: BankSession, now: Date): boolean {
  return Date.parse(session.expiresAt) <= now.getTime();
}
