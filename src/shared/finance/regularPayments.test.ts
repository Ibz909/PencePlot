import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { makeSchedule, makeTransaction } from '../../test/fixtures';
import { findRegularPayments, MAX_SUGGESTIONS, tidyPayeeName } from './regularPayments';

const TODAY = '2026-11-15';

/** One expense per date, all with the same name and amount unless overridden. */
function payments(dates: readonly string[], overrides: Partial<Transaction> = {}): Transaction[] {
  return dates.map((date) =>
    makeTransaction({
      date,
      description: 'Streaming subscription',
      merchant: 'StreamBox',
      categoryId: 'entertainment',
      amountPence: 1099,
      ...overrides,
    }),
  );
}

const MONTHLY = ['2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05'];

describe('tidyPayeeName', () => {
  it.each([
    ['NETFLIX.COM 4471', 'netflix'],
    ['Netflix', 'netflix'],
    ['DD Northside Energy Ltd', 'northside energy'],
    ['Card payment to City Gym REF 55812', 'city gym'],
    ['Bright Mobile (UK) Limited', 'bright mobile'],
  ])('reads %j as %j', (input, expected) => {
    expect(tidyPayeeName(input)).toBe(expected);
  });

  it('returns nothing for a name made only of references', () => {
    expect(tidyPayeeName('000123 / 4471')).toBe('');
    expect(tidyPayeeName('DD')).toBe('');
  });
});

describe('findRegularPayments', () => {
  it('finds a monthly payment and fills in the suggestion', () => {
    const [found, ...rest] = findRegularPayments(payments(MONTHLY), [], TODAY);
    expect(rest).toEqual([]);
    expect(found).toEqual({
      key: 'expense:streambox',
      type: 'expense',
      name: 'StreamBox',
      categoryId: 'entertainment',
      amountPence: 1099,
      frequency: 'monthly',
      count: 4,
      lastDate: '2026-11-05',
      nextDate: '2026-12-05',
    });
  });

  it.each([
    ['weekly', ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15'], '2026-11-22'],
    ['fortnightly', ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13'], '2026-11-27'],
  ] as const)('recognises %s payments', (frequency, dates, next) => {
    const [found] = findRegularPayments(payments(dates), [], TODAY);
    expect(found?.frequency).toBe(frequency);
    expect(found?.nextDate).toBe(next);
  });

  it('recognises a yearly payment from two identical ones', () => {
    const [found] = findRegularPayments(
      payments(['2025-01-10', '2026-01-10'], { amountPence: 9500 }),
      [],
      TODAY,
    );
    expect(found?.frequency).toBe('yearly');
    expect(found?.nextDate).toBe('2027-01-10');
  });

  it('allows month lengths and weekends to move the date a little', () => {
    const dates = ['2026-07-31', '2026-08-29', '2026-10-01', '2026-10-31'];
    expect(findRegularPayments(payments(dates), [], TODAY)[0]?.frequency).toBe('monthly');
  });

  it('accepts two payments only when the amounts are identical', () => {
    const two = ['2026-10-05', '2026-11-05'];
    expect(findRegularPayments(payments(two), [], TODAY)).toHaveLength(1);
    const differing = [
      ...payments(['2026-10-05'], { amountPence: 6800 }),
      ...payments(['2026-11-05'], { amountPence: 7400 }),
    ];
    expect(findRegularPayments(differing, [], TODAY)).toEqual([]);
  });

  it('keeps a payment whose amount varies a little, using the latest amount', () => {
    const varying = MONTHLY.map((date, i) =>
      makeTransaction({ date, description: 'Gas and electricity', amountPence: 6800 + i * 500 }),
    );
    const [found] = findRegularPayments(varying, [], TODAY);
    expect(found?.amountPence).toBe(8300);
  });

  it('skips a payment whose amount varies too much', () => {
    const shopping = MONTHLY.map((date, i) =>
      makeTransaction({ date, description: 'Tesco', amountPence: [1200, 5400, 2300, 8900][i] }),
    );
    expect(findRegularPayments(shopping, [], TODAY)).toEqual([]);
  });

  it('judges only the latest payments, but counts them all', () => {
    const earlier = payments(['2025-12-20', '2026-02-11'], { amountPence: 799 });
    const recent = payments(
      ['2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05'].concat(
        MONTHLY.slice(3),
      ),
    );
    const [found] = findRegularPayments([...earlier, ...recent], [], TODAY);
    expect(found?.frequency).toBe('monthly');
    expect(found?.count).toBe(9);
  });

  it('skips payments at uneven intervals', () => {
    const dates = ['2026-08-05', '2026-08-19', '2026-10-05', '2026-11-05'];
    expect(findRegularPayments(payments(dates), [], TODAY)).toEqual([]);
  });

  it('skips two payments on the same day', () => {
    expect(findRegularPayments(payments(['2026-11-05', '2026-11-05']), [], TODAY)).toEqual([]);
  });

  it('skips a payment that has stopped', () => {
    const old = ['2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05'];
    expect(findRegularPayments(payments(old), [], TODAY)).toEqual([]);
  });

  it('matches the same payee written differently', () => {
    const mixed = [
      makeTransaction({ date: '2026-09-05', description: 'NETFLIX.COM 4471', amountPence: 1099 }),
      makeTransaction({ date: '2026-10-05', description: 'Netflix', amountPence: 1099 }),
      makeTransaction({ date: '2026-11-05', description: 'NETFLIX.COM 9902', amountPence: 1099 }),
    ];
    const [found] = findRegularPayments(mixed, [], TODAY);
    expect(found?.name).toBe('NETFLIX.COM 9902');
    expect(found?.count).toBe(3);
  });

  it('keeps money in and money out apart', () => {
    const salary = payments(MONTHLY, {
      type: 'income',
      merchant: 'Acme Studio Ltd',
      description: 'Salary',
      categoryId: 'salary',
      amountPence: 245_000,
    });
    const found = findRegularPayments([...salary, ...payments(MONTHLY)], [], TODAY);
    expect(found.map((s) => [s.type, s.name])).toEqual([
      ['income', 'Acme Studio Ltd'],
      ['expense', 'StreamBox'],
    ]);
  });

  it('ignores transfers, refunds and transactions a recurring item added', () => {
    const ignored = [
      ...payments(MONTHLY, { kind: 'transfer', categoryId: 'transfer' }),
      ...payments(MONTHLY, { kind: 'refund', type: 'income', description: 'Refund' }),
      ...payments(MONTHLY, { recurringScheduleId: 'schedule-1', merchant: 'Other' }),
    ];
    expect(findRegularPayments(ignored, [], TODAY)).toEqual([]);
  });

  it('ignores future-dated transactions and those over 25 months old', () => {
    const future = payments(['2026-11-20', '2026-12-20', '2027-01-20']);
    const old = payments(['2024-10-01', '2025-10-01'], { merchant: 'Old Gym' });
    expect(findRegularPayments([...future, ...old], [], TODAY)).toEqual([]);
  });

  it('skips a payment a recurring item already covers, even a paused one', () => {
    const tracked = makeSchedule({ description: 'Streambox', amountPence: 1199, paused: true });
    expect(findRegularPayments(payments(MONTHLY), [tracked], TODAY)).toEqual([]);
  });

  it('matches a recurring item named after the description', () => {
    const tracked = makeSchedule({ description: 'Streaming subscription', amountPence: 1099 });
    expect(findRegularPayments(payments(MONTHLY), [tracked], TODAY)).toEqual([]);
  });

  it('still suggests it when the recurring item with that name has a different amount', () => {
    const other = makeSchedule({ description: 'StreamBox', amountPence: 5000 });
    expect(findRegularPayments(payments(MONTHLY), [other], TODAY)).toHaveLength(1);
  });

  it('leaves the category blank when it does not suit the type', () => {
    const [found] = findRegularPayments(payments(MONTHLY, { categoryId: 'salary' }), [], TODAY);
    expect(found?.categoryId).toBe('');
  });

  it('puts the soonest next payment first and stops at the limit', () => {
    const many = Array.from({ length: MAX_SUGGESTIONS + 2 }, (_, i) => {
      const day = String(i + 1).padStart(2, '0');
      return payments(
        ['2026-09', '2026-10', '2026-11'].map((m) => `${m}-${day}`),
        {
          merchant: `Payee ${String.fromCharCode(65 + i)}`,
        },
      );
    }).flat();
    const found = findRegularPayments(many, [], TODAY);
    expect(found).toHaveLength(MAX_SUGGESTIONS);
    expect(found.map((s) => s.nextDate)).toEqual(
      ['01', '02', '03', '04', '05', '06', '07', '08'].map((d) => `2026-12-${d}`),
    );
  });

  it('gives the next date after today when the last payment is today', () => {
    const dates = ['2026-08-15', '2026-09-15', '2026-10-15', '2026-11-15'];
    expect(findRegularPayments(payments(dates), [], TODAY)[0]?.nextDate).toBe('2026-12-15');
  });
});
