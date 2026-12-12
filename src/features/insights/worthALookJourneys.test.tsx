import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { createEmptyAppData } from '../../models/appData';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import { expectNoAccessibilityViolations } from '../../test/axe';
import { makeTransaction } from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';

// renderRoute fixes "today" at 15 November 2026.

function spend(id: string, date: string, pounds: number, description = 'Trainline'): Transaction {
  return makeTransaction({
    id,
    date,
    amountPence: Math.round(pounds * 100),
    description,
    categoryId: 'transport',
  });
}

const HISTORY = [
  spend('old', '2026-06-01', 5, 'Corner shop'),
  spend('aug', '2026-08-15', 40),
  spend('sep', '2026-09-15', 40),
  spend('oct', '2026-10-15', 40),
];
const STANDS_OUT = [
  spend('big', '2026-11-10', 120),
  spend('coffee-1', '2026-11-12', 9.99, 'Coffee'),
  spend('coffee-2', '2026-11-12', 9.99, 'Coffee'),
];

function renderWith(transactions: Transaction[], path = '/') {
  return renderRoute(path, {
    repository: createMemoryRepository({ ...createEmptyAppData(), transactions }),
  });
}

const section = () => within(screen.getByRole('region', { name: 'Worth a look' }));

describe('Worth a look on the Overview', () => {
  it('lists what stands out this month, duplicates first, in plain facts', async () => {
    renderWith([...HISTORY, ...STANDS_OUT]);

    const rows = section().getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('p')?.textContent)).toEqual([
      'Possible duplicate: Coffee',
      '£120.00 at Trainline',
      '£99.98 more spent than usual by the 15th',
    ]);
    expect(section().getByText('Two payments of £9.99 on 12 Nov 2026')).toBeVisible();
    expect(section().getByText('3.0× your usual £40.00 there · 10 Nov 2026')).toBeVisible();
    expect(
      section().getByText(
        '£139.98 so far, against a usual £40.00 by now. A whole month is usually £40.00.',
      ),
    ).toBeVisible();
    await expectNoAccessibilityViolations(screen.getByRole('region', { name: 'Worth a look' }));
  });

  it('links to the transactions behind an item', async () => {
    const { user, router } = renderWith([...HISTORY, ...STANDS_OUT]);

    await user.click(
      section().getByRole('link', { name: 'See transactions: £120.00 at Trainline' }),
    );

    expect(router.state.location.pathname).toBe('/transactions');
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('Trainline');
    expect(new URLSearchParams(router.state.location.search).get('month')).toBe('2026-11');
    expect(screen.getByText('Unusual: 3.0× your usual £40.00 here')).toBeVisible();
  });

  it('dismisses an item until the app is reloaded, moving focus on', async () => {
    const { user, router } = renderWith([...HISTORY, ...STANDS_OUT]);

    await user.click(
      section().getByRole('button', { name: 'Dismiss: Possible duplicate: Coffee' }),
    );

    expect(section().queryByText('Possible duplicate: Coffee')).not.toBeInTheDocument();
    expect(
      section().getByRole('link', { name: 'See transactions: £120.00 at Trainline' }),
    ).toHaveFocus();

    // Still hidden after visiting another page.
    await act(() => router.navigate('/transactions'));
    await act(() => router.navigate('/'));
    expect(section().queryByText('Possible duplicate: Coffee')).not.toBeInTheDocument();
    expect(section().getAllByRole('listitem')).toHaveLength(2);
  });

  it('says so once everything is dismissed, and is absent when nothing stands out', async () => {
    const { user, unmount } = renderWith([...HISTORY, spend('big', '2026-11-10', 120)]);
    for (const button of section().getAllByRole('button', { name: /^Dismiss/ })) {
      await user.click(button);
    }
    expect(section().getByText('Nothing else stands out.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Worth a look' })).toHaveFocus();
    unmount();

    renderWith([...HISTORY, spend('usual', '2026-11-10', 40)]);
    expect(screen.queryByRole('region', { name: 'Worth a look' })).not.toBeInTheDocument();
  });
});

describe('Unusual transactions on the Transactions page', () => {
  it('marks each flagged row with its reason, and leaves the rest alone', () => {
    renderWith([...HISTORY, ...STANDS_OUT], '/transactions?month=2026-11');

    expect(screen.getByText('Unusual: 3.0× your usual £40.00 here')).toBeVisible();
    expect(screen.getAllByText('Possible duplicate')).toHaveLength(2);
    expect(screen.queryAllByText(/^Unusual:/)).toHaveLength(1);
  });
});
