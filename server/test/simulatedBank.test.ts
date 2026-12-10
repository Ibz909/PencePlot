import { describe, expect, it } from 'vitest';
import { BankTransactionSchema } from '../../src/shared/api/contracts';
import {
  accountsOf,
  batchOf,
  changesSince,
  HISTORY_DAYS,
  MAX_BATCHES,
  newLink,
  simulateActivity,
} from '../src/services/bank/simulatedBank';
import { NOW } from './helpers';

const LATER = new Date(NOW.getTime() + 60 * 60 * 1000);

describe('simulated bank data', () => {
  const link = newLink(42, 'link_test', NOW);

  it('is the same for the same seed, and different for another', () => {
    expect(newLink(42, 'link_test', NOW)).toEqual(link);
    expect(newLink(43, 'link_test', NOW).transactions).not.toEqual(link.transactions);
  });

  it('starts with a current and a savings account and 60 days of posted history', () => {
    expect(link.accounts.map((a) => a.type)).toEqual(['current', 'savings']);
    const dates = link.transactions.map((t) => t.date);
    expect(dates.every((d) => d < '2026-11-15' && d >= '2026-09-16')).toBe(true);
    expect(HISTORY_DAYS).toBe(60);
    expect(link.transactions.every((t) => !t.pending && t.addedIn === 0)).toBe(true);
    expect(link.transactions.length).toBeGreaterThan(40);
    for (const t of changesSince(link, null).added) BankTransactionSchema.parse(t);
  });

  it('includes monthly salary, rent and a transfer to savings, in whole pence', () => {
    const descriptions = link.transactions.map((t) => t.description);
    expect(descriptions).toEqual(
      expect.arrayContaining(['Salary', 'Rent', 'Transfer to Easy Saver', 'Groceries']),
    );
    expect(link.transactions.every((t) => Number.isInteger(t.amountPence))).toBe(true);
    expect(link.transactions.find((t) => t.description === 'Salary')?.amountPence).toBeGreaterThan(
      0,
    );
    expect(link.transactions.find((t) => t.description === 'Rent')?.amountPence).toBeLessThan(0);
  });

  it('marks only the transfers between the two accounts as transfers', () => {
    const transfers = link.transactions.filter((t) => t.isTransfer);
    expect(transfers.length).toBeGreaterThanOrEqual(2);
    expect(transfers.every((t) => t.description.startsWith('Transfer'))).toBe(true);
    expect(
      link.transactions
        .filter((t) => !t.isTransfer)
        .some((t) => t.description.startsWith('Transfer')),
    ).toBe(false);
  });

  it('works out balances from the opening balance and posted transactions', () => {
    const [current] = accountsOf(link);
    const own = link.transactions.filter((t) => t.accountId === current?.accountId);
    expect(current?.balancePence).toBe(180_000 + own.reduce((sum, t) => sum + t.amountPence, 0));
    expect(current?.availablePence).toBe(current?.balancePence);
  });

  it('adds 2 to 4 payments per burst, the newest pending, and posts it in the next', () => {
    const first = simulateActivity(link, LATER);
    expect(first).not.toBeNull();
    if (!first) return;
    expect(first.added).toBeGreaterThanOrEqual(2);
    expect(first.added).toBeLessThanOrEqual(4);
    const pending = first.state.transactions.filter((t) => t.pending);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.date).toBe('2026-11-15');

    const [current] = accountsOf(first.state);
    expect(current?.availablePence).toBe(
      (current?.balancePence ?? 0) + (pending[0]?.amountPence ?? 0),
    );

    const second = simulateActivity(first.state, LATER);
    const posted = second?.state.transactions.find(
      (t) => t.transactionId === pending[0]?.transactionId,
    );
    expect(posted).toMatchObject({ pending: false, addedIn: 1, updatedIn: 2 });
  });

  it('reports changes since a cursor as added and modified', () => {
    const first = simulateActivity(link, LATER);
    const second = first && simulateActivity(first.state, LATER);
    if (!first || !second) throw new Error('expected activity');

    const all = changesSince(second.state, null);
    expect(all.added).toHaveLength(second.state.transactions.length);
    expect(all.modified).toEqual([]);
    expect(all.nextCursor).toBe('c2');

    const sinceFirst = changesSince(second.state, 1);
    expect(sinceFirst.added).toHaveLength(second.added);
    expect(sinceFirst.modified).toHaveLength(1);
    expect(sinceFirst.modified[0]?.pending).toBe(false);
    expect(sinceFirst.removed).toEqual([]);
    expect(changesSince(second.state, 2)).toMatchObject({ added: [], modified: [] });
  });

  it('accepts only cursors it issued', () => {
    expect(batchOf('c0', link)).toBe(0);
    expect(batchOf('c1', link)).toBeNull();
    expect(batchOf('0', link)).toBeNull();
    expect(batchOf('c-1', link)).toBeNull();
    expect(batchOf('c0000', link)).toBeNull();
  });

  it(`stops after ${String(MAX_BATCHES)} bursts`, () => {
    let state = link;
    for (let i = 0; i < MAX_BATCHES; i += 1) {
      const next = simulateActivity(state, LATER);
      if (!next) throw new Error(`stopped early at ${String(i)}`);
      state = next.state;
    }
    expect(simulateActivity(state, LATER)).toBeNull();
  });
});
