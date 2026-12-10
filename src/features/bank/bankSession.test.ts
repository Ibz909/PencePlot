import { describe, expect, it, vi } from 'vitest';
import { SESSION_KEYS } from '../../constants/storageKeys';
import { memoryStorage } from '../../test/renderRoute';
import type { BankSession } from './bankSession';
import { createBankSessionStore, hasExpired } from './bankSession';

const SESSION: BankSession = {
  linkId: 'link_1',
  accessToken: 'sim-token',
  expiresAt: '2026-12-11T12:00:00.000Z',
  institution: 'PencePlot Test Bank (simulated)',
  importAccountId: 'acc_1',
  cursor: null,
  syncedAt: null,
};

describe('bank session store', () => {
  it('keeps the connection in the storage it is given and tells listeners', () => {
    const storage = memoryStorage();
    const store = createBankSessionStore({ getStorage: () => storage });
    const listener = vi.fn();
    store.subscribe(listener);

    store.set(SESSION);
    expect(JSON.parse(storage.getItem(SESSION_KEYS.bank) ?? '')).toEqual(SESSION);
    expect(createBankSessionStore({ getStorage: () => storage }).get()).toEqual(SESSION);

    store.clear();
    expect(storage.getItem(SESSION_KEYS.bank)).toBeNull();
    expect(store.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('returns the same object until it changes', () => {
    const storage = memoryStorage();
    storage.setItem(SESSION_KEYS.bank, JSON.stringify(SESSION));
    const store = createBankSessionStore({ getStorage: () => storage });
    expect(store.get()).toBe(store.get());
  });

  it('drops anything it can’t read', () => {
    const storage = memoryStorage();
    storage.setItem(SESSION_KEYS.bank, '{"accessToken":1}');
    expect(createBankSessionStore({ getStorage: () => storage }).get()).toBeNull();
    expect(storage.getItem(SESSION_KEYS.bank)).toBeNull();

    storage.setItem(SESSION_KEYS.bank, 'not json');
    expect(createBankSessionStore({ getStorage: () => storage }).get()).toBeNull();
  });

  it('still works when storage is blocked', () => {
    const store = createBankSessionStore({
      getStorage: () => {
        throw new Error('blocked');
      },
    });
    expect(store.get()).toBeNull();
    store.set(SESSION);
    expect(store.get()).toEqual(SESSION);
  });

  it('never touches localStorage', () => {
    createBankSessionStore({ getStorage: memoryStorage }).set(SESSION);
    expect(window.localStorage.length).toBe(0);
  });

  it('knows when a connection has expired', () => {
    expect(hasExpired(SESSION, new Date('2026-12-11T11:59:59Z'))).toBe(false);
    expect(hasExpired(SESSION, new Date('2026-12-11T12:00:00Z'))).toBe(true);
  });
});
