import { describe, expect, it } from 'vitest';
import type { BankTransaction } from '../../shared/api/contracts';
import { fromBank, importedBankIds } from './fromBank';

const CURRENT = 'acc_current';
const SAVINGS = 'acc_savings';
const NOW = '2026-12-10T12:00:00.000Z';

function bankTxn(overrides: Partial<BankTransaction> = {}): BankTransaction {
  return {
    transactionId: 'txn_1',
    accountId: CURRENT,
    date: '2026-12-08',
    amountPence: -2073,
    description: 'Groceries',
    merchant: 'Fresh Basket',
    pending: false,
    isTransfer: false,
    ...overrides,
  };
}

function run(items: BankTransaction[], importedIds = new Set<string>()) {
  let n = 0;
  return fromBank(items, {
    accountId: CURRENT,
    importedIds,
    newId: () => `id-${String((n += 1))}`,
    now: NOW,
  });
}

describe('fromBank', () => {
  it('turns a posted payment into a demo expense that remembers its source', () => {
    const { transactions } = run([bankTxn()]);
    expect(transactions).toEqual([
      {
        id: 'id-1',
        type: 'expense',
        amountPence: 2073,
        categoryId: 'food_groceries',
        description: 'Groceries',
        merchant: 'Fresh Basket',
        date: '2026-12-08',
        createdAt: NOW,
        updatedAt: NOW,
        isDemo: true,
        source: { provider: 'simulated-bank', transactionId: 'txn_1' },
      },
    ]);
  });

  it('makes money in income, using the local category rules', () => {
    const [salary] = run([
      bankTxn({ amountPence: 250_000, description: 'Salary', merchant: 'Acme Studio Ltd' }),
    ]).transactions;
    expect(salary).toMatchObject({ type: 'income', amountPence: 250_000, categoryId: 'salary' });
  });

  it('falls back to Other when no rule matches', () => {
    const [out, into] = run([
      bankTxn({ transactionId: 'a', description: 'Books', merchant: 'Page & Quill' }),
      bankTxn({ transactionId: 'b', amountPence: 500, description: 'Odd payment', merchant: null }),
    ]).transactions;
    expect(out?.categoryId).toBe('other_expense');
    expect(into?.categoryId).toBe('other_income');
    expect(into).not.toHaveProperty('merchant');
  });

  it('files transfers to savings as transfers, not spending', () => {
    const [transfer] = run([
      bankTxn({
        amountPence: -20_000,
        description: 'Transfer to Easy Saver',
        merchant: null,
        isTransfer: true,
      }),
    ]).transactions;
    expect(transfer).toMatchObject({ type: 'expense', kind: 'transfer', categoryId: 'transfer' });
  });

  it('imports the current account only', () => {
    expect(run([bankTxn({ accountId: SAVINGS })]).transactions).toEqual([]);
  });

  it('waits for pending payments to post, counting each once', () => {
    const result = run([
      bankTxn({ transactionId: 'p', pending: true }),
      bankTxn({ transactionId: 'p', pending: true }),
    ]);
    expect(result.transactions).toEqual([]);
    expect(result.pending).toBe(1);

    const posted = run([bankTxn({ transactionId: 'p', pending: false })]);
    expect(posted.transactions).toHaveLength(1);
    expect(posted.pending).toBe(0);
  });

  it('never adds the same bank transaction twice', () => {
    const first = run([bankTxn()]);
    const again = run([bankTxn(), bankTxn()], importedBankIds(first.transactions));
    expect(again.transactions).toEqual([]);
    expect(again.alreadyImported).toBe(2);
    expect(run([bankTxn(), bankTxn()]).transactions).toHaveLength(1);
  });

  it('keeps descriptions and merchants within the app’s limits', () => {
    const [long] = run([
      bankTxn({ description: `  ${'x'.repeat(150)}`, merchant: 'm'.repeat(80) }),
    ]).transactions;
    expect(long?.description).toHaveLength(100);
    expect(long?.merchant).toHaveLength(60);
    const [blank] = run([bankTxn({ description: '   ', merchant: '  ' })]).transactions;
    expect(blank?.description).toBe('Bank transaction');
    expect(blank).not.toHaveProperty('merchant');
  });

  it('skips zero amounts and anything the app would refuse', () => {
    expect(
      run([bankTxn({ amountPence: 0 }), bankTxn({ transactionId: 'bad', date: '2026-02-31' })])
        .transactions,
    ).toEqual([]);
  });
});
