import { describe, expect, it } from 'vitest';
import type { MonthChanges, SpendingPace, WorthALookItem } from '../../shared/finance/insights';
import { makeTransaction } from '../../test/fixtures';
import { insightLink, insightText, ordinalDay, unusualReasonText } from './insightText';

const month = '2026-11';

describe('ordinalDay', () => {
  it('uses the right suffix, including the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinalDay)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '31st',
    ]);
  });
});

describe('unusualReasonText', () => {
  it('gives a short reason for each kind', () => {
    expect(
      unusualReasonText({ kind: 'possible-duplicate', payee: 'X', otherTransactionId: 'y' }),
    ).toBe('Possible duplicate');
    expect(
      unusualReasonText({ kind: 'above-usual-payee', payee: 'X', usualPence: 4000, times: 2 }),
    ).toBe('2.0× your usual £40.00 here');
    expect(
      unusualReasonText({
        kind: 'above-usual-category',
        categoryId: 'food_groceries',
        usualPence: 5000,
        times: 3.2,
      }),
    ).toBe('3.2× a usual Food & Groceries payment');
    expect(unusualReasonText({ kind: 'new-payee', payee: 'X' })).toBe('First payment here');
  });
});

describe('insightText', () => {
  it('describes an unusual payment against its category, and a new payee', () => {
    const transaction = makeTransaction({ amountPence: 16_000, date: '2026-11-10' });
    const filters = { month };
    expect(
      insightText({
        id: 'a',
        kind: 'unusual',
        transaction,
        filters,
        reason: {
          kind: 'above-usual-category',
          categoryId: 'food_groceries',
          usualPence: 5000,
          times: 3.2,
        },
      }),
    ).toEqual({
      title: '£160.00 for Food & Groceries',
      detail: '3.2× a usual Food & Groceries payment of £50.00 · 10 Nov 2026',
    });
    expect(
      insightText({
        id: 'b',
        kind: 'unusual',
        transaction,
        filters,
        reason: { kind: 'new-payee', payee: 'Farm shop' },
      }),
    ).toEqual({ title: '£160.00 at Farm shop', detail: 'Your first payment there · 10 Nov 2026' });
  });

  it('describes spending pace in either direction', () => {
    const pace: SpendingPace = {
      month,
      throughDay: 22,
      baselineMonths: ['2026-10', '2026-09'],
      spentPence: 30_000,
      typicalByNowPence: 40_000,
      typicalMonthPence: 50_000,
      differencePence: -10_000,
      notable: true,
    };
    expect(insightText({ id: 'p', kind: 'pace', pace, filters: { month } })).toEqual({
      title: '£100.00 less spent than usual by the 22nd',
      detail: '£300.00 so far, against a usual £400.00 by now. A whole month is usually £500.00.',
    });
  });

  it('describes a category change, its main payee, and a month in progress', () => {
    const change = {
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
          usualCount: 1.5,
        },
      ],
    };
    const changes: MonthChanges = {
      month,
      baselineMonths: ['2026-10'],
      throughDay: 15,
      categories: [change],
    };
    const item: WorthALookItem = {
      id: 'c',
      kind: 'change',
      change,
      changes,
      filters: { month, categoryId: 'transport' },
    };
    expect(insightText(item)).toEqual({
      title: 'Transport: £70.00 more than usual',
      detail:
        '£110.00 so far, against a usual £40.00 by the 15th · mostly Trainline (3 payments, usually about 2)',
    });
    expect(insightText({ ...item, changes: { ...changes, throughDay: null } }).detail).toBe(
      '£110.00, against a usual £40.00 · mostly Trainline (3 payments, usually about 2)',
    );
    const fewer = {
      ...change,
      changePence: -4000,
      currentPence: 0,
      drivers: [{ ...change.drivers[0], currentCount: 0, usualCount: 0 }],
    };
    expect(
      insightText({ ...item, change: { ...change, usualPence: 0, changePence: 11_000 } }).detail,
    ).toBe(
      '£110.00 so far; usually nothing by the 15th · mostly Trainline (3 payments, usually about 2)',
    );
    expect(insightText({ ...item, change: fewer as typeof change }).title).toBe(
      'Transport: £40.00 less than usual',
    );
  });
});

describe('insightLink', () => {
  it('opens Transactions for the month, narrowed by payee or category', () => {
    expect(insightLink({ month, query: 'Coffee & cake' })).toBe(
      '/transactions?month=2026-11&q=Coffee+%26+cake',
    );
    expect(insightLink({ month, categoryId: 'transport' })).toBe(
      '/transactions?month=2026-11&category=transport',
    );
  });
});
