import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createEmptyAppData } from '../../models/appData';
import type { RecurringSchedule } from '../../models/recurring';
import type { Transaction } from '../../models/transaction';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import { makeSchedule, makeTransaction } from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';

// renderRoute fixes "today" at 15 November 2026.

function monthly(merchant: string, day: string, amountPence: number, categoryId: string) {
  return ['2026-08', '2026-09', '2026-10', '2026-11'].map((month) =>
    makeTransaction({
      date: `${month}-${day}`,
      description: `${merchant} payment`,
      merchant,
      amountPence,
      categoryId,
    }),
  );
}

const STREAMBOX = monthly('StreamBox', '05', 1099, 'entertainment');
const GYM = monthly('City Gym', '02', 3500, 'health_fitness');

function seeded(transactions: Transaction[], recurringSchedules: RecurringSchedule[] = []) {
  return createMemoryRepository({ ...createEmptyAppData(), transactions, recurringSchedules });
}

function foundSection() {
  return within(screen.getByRole('region', { name: 'Found in your transactions' }));
}

describe('Found regular payments', () => {
  it('lists repeating payments under the empty state', () => {
    renderRoute('/recurring', { repository: seeded([...STREAMBOX, ...GYM]) });

    expect(screen.getByRole('heading', { name: 'No recurring transactions yet' })).toBeVisible();
    const section = foundSection();
    const items = section.getAllByRole('listitem');
    expect(items.map((item) => within(item).getByText(/StreamBox|City Gym/).textContent)).toEqual([
      'City Gym',
      'StreamBox',
    ]);
    expect(section.getByText('last on 5 Nov 2026').parentElement).toHaveTextContent(
      '4 payments, last on 5 Nov 2026',
    );
    expect(section.getByText('Next 5 Dec 2026')).toBeVisible();
  });

  it('adds one through the filled-in form, starting at the next payment', async () => {
    const repository = seeded(STREAMBOX);
    const { user } = renderRoute('/recurring', { repository });

    await user.click(foundSection().getByRole('button', { name: 'Add StreamBox' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add recurring transaction' }));
    expect(dialog.getByLabelText('Amount')).toHaveValue('10.99');
    expect(dialog.getByLabelText('Description')).toHaveValue('StreamBox');
    expect(dialog.getByLabelText('Category')).toHaveValue('entertainment');
    expect(dialog.getByLabelText('Repeats')).toHaveValue('monthly');
    expect(dialog.getByLabelText('First payment')).toHaveValue('2026-12-05');

    await user.click(dialog.getByRole('button', { name: 'Add recurring transaction' }));

    expect(screen.getByText('Recurring transaction added')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Found in your transactions' })).toBeNull();
    expect(repository.saved?.recurringSchedules).toMatchObject([
      { description: 'StreamBox', startDate: '2026-12-05', nextDueDate: '2026-12-05' },
    ]);
    // The payments already in the history are not added a second time.
    expect(repository.saved?.transactions).toHaveLength(STREAMBOX.length);
  });

  it('dismisses one without saving anything, moving focus on', async () => {
    const repository = seeded([...STREAMBOX, ...GYM]);
    const { user } = renderRoute('/recurring', { repository });
    const before = repository.saved;

    await user.click(foundSection().getByRole('button', { name: 'Dismiss City Gym' }));
    expect(foundSection().queryByText('City Gym')).toBeNull();
    expect(foundSection().getByRole('button', { name: 'Add StreamBox' })).toHaveFocus();

    await user.click(foundSection().getByRole('button', { name: 'Dismiss StreamBox' }));
    expect(foundSection().getByText('Nothing left to add.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Found in your transactions' })).toHaveFocus();
    expect(repository.saved).toBe(before);
  });

  it('leaves out payments a recurring item already covers', () => {
    const gym = makeSchedule({
      description: 'City Gym',
      amountPence: 3500,
      categoryId: 'health_fitness',
      nextDueDate: '2026-12-02',
      startDate: '2026-12-02',
    });
    renderRoute('/recurring', { repository: seeded([...STREAMBOX, ...GYM], [gym]) });

    const section = foundSection();
    expect(section.getByText('StreamBox')).toBeVisible();
    expect(section.queryByText('City Gym')).toBeNull();
  });

  it('shows no section when nothing repeats', () => {
    renderRoute('/recurring', {
      repository: seeded([makeTransaction({ date: '2026-11-01', description: 'Cinema' })]),
    });
    expect(screen.queryByRole('region', { name: 'Found in your transactions' })).toBeNull();
  });
});
