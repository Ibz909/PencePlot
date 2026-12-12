import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { makeTransaction } from '../../test/fixtures';
import { generateDemoData } from '../demo/demoData';
import { subMonths } from 'date-fns';
import { parseIsoDate, toIsoDate } from '../../utils/dates';
import { median } from './regularPayments';
import {
  comparedPayments,
  findUnusualTransactions,
  MAX_WORTH_A_LOOK,
  monthChanges,
  monthsBefore,
  payeeKey,
  spendingPace,
  worthALook,
} from './insights';

const TODAY = '2026-11-15';

/** A spending transaction; pounds for readability. */
function spend(
  id: string,
  date: string,
  pounds: number,
  overrides: Partial<Transaction> = {},
): Transaction {
  return makeTransaction({
    id,
    date,
    amountPence: Math.round(pounds * 100),
    description: 'Trainline',
    categoryId: 'transport',
    ...overrides,
  });
}

/** Earlier monthly payments to one payee: 15th of each month before November. */
function history(pounds: readonly number[], overrides: Partial<Transaction> = {}): Transaction[] {
  return pounds.map((p, i) =>
    spend(`h${String(i)}`, `2026-${String(10 - i).padStart(2, '0')}-15`, p, overrides),
  );
}

/** Something early enough that a new payee counts as new. */
const OLD = spend('old', '2026-06-01', 5, {
  description: 'Corner shop',
  categoryId: 'food_groceries',
});

describe('payeeKey', () => {
  it('matches the same payee across statements, by merchant first', () => {
    expect(payeeKey({ description: 'TRAINLINE.COM 8812', merchant: undefined })).toBe('trainline');
    expect(payeeKey({ description: 'Tickets', merchant: 'Trainline' })).toBe('trainline');
  });
});

describe('monthsBefore', () => {
  it('matches the calendar library for every day of two years, leap day included', () => {
    for (let i = 0; i < 731; i++) {
      const date = toIsoDate(new Date(2027, 0, 1 + i, 12));
      for (const months of [1, 6, 12]) {
        expect(monthsBefore(date, months)).toBe(toIsoDate(subMonths(parseIsoDate(date), months)));
      }
    }
  });
});

describe('findUnusualTransactions', () => {
  it('uses the same usual amounts as working each one out from the list', () => {
    const { transactions } = generateDemoData(new Date(2026, 10, 15, 12));
    const byId = new Map(transactions.map((t) => [t.id, t]));
    let checked = 0;
    for (const [id, reason] of findUnusualTransactions(transactions, TODAY)) {
      const t = byId.get(id);
      if (!t || !('usualPence' in reason)) continue;
      const scope = reason.kind === 'above-usual-payee' ? 'payee' : 'category';
      const amounts = comparedPayments(transactions, t, scope, TODAY).map((p) => p.amountPence);
      expect(reason.usualPence).toBe(Math.round(median(amounts)));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('flags a payment well above what the payee usually costs', () => {
    const t = spend('big', '2026-11-10', 90);
    const unusual = findUnusualTransactions([...history([40, 42, 38]), t], TODAY);
    expect(unusual.get('big')).toEqual({
      kind: 'above-usual-payee',
      payee: 'Trainline',
      usualPence: 4000,
      times: 2.3,
    });
    expect(unusual.size).toBe(1);
  });

  it('needs 1.5× the usual and at least £10 more', () => {
    const base = history([40, 40, 40]);
    expect(
      findUnusualTransactions([...base, spend('x', '2026-11-10', 59.99)], TODAY).has('x'),
    ).toBe(false);
    expect(findUnusualTransactions([...base, spend('x', '2026-11-10', 60)], TODAY).has('x')).toBe(
      true,
    );
    // 1.5× a small amount is still not worth a look.
    const small = history([4, 4, 4]);
    expect(
      findUnusualTransactions([...small, spend('x', '2026-11-10', 13.99)], TODAY).has('x'),
    ).toBe(false);
    expect(findUnusualTransactions([...small, spend('x', '2026-11-10', 14)], TODAY).has('x')).toBe(
      true,
    );
  });

  it('needs three earlier payments to the payee within a year', () => {
    const twoOnly = history([40, 40]);
    expect(
      findUnusualTransactions([...twoOnly, spend('x', '2026-11-10', 90)], TODAY).has('x'),
    ).toBe(false);
    const tooOld = [
      spend('a', '2025-09-01', 40),
      spend('b', '2025-10-01', 40),
      spend('c', '2026-10-01', 40),
    ];
    expect(findUnusualTransactions([...tooOld, spend('x', '2026-11-10', 90)], TODAY).has('x')).toBe(
      false,
    );
  });

  it('compares with the category when the payee has no history', () => {
    const groceries = [5, 6, 7, 8, 9].map((d) =>
      spend(`g${String(d)}`, `2026-10-0${String(d)}`, 50, {
        description: `Shop ${String(d)}`,
        categoryId: 'food_groceries',
      }),
    );
    const t = spend('big', '2026-11-10', 160, {
      description: 'Farm shop',
      categoryId: 'food_groceries',
    });
    expect(findUnusualTransactions([OLD, ...groceries, t], TODAY).get('big')).toEqual({
      kind: 'above-usual-category',
      categoryId: 'food_groceries',
      usualPence: 5000,
      times: 3.2,
    });
    // Under 3× the usual: not flagged, and not "new" either below £100.
    const smaller = { ...t, amountPence: 14_900 };
    expect(findUnusualTransactions([OLD, ...groceries, smaller], TODAY).get('big')?.kind).toBe(
      'new-payee',
    );
    const smallest = { ...t, amountPence: 9_900 };
    expect(findUnusualTransactions([OLD, ...groceries, smallest], TODAY).has('big')).toBe(false);
  });

  it('flags a first payment of £100 or more to someone new, once there is history', () => {
    const t = spend('new', '2026-11-10', 385, {
      description: 'Weekend in Edinburgh',
      categoryId: 'travel',
    });
    expect(findUnusualTransactions([OLD, t], TODAY).get('new')).toEqual({
      kind: 'new-payee',
      payee: 'Weekend in Edinburgh',
    });
    expect(findUnusualTransactions([OLD, { ...t, amountPence: 9_999 }], TODAY).has('new')).toBe(
      false,
    );
    // Without two months of history, everything would be new.
    expect(findUnusualTransactions([t], TODAY).has('new')).toBe(false);
    // Paid before, however long ago: not new.
    const before = spend('before', '2024-01-01', 300, { description: 'Weekend in Edinburgh' });
    expect(findUnusualTransactions([OLD, before, t], TODAY).has('new')).toBe(false);
  });

  it('flags both halves of a possible duplicate', () => {
    const a = spend('a', '2026-11-10', 12.5);
    const b = spend('b', '2026-11-10', 12.5, {
      merchant: 'TRAINLINE',
      description: 'Card payment',
    });
    const unusual = findUnusualTransactions([a, b], TODAY);
    expect(unusual.get('a')).toEqual({
      kind: 'possible-duplicate',
      payee: 'TRAINLINE',
      otherTransactionId: 'b',
    });
    expect(unusual.get('b')).toMatchObject({ kind: 'possible-duplicate', otherTransactionId: 'a' });
  });

  it('does not call it a duplicate when the day, amount or payee differ', () => {
    const a = spend('a', '2026-11-10', 12.5);
    for (const other of [
      spend('b', '2026-11-11', 12.5),
      spend('b', '2026-11-10', 12.6),
      spend('b', '2026-11-10', 12.5, { description: 'Bus' }),
    ]) {
      expect(findUnusualTransactions([a, other], TODAY).size).toBe(0);
    }
  });

  it('does not call recurring payments or two separate bank records duplicates', () => {
    const a = spend('a', '2026-11-10', 12.5, { recurringScheduleId: 'sched' });
    const b = spend('b', '2026-11-10', 12.5, { recurringScheduleId: 'sched' });
    expect(findUnusualTransactions([a, b], TODAY).size).toBe(0);

    const bankA = spend('a', '2026-11-10', 3.4, {
      source: { provider: 'simulated-bank', transactionId: 'txn_1' },
    });
    const bankB = spend('b', '2026-11-10', 3.4, {
      source: { provider: 'simulated-bank', transactionId: 'txn_2' },
    });
    expect(findUnusualTransactions([bankA, bankB], TODAY).size).toBe(0);
  });

  it('ignores income, transfers, refunds and anything after today', () => {
    const base = history([40, 40, 40]);
    const notSpending = [
      spend('income', '2026-11-10', 900, { type: 'income', categoryId: 'salary' }),
      spend('transfer', '2026-11-10', 900, { kind: 'transfer', categoryId: 'transfer' }),
      spend('refund', '2026-11-10', 900, { type: 'income', kind: 'refund' }),
      spend('future', '2026-11-20', 900),
    ];
    expect(findUnusualTransactions([OLD, ...base, ...notSpending], TODAY).size).toBe(0);
  });
});

describe('monthChanges', () => {
  const months = ['2026-08', '2026-09', '2026-10'];

  it('compares each category with the median of earlier months, naming the payees behind it', () => {
    const transactions = [
      ...months.map((m, i) => spend(`t${String(i)}`, `${m}-09`, 40)),
      OLD,
      spend('now1', '2026-11-03', 40),
      spend('now2', '2026-11-09', 40),
      spend('now3', '2026-11-12', 30),
    ];
    const changes = monthChanges(transactions, '2026-11', TODAY);
    expect(changes?.baselineMonths).toEqual(['2026-10', '2026-09', '2026-08']);
    expect(changes?.throughDay).toBe(15);
    expect(changes?.categories).toEqual([
      {
        categoryId: 'transport',
        currentPence: 11_000,
        usualPence: 4000,
        changePence: 7000,
        drivers: [
          {
            payee: 'Trainline',
            currentPence: 11_000,
            usualPence: 4000,
            changePence: 7000,
            currentCount: 3,
            usualCount: 1,
          },
        ],
      },
    ]);
  });

  it('compares a month in progress only up to the same day', () => {
    // Earlier months spent late in the month; this month hasn't got there yet.
    const transactions = [
      ...months.map((m, i) => spend(`t${String(i)}`, `${m}-25`, 200)),
      spend('now', '2026-11-03', 10),
    ];
    expect(monthChanges(transactions, '2026-11', TODAY)?.categories).toEqual([]);
    // A finished month is compared in full.
    expect(monthChanges(transactions, '2026-11', '2026-11-30')?.categories[0]?.changePence).toBe(
      -19_000,
    );
  });

  it('is not thrown by a one-off in one earlier month', () => {
    const transactions = [
      spend('a', '2026-08-09', 40),
      spend('b', '2026-09-09', 400),
      spend('c', '2026-10-09', 40),
      spend('d', '2026-11-09', 40),
    ];
    expect(monthChanges(transactions, '2026-11', TODAY)?.categories).toEqual([]);
  });

  it('needs at least £25 and 20% of usual to count as a change', () => {
    const at = (pounds: number) => [
      ...months.map((m, i) => spend(`t${String(i)}`, `${m}-09`, 200)),
      spend('now', '2026-11-09', pounds),
    ];
    expect(monthChanges(at(239), '2026-11', TODAY)?.categories).toEqual([]);
    expect(monthChanges(at(240), '2026-11', TODAY)?.categories).toHaveLength(1);
    const small = (pounds: number) => [
      ...months.map((m, i) => spend(`t${String(i)}`, `${m}-09`, 10)),
      spend('now', '2026-11-09', pounds),
    ];
    expect(monthChanges(small(34.99), '2026-11', TODAY)?.categories).toEqual([]);
    expect(monthChanges(small(35), '2026-11', TODAY)?.categories).toHaveLength(1);
  });

  it('counts refunds against their category, and needs earlier months', () => {
    const transactions = [
      ...months.map((m, i) => spend(`t${String(i)}`, `${m}-09`, 100)),
      spend('now', '2026-11-05', 100),
      spend('back', '2026-11-06', 100, { type: 'income', kind: 'refund' }),
    ];
    expect(monthChanges(transactions, '2026-11', TODAY)?.categories[0]).toMatchObject({
      currentPence: 0,
      changePence: -10_000,
    });
    expect(monthChanges([spend('only', '2026-11-05', 100)], '2026-11', TODAY)).toBeNull();
    expect(monthChanges(transactions, '2026-12', TODAY)).toBeNull();
  });
});

describe('spendingPace', () => {
  it('compares spending so far with the same point in earlier months', () => {
    const transactions = [
      spend('a', '2026-09-05', 100),
      spend('a2', '2026-09-25', 300),
      spend('b', '2026-10-05', 120),
      spend('b2', '2026-10-25', 300),
      spend('c', '2026-11-05', 200),
    ];
    expect(spendingPace(transactions, TODAY)).toEqual({
      month: '2026-11',
      throughDay: 15,
      baselineMonths: ['2026-10', '2026-09'],
      spentPence: 20_000,
      typicalByNowPence: 11_000,
      typicalMonthPence: 41_000,
      differencePence: 9000,
      notable: true,
    });
  });

  it('is notable only from £50 and 15% either way, and needs two earlier months', () => {
    const september = spend('a', '2026-09-05', 400);
    const base = [september, spend('b', '2026-10-05', 400)];
    const at = (pounds: number) => spendingPace([...base, spend('c', '2026-11-05', pounds)], TODAY);
    expect(at(459)?.notable).toBe(false);
    expect(at(460)?.notable).toBe(true);
    expect(at(340)?.notable).toBe(true);
    expect(spendingPace([september, spend('c', '2026-11-05', 900)], TODAY)).toBeNull();
  });
});

describe('worthALook', () => {
  it('puts a possible duplicate first, once per pair', () => {
    const transactions = [
      OLD,
      ...history([40, 40, 40]),
      spend('big', '2026-11-10', 120),
      spend('d1', '2026-11-12', 9.99, { description: 'Coffee' }),
      spend('d2', '2026-11-12', 9.99, { description: 'Coffee' }),
    ];
    const items = worthALook(transactions, '2026-11', TODAY);
    expect(items.map((i) => i.id).slice(0, 2)).toEqual(['unusual:d2', 'unusual:big']);
    expect(items[0]).toMatchObject({ filters: { month: '2026-11', query: 'Coffee' } });
  });

  it('adds pace and the biggest increase, without repeating a category already shown', () => {
    const transactions = [
      spend('a', '2026-09-05', 100, { categoryId: 'shopping', description: 'Shop' }),
      spend('b', '2026-10-05', 100, { categoryId: 'shopping', description: 'Shop' }),
      spend('c', '2026-11-05', 300, { categoryId: 'shopping', description: 'Shop' }),
      spend('e1', '2026-09-06', 50, { categoryId: 'entertainment', description: 'Cinema' }),
      spend('e2', '2026-10-06', 50, { categoryId: 'entertainment', description: 'Cinema' }),
    ];
    const items = worthALook(transactions, '2026-11', TODAY);
    expect(items.map((i) => i.kind)).toEqual(['pace', 'change']);
    const change = items[1];
    expect(change?.kind === 'change' && change.change.categoryId).toBe('shopping');
    expect(change?.filters).toEqual({ month: '2026-11', categoryId: 'shopping' });
  });

  it('shows no pace for a past month, and at most three items', () => {
    const many = [
      OLD,
      ...['Alder', 'Birch', 'Cedar', 'Hazel', 'Maple'].map((name, d) =>
        spend(`n${String(d)}`, `2026-10-1${String(d)}`, 200 + d, { description: name }),
      ),
    ];
    const items = worthALook(many, '2026-10', TODAY);
    expect(items).toHaveLength(MAX_WORTH_A_LOOK);
    expect(items.every((i) => i.kind !== 'pace')).toBe(true);
  });

  it('is empty when nothing stands out', () => {
    expect(worthALook([OLD, ...history([40, 40, 40])], '2026-10', TODAY)).toEqual([]);
  });

  it('finds sensible things in the demo, and no duplicates', () => {
    const { transactions } = generateDemoData(new Date(2026, 10, 28, 12));
    const unusual = findUnusualTransactions(transactions, '2026-11-28');
    expect([...unusual.values()].some((r) => r.kind === 'possible-duplicate')).toBe(false);
    expect(unusual.get('demo-2026-09-holiday')).toMatchObject({ kind: 'new-payee' });
    expect(worthALook(transactions, '2026-09', '2026-11-28').map((i) => i.id)).toContain(
      'unusual:demo-2026-09-holiday',
    );
  });
});
