import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import { renderRoute } from '../../test/renderRoute';

/** A fictional bank statement: UK dates, paid-in and paid-out columns, a balance. */
const BANK_STATEMENT = [
  'Date,Type,Details,Paid out,Paid in,Balance',
  '24/11/2026,DEB,Groceries,20.73,,979.27',
  '25/11/2026,BGC,Salary,,"2,500.00","3,479.27"',
  '26/11/2026,DEB,Train fare,4.50,,"3,474.77"',
  '27/11/2026,DEB,Both,1.00,1.00,"3,474.77"',
].join('\n');

function upload(
  user: ReturnType<typeof renderRoute>['user'],
  text: string,
  name = 'statement.csv',
) {
  return user.upload(
    screen.getByLabelText('Choose a CSV file to import'),
    new File([text], name, { type: 'text/csv' }),
  );
}

function matching() {
  return within(screen.getByRole('dialog', { name: 'Match the columns' }));
}

describe('Importing a file with other column names', () => {
  it('matches the columns, previews the first rows and imports', async () => {
    const repository = createMemoryRepository();
    const { user } = renderRoute('/settings', { repository });
    await upload(user, BANK_STATEMENT);

    const dialog = matching();
    expect(dialog.getByLabelText('Date')).toHaveDisplayValue('Date (e.g. “24/11/2026”)');
    expect(dialog.getByLabelText('Date format')).toHaveDisplayValue('DD/MM/YYYY (24/11/2026)');
    expect(dialog.getByRole('radio', { name: 'Money in and out columns' })).toBeChecked();
    expect(dialog.getByLabelText('Money out')).toHaveDisplayValue('Paid out (e.g. “20.73”)');
    expect(dialog.getByLabelText('Description')).toHaveDisplayValue('Details (e.g. “Groceries”)');

    const preview = within(dialog.getByRole('region', { name: 'How the first rows will read' }));
    expect(preview.getByText('24 Nov 2026 · Food & Groceries')).toBeVisible();
    expect(preview.getByText('−£20.73')).toBeVisible();
    expect(preview.getByText('+£2,500.00')).toBeVisible();

    await user.click(dialog.getByRole('button', { name: 'Check rows' }));
    const plan = within(screen.getByRole('dialog', { name: 'Import transactions' }));
    expect(plan.getByText(/ready to import/)).toHaveTextContent('3 transactions ready to import.');
    expect(plan.getByText('Row 5')).toBeVisible();
    expect(
      plan.getByText('This row has both money in and money out. Only one should be filled.'),
    ).toBeVisible();

    await user.click(plan.getByRole('button', { name: 'Import 3 transactions' }));
    expect(
      repository.saved?.transactions.map((t) => [t.date, t.type, t.amountPence, t.categoryId]),
    ).toEqual([
      ['2026-11-24', 'expense', 2073, 'food_groceries'],
      ['2026-11-25', 'income', 250_000, 'salary'],
      ['2026-11-26', 'expense', 450, 'transport'],
    ]);
  });

  it('lets you change a guess, and keeps your choices when you go back', async () => {
    const { user } = renderRoute('/settings');
    await upload(user, BANK_STATEMENT);

    await user.selectOptions(matching().getByLabelText('Date format'), 'mm/dd/yyyy');
    expect(matching().getAllByText(/isn’t a date in the format MM\/DD\/YYYY/)).not.toHaveLength(0);
    await user.click(matching().getByRole('button', { name: 'Check rows' }));
    const plan = within(screen.getByRole('dialog', { name: 'Import transactions' }));
    expect(plan.getByText(/ready to import/)).toHaveTextContent('0 transactions ready to import.');

    expect(plan.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.click(plan.getByRole('button', { name: 'Back to columns' }));
    expect(matching().getByLabelText('Date')).toHaveFocus();
    expect(matching().getByLabelText('Date format')).toHaveDisplayValue(
      'MM/DD/YYYY (11/24/2026, US)',
    );
  });

  it('switches to one signed amount column', async () => {
    const { user } = renderRoute('/settings');
    await upload(
      user,
      ['Transaction date,Description,Amount', '2026-11-24,Coffee,3.40'].join('\n'),
    );
    const dialog = matching();
    expect(dialog.getByRole('radio', { name: 'One amount column' })).toBeChecked();
    expect(dialog.getByText('+£3.40')).toBeVisible();

    await user.click(dialog.getByLabelText('Money out is positive in this file'));
    expect(dialog.getByText('−£3.40')).toBeVisible();
  });

  it('asks for the required columns before checking rows', async () => {
    const { user } = renderRoute('/settings');
    await upload(user, ['When,What,How much', '24/11/2026,Coffee,-3.40'].join('\n'));
    const dialog = matching();
    expect(dialog.getByRole('button', { name: 'Check rows' })).toBeDisabled();
    expect(dialog.getByText(/Choose the date, amount and description columns/)).toBeVisible();

    await user.selectOptions(dialog.getByLabelText('Date'), '0');
    await user.selectOptions(dialog.getByLabelText('Description'), '1');
    await user.selectOptions(dialog.getByLabelText('Amount'), '2');
    expect(dialog.getByRole('button', { name: 'Check rows' })).toBeEnabled();
    expect(dialog.getByText('−£3.40')).toBeVisible();
  });

  it('skips matching for PencePlot’s own files', async () => {
    const { user } = renderRoute('/settings');
    await upload(
      user,
      ['Date,Type,Amount,Category,Description', '2026-11-01,expense,3.40,Transport,Bus'].join('\n'),
    );
    expect(screen.queryByRole('dialog', { name: 'Match the columns' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Import transactions' })).toBeVisible();
  });
});
