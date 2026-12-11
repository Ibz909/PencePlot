import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData } from '../../models/appData';
import { createEmptyAppData } from '../../models/appData';
import type { Transaction } from '../../models/transaction';
import { createLocalStorageRepository } from '../../services/storage/localStorageRepository';
import { browserStores } from '../../test/browserStorage';
import {
  makeBudget,
  makeContribution,
  makeGoal,
  makeSchedule,
  makeTransaction,
} from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';

/*
 * One of every kind of record, through the app's own controls and the
 * browser's real localStorage: back up, delete everything, bring it back.
 * renderRoute fixes "today" at 15 November 2026.
 */

let downloads: File[] = [];
beforeEach(() => {
  downloads = [];
  let lastBlob: Blob | undefined;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    lastBlob = blob;
    return 'blob:test';
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (lastBlob) downloads.push(new File([lastBlob], this.download, { type: lastBlob.type }));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const goal = makeGoal({ id: 'goal-holiday', name: 'Holiday', targetDate: '2027-06-01' });

function everyKindOfRecord(): AppData {
  return {
    ...createEmptyAppData(),
    transactions: [
      makeTransaction({
        id: 'shop',
        date: '2026-11-02',
        description: 'Weekly shop, "big" one',
        merchant: 'Fresh Basket',
        notes: 'Two lines\nof notes',
      }),
      makeTransaction({
        id: 'salary',
        type: 'income',
        categoryId: 'salary',
        amountPence: 265_000,
        date: '2026-11-01',
        description: 'Salary',
      }),
      makeTransaction({
        id: 'refund',
        type: 'income',
        kind: 'refund',
        categoryId: 'shopping',
        amountPence: 1999,
        date: '2026-11-05',
        description: 'Returned jacket',
      }),
      makeTransaction({
        id: 'transfer',
        type: 'expense',
        kind: 'transfer',
        categoryId: 'transfer',
        amountPence: 20_000,
        date: '2026-11-06',
        description: 'To savings',
      }),
      makeTransaction({
        id: 'from-bank',
        date: '2026-11-07',
        description: 'Coffee',
        categoryId: 'restaurants_takeaways',
        amountPence: 340,
        source: { provider: 'simulated-bank', transactionId: 'txn_coffee' },
      }),
      makeTransaction({
        id: 'rent-nov',
        date: '2026-11-01',
        categoryId: 'rent_housing',
        amountPence: 95_000,
        description: 'Rent',
        recurringScheduleId: 'rent',
      }),
    ],
    budgets: [makeBudget({ id: 'overall', scope: 'overall', limitPence: 200_000 }), makeBudget()],
    recurringSchedules: [makeSchedule({ id: 'rent', nextDueDate: '2026-12-01' })],
    savingsGoals: [goal],
    goalContributions: [
      makeContribution(goal.id, { id: 'in' }),
      makeContribution(goal.id, { id: 'out', kind: 'withdrawal', amountPence: 2500 }),
    ],
  };
}

/** What a fresh page load would read from localStorage. */
function storedPersonalData(): AppData {
  const loaded = createLocalStorageRepository().load();
  if (loaded.status !== 'ok') throw new Error(`Expected stored data, got ${loaded.status}`);
  return loaded.data;
}

function byId<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function sameRecords(actual: AppData, expected: AppData) {
  expect(byId(actual.transactions)).toEqual(byId(expected.transactions));
  expect(byId(actual.budgets)).toEqual(byId(expected.budgets));
  expect(byId(actual.recurringSchedules)).toEqual(byId(expected.recurringSchedules));
  expect(byId(actual.savingsGoals)).toEqual(byId(expected.savingsGoals));
  expect(byId(actual.goalContributions)).toEqual(byId(expected.goalContributions));
  expect(actual.settings).toEqual(expected.settings);
}

async function resetAllData(view: ReturnType<typeof renderRoute>) {
  await view.user.click(screen.getByRole('button', { name: 'Reset all data' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Delete all data?' }));
  await view.user.type(dialog.getByLabelText('Confirm'), 'delete');
  await view.user.click(dialog.getByRole('button', { name: 'Delete all data' }));
  await act(() => view.router.navigate('/settings'));
}

function seedPersonal(data: AppData) {
  const saved = createLocalStorageRepository().save(data);
  if (!saved.ok) throw new Error(saved.error);
}

describe('A full data lifecycle in browser storage', () => {
  it('backs up, deletes and restores every kind of record exactly', async () => {
    const original = everyKindOfRecord();
    seedPersonal(original);
    const view = renderRoute('/settings', browserStores());

    await view.user.click(screen.getByRole('button', { name: 'Download backup' }));
    const [backup] = downloads;
    if (!backup) throw new Error('No backup was downloaded');

    await resetAllData(view);
    // Reset stores an empty set: no records of any kind are left.
    expect(storedPersonalData()).toEqual(createEmptyAppData());

    await view.user.upload(screen.getByLabelText('Choose a backup file to restore'), backup);
    const dialog = within(screen.getByRole('dialog'));
    await view.user.click(dialog.getByRole('button', { name: 'Add to my data' }));

    sameRecords(storedPersonalData(), original);
  });

  it('replaces data with a backup exactly, keeping a copy of what was there', async () => {
    const original = everyKindOfRecord();
    seedPersonal(original);
    const view = renderRoute('/settings', browserStores());
    await view.user.click(screen.getByRole('button', { name: 'Download backup' }));
    const [backup] = downloads;
    if (!backup) throw new Error('No backup was downloaded');

    // Something changes after the backup was made…
    seedPersonal({ ...original, transactions: [makeTransaction({ id: 'later' })] });
    view.unmount();
    const again = renderRoute('/settings', browserStores());

    // …and Replace brings back exactly what the backup held.
    await again.user.upload(screen.getByLabelText('Choose a backup file to restore'), backup);
    const dialog = within(screen.getByRole('dialog'));
    await again.user.click(dialog.getByRole('radio', { name: /Replace my data/ }));
    await again.user.click(dialog.getByRole('button', { name: 'Replace my data' }));

    sameRecords(storedPersonalData(), original);
    const safetyCopy = JSON.parse(await (downloads[1]?.text() ?? Promise.resolve('{}'))) as {
      data?: AppData;
    };
    expect(safetyCopy.data?.transactions.map((t) => t.id)).toEqual(['later']);
  });

  it('exports transactions to CSV and imports them back, each only once', async () => {
    const original = everyKindOfRecord();
    seedPersonal(original);
    const view = renderRoute('/settings', browserStores());

    await view.user.click(screen.getByRole('button', { name: 'Export all transactions' }));
    const [csv] = downloads;
    if (!csv) throw new Error('No CSV was downloaded');
    expect(csv.name).toMatch(/^penceplot-transactions-.*\.csv$/);

    await resetAllData(view);
    await view.user.upload(screen.getByLabelText('Choose a CSV file to import'), csv);
    await view.user.click(screen.getByRole('button', { name: 'Import 6 transactions' }));

    // CSV holds what a person typed; links to a schedule or a bank are the app's own.
    const userFields = (t: Transaction) => ({
      date: t.date,
      type: t.type,
      kind: t.kind,
      amountPence: t.amountPence,
      categoryId: t.categoryId,
      description: t.description,
      merchant: t.merchant,
      notes: t.notes,
    });
    const sortKey = (t: ReturnType<typeof userFields>) => `${t.date} ${t.description}`;
    const sorted = (ts: readonly Transaction[]) =>
      ts.map(userFields).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    expect(sorted(storedPersonalData().transactions)).toEqual(sorted(original.transactions));

    // The same file again adds nothing.
    await view.user.upload(screen.getByLabelText('Choose a CSV file to import'), csv);
    const dialog = within(screen.getByRole('dialog', { name: 'Import transactions' }));
    expect(dialog.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument();
    await view.user.click(dialog.getByRole('button', { name: 'Close' }));
    expect(storedPersonalData().transactions).toHaveLength(6);
  });
});
