import { describe, expect, it } from 'vitest';
import { networkOf } from '../src/lib/visitor';
import {
  AI_RATE_LIMIT_PER_MINUTE,
  DAILY_NEURON_CAP,
  RATE_LIMIT_PER_MINUTE,
  VISITOR_AI_REQUESTS_PER_DAY,
} from '../src/limits';
import { NOW, testStore } from './helpers';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const VISITOR = '203.0.113.9';

/** A store with a clock the test can move. */
function clockedStore() {
  let time = NOW.getTime();
  return {
    ...testStore(() => time),
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('per-minute limits', () => {
  it('counts each visitor and each limit separately, and resets after a minute', async () => {
    const { store, advance } = clockedStore();
    for (let i = 0; i < AI_RATE_LIMIT_PER_MINUTE; i++) {
      expect(await store.hit('ai', VISITOR)).toBe(true);
    }
    expect(await store.hit('ai', VISITOR)).toBe(false);
    expect(await store.hit('ai', '198.51.100.1')).toBe(true);
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) {
      expect(await store.hit('api', VISITOR)).toBe(true);
    }
    expect(await store.hit('api', VISITOR)).toBe(false);
    advance(60_000);
    expect(await store.hit('ai', VISITOR)).toBe(true);
  });
});

describe('the daily neuron cap', () => {
  it('refuses a call that could pass the cap, until the next UTC day', async () => {
    const { store, advance } = clockedStore();
    expect(await store.startAi('a', DAILY_NEURON_CAP - 10, true)).toEqual({
      ok: true,
      day: '2026-11-15',
    });
    expect(await store.startAi('b', 11, true)).toEqual({ ok: false, reason: 'quota' });
    expect((await store.startAi('b', 10, true)).ok).toBe(true);
    advance(12 * HOUR);
    expect(await store.startAi('b', 11, true)).toEqual({ ok: true, day: '2026-11-16' });
  });

  it('gives back what a call reserved but didn’t use', async () => {
    const { store } = clockedStore();
    await store.startAi('a', DAILY_NEURON_CAP, true);
    expect((await store.startAi('b', 50, true)).ok).toBe(false);
    await store.settleAi('2026-11-15', -50);
    expect((await store.startAi('b', 50, true)).ok).toBe(true);
  });

  it('can’t be passed by calls arriving together', async () => {
    const { store } = clockedStore();
    const share = DAILY_NEURON_CAP / 4;
    const starts = await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.startAi(`v${String(i)}`, share, true)),
    );
    expect(starts.filter((s) => s.ok)).toHaveLength(4);
  });
});

describe('daily limits per visitor', () => {
  it('counts requests, not the extra calls within one', async () => {
    const { store } = clockedStore();
    for (let i = 0; i < VISITOR_AI_REQUESTS_PER_DAY; i++) {
      expect((await store.startAi(VISITOR, 1, true)).ok).toBe(true);
      expect((await store.startAi(VISITOR, 1, false)).ok).toBe(true);
    }
    expect(await store.startAi(VISITOR, 1, true)).toEqual({ ok: false, reason: 'visitor-quota' });
    expect((await store.startAi('198.51.100.1', 1, true)).ok).toBe(true);
  });

  it('counts each action on its own and starts again the next day', async () => {
    const { store, advance } = clockedStore();
    expect(await store.countToday('bank-link', VISITOR, 1)).toBe(true);
    expect(await store.countToday('bank-link', VISITOR, 1)).toBe(false);
    expect(await store.countToday('other', VISITOR, 1)).toBe(true);
    advance(DAY);
    expect(await store.countToday('bank-link', VISITOR, 1)).toBe(true);
  });

  it('never writes an address down, and can’t link one day to the next', async () => {
    const { store, sql, advance } = clockedStore();
    const ids = () =>
      sql
        .exec('SELECT visitor FROM daily_counts ORDER BY day')
        .toArray()
        .map((r) => r.visitor);
    await store.hit('api', VISITOR);
    await store.countToday('bank-link', VISITOR, 5);
    advance(DAY);
    await store.countToday('bank-link', VISITOR, 5);

    const [first, second] = ids();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
    const everything = ['entries', 'daily_counts', 'daily_neurons', 'daily_salts'].flatMap((t) =>
      sql.exec(`SELECT * FROM ${t}`).toArray(),
    );
    expect(JSON.stringify(everything)).not.toContain(VISITOR);
  });
});

describe('stored values', () => {
  it('keeps, replaces, deletes and expires them', async () => {
    const { store, advance } = clockedStore();
    await store.put('k', 'one', { expirationTtl: 60 });
    await store.put('k', 'two', { expirationTtl: 120 });
    expect(await store.get('k')).toBe('two');
    advance(119_000);
    expect(await store.get('k')).toBe('two');
    advance(1000);
    expect(await store.get('k')).toBeNull();

    await store.put('at', 'x', { expiration: NOW.getTime() / 1000 + 3600 });
    expect(await store.get('at')).toBe('x');
    await store.delete('at');
    expect(await store.get('at')).toBeNull();
  });

  it('purges what has expired and yesterday’s counts, then reports nothing left', async () => {
    const { store, sql, advance } = clockedStore();
    const rows = () =>
      ['entries', 'daily_counts', 'daily_neurons', 'daily_salts'].map(
        (t) => sql.exec(`SELECT * FROM ${t}`).toArray().length,
      );
    await store.put('k', 'v', { expirationTtl: 3600 });
    await store.startAi(VISITOR, 5, true);
    expect(store.purge()).toBe(true);
    expect(rows()).toEqual([1, 1, 1, 1]);
    advance(DAY);
    expect(store.purge()).toBe(false);
    expect(rows()).toEqual([0, 0, 0, 0]);
  });
});

describe('who a request counts against', () => {
  it.each([
    ['203.0.113.9', '203.0.113.9'],
    ['::ffff:203.0.113.9', '203.0.113.9'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:0db8:0001:0002::9', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('%s counts as %s', (ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });
});
