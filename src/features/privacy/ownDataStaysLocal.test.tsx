import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyAppData } from '../../models/appData';
import { createAiClient } from '../../services/api/aiClient';
import { createBankClient } from '../../services/api/bankClient';
import { createLocalStorageRepository } from '../../services/storage/localStorageRepository';
import { browserStores } from '../../test/browserStorage';
import { AI_INSIGHTS } from '../../test/fakeAiClient';
import { makeBudget, makeGoal, makeSchedule, makeTransaction } from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';

/*
 * "Your data stays in this browser." With an API Worker configured, as in
 * development, the real API clients are used and every network request is
 * recorded. Your own data must cause none; demo mode may call only the API.
 */

const API = 'https://api.penceplot.test';
const PAGES = [
  '/',
  '/transactions',
  '/recurring',
  '/budgets',
  '/analytics',
  '/savings',
  '/settings',
  '/privacy',
];

let requests: string[] = [];
beforeEach(() => {
  requests = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    requests.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(
      new Response(JSON.stringify(AI_INSIGHTS), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function renderWithApi() {
  const saved = createLocalStorageRepository().save({
    ...createEmptyAppData(),
    transactions: [
      makeTransaction({ date: '2026-11-02', description: 'Weekly shop' }),
      // Three usual train fares and one much bigger, so "Worth a look" has something.
      ...['2026-08-15', '2026-09-15', '2026-10-15', '2026-11-10'].map((date, i) =>
        makeTransaction({
          date,
          description: 'Trainline',
          categoryId: 'transport',
          amountPence: i === 3 ? 12_000 : 4000,
        }),
      ),
      makeTransaction({
        date: '2026-11-01',
        type: 'income',
        categoryId: 'salary',
        description: 'Salary',
      }),
    ],
    budgets: [makeBudget()],
    recurringSchedules: [makeSchedule({ nextDueDate: '2026-12-01' })],
    savingsGoals: [makeGoal()],
  });
  if (!saved.ok) throw new Error(saved.error);
  return renderRoute('/', {
    ...browserStores(),
    aiClient: createAiClient({ baseUrl: API }),
    bankClient: createBankClient({ baseUrl: API }),
  });
}

describe('Your own data never leaves the browser', () => {
  it('makes no network request on any page or while adding, exporting or backing up', async () => {
    const { user, router } = renderWithApi();

    for (const page of PAGES) {
      await act(() => router.navigate(page));
    }
    // No AI or bank feature is offered with your own data.
    expect(screen.queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Simulated bank' })).not.toBeInTheDocument();

    await act(() => router.navigate('/transactions'));
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    const form = within(screen.getByRole('dialog'));
    expect(form.queryByText(/Describe it/)).not.toBeInTheDocument();
    // The category suggestion is worked out in the browser.
    await user.type(form.getByLabelText('Description'), 'Weekly shop');
    await user.type(form.getByLabelText(/Merchant/), 'Tesco');
    await user.click(form.getByRole('button', { name: 'Use Food & Groceries' }));
    await user.type(form.getByLabelText('Amount'), '3.40');
    await user.click(form.getByRole('button', { name: 'Add transaction' }));
    expect(createLocalStorageRepository().load().data.transactions).toHaveLength(7);

    // "Why?" is worked out in the browser too.
    await act(() => router.navigate('/'));
    const whys = screen.getAllByRole('button', { name: /^Why\?/ });
    for (const why of whys) await user.click(why);
    expect(screen.getByText(/what you usually pay there/)).toBeVisible();

    await act(() => router.navigate('/settings'));
    await user.click(screen.getByRole('button', { name: 'Export all transactions' }));
    await user.click(screen.getByRole('button', { name: 'Download backup' }));

    expect(requests).toEqual([]);
  });

  it('in demo mode, sends requests only to the API', async () => {
    const { user } = renderWithApi();

    await user.click(screen.getByRole('switch', { name: 'Demo mode' }));
    await user.click(screen.getByRole('button', { name: 'Write a summary' }));
    await screen.findByText(/Rent was largest/);

    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((url) => !url.startsWith(`${API}/`))).toEqual([]);
  });
});
