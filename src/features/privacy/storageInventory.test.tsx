import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SESSION_KEYS, STORAGE_KEYS } from '../../constants/storageKeys';
import { reloadForNewVersion } from '../../app/reloadOnStaleChunk';
import { createEmptyAppData } from '../../models/appData';
import type { BankClient } from '../../services/api/bankClient';
import { createLocalStorageRepository } from '../../services/storage/localStorageRepository';
import { browserStores, keysIn } from '../../test/browserStorage';
import { fakeAiClient } from '../../test/fakeAiClient';
import { makeTransaction } from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';
import { STORED_ITEMS } from './storedItems';

/*
 * The privacy page lists everything PencePlot keeps in the browser. Its own
 * test checks that list against the key constants; this one uses every
 * feature against real browser storage and checks that nothing appears that
 * the page doesn't mention, in either localStorage or sessionStorage.
 */

const TOKEN = 'sim-inventory-token-5RkP';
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

function fakeBank(): BankClient {
  const account = {
    accountId: 'acc_current',
    name: 'Everyday Current Account',
    type: 'current' as const,
    mask: '3882',
    currency: 'GBP' as const,
    balancePence: 100_000,
    availablePence: 100_000,
  };
  return {
    connect: vi.fn(() =>
      Promise.resolve({
        dataset: 'simulated-bank' as const,
        linkId: 'link_1',
        accessToken: TOKEN,
        institution: 'PencePlot Test Bank (simulated)',
        expiresAt: '2026-11-16T12:00:00.000Z',
        accounts: [account],
      }),
    ),
    accounts: vi.fn(() => Promise.resolve([account])),
    sync: vi.fn(() =>
      Promise.resolve({
        dataset: 'simulated-bank' as const,
        added: [
          {
            transactionId: 'txn_1',
            accountId: account.accountId,
            date: '2026-11-14',
            amountPence: -2073,
            description: 'Groceries',
            merchant: 'Fresh Basket',
            pending: false,
            isTransfer: false,
          },
        ],
        modified: [],
        removed: [],
        nextCursor: 'c0',
      }),
    ),
    simulate: vi.fn(() =>
      Promise.resolve({ dataset: 'simulated-bank' as const, eventId: 'evt_1', newTransactions: 1 }),
    ),
    events: vi.fn(() => Promise.resolve([])),
    disconnect: vi.fn(() => Promise.resolve()),
  };
}

/** Whether a stored key is one the privacy page lists, in the right storage. */
function listed(key: string, storage: 'local' | 'session') {
  return STORED_ITEMS.some(
    (item) =>
      item.storage === storage &&
      (item.key.endsWith('…') ? key.startsWith(item.key.slice(0, -1)) : key === item.key),
  );
}

async function visitEveryPage(router: ReturnType<typeof renderRoute>['router']) {
  for (const page of PAGES) {
    await act(() => router.navigate(page));
  }
}

describe('What the app stores, in real browser storage', () => {
  it('writes only keys the privacy page lists, and keeps the bank token out of localStorage', async () => {
    // Damaged data from an earlier visit, so loading makes a recovery copy.
    localStorage.setItem(STORAGE_KEYS.data, '{"schemaVersion": 7, "data": ');
    const stores = browserStores();
    const { user, router } = renderRoute('/', {
      ...stores,
      aiClient: fakeAiClient(),
      bankClient: fakeBank(),
    });

    // Your own data: theme, a saved record, every page.
    await user.click(screen.getByRole('button', { name: /^Switch to (light|dark) theme$/ }));
    createLocalStorageRepository().save({
      ...createEmptyAppData(),
      transactions: [makeTransaction()],
    });
    await visitEveryPage(router);

    // Demo mode: the demo itself, the AI features and the simulated bank.
    await user.click(screen.getByRole('switch', { name: 'Demo mode' }));
    await act(() => router.navigate('/'));
    await user.click(screen.getByRole('button', { name: 'Write a summary' }));
    await screen.findByText(/Rent was largest/);
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const ask = within(screen.getByRole('dialog', { name: 'Ask about the demo' }));
    await user.type(ask.getByLabelText('Your question'), 'How much did I spend?');
    await user.click(ask.getByRole('button', { name: 'Send' }));
    await ask.findByText('You spent £1,133.00 in November 2026.');
    await user.keyboard('{Escape}');

    await act(() => router.navigate('/settings'));
    const bank = within(screen.getByRole('region', { name: 'Simulated bank' }));
    await user.click(bank.getByRole('button', { name: 'Connect' }));
    await bank.findByText('PencePlot Test Bank (simulated)');
    await user.click(bank.getByRole('button', { name: 'Sync' }));
    await bank.findByText(/Added 1 transaction to the demo/);
    await visitEveryPage(router);

    // The guard against reloading in a loop after an update.
    reloadForNewVersion({
      storage: sessionStorage,
      now: () => Date.UTC(2026, 10, 15),
      reload: () => undefined,
    });

    const local = keysIn(localStorage);
    const session = keysIn(sessionStorage);
    // Everything above really did store something…
    expect(local).toEqual(
      expect.arrayContaining([
        STORAGE_KEYS.data,
        STORAGE_KEYS.demo,
        STORAGE_KEYS.mode,
        STORAGE_KEYS.theme,
        expect.stringMatching(`^${STORAGE_KEYS.dataBackupPrefix}`) as string,
      ]),
    );
    expect(session).toHaveLength(2);
    // …and the privacy page names every key.
    expect(local.filter((key) => !listed(key, 'local'))).toEqual([]);
    expect(session.filter((key) => !listed(key, 'session'))).toEqual([]);

    const localValues = local.map((key) => localStorage.getItem(key) ?? '').join('\n');
    expect(localValues).not.toContain(TOKEN);
    expect(sessionStorage.getItem(SESSION_KEYS.bank)).toContain(TOKEN);
  });
});
