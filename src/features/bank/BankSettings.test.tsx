import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BankClient } from '../../services/api/bankClient';
import { BankRequestError } from '../../services/api/bankClient';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import type { BankAccount, BankSync, BankTransaction } from '../../shared/api/contracts';
import { memoryBankSessions, renderRoute } from '../../test/renderRoute';

const TOKEN = 'sim-journey-token';
const CURRENT: BankAccount = {
  accountId: 'acc_current',
  name: 'Everyday Current Account',
  type: 'current',
  mask: '3882',
  currency: 'GBP',
  balancePence: 283_902,
  availablePence: 281_829,
};
const SAVINGS: BankAccount = {
  accountId: 'acc_savings',
  name: 'Easy Saver',
  type: 'savings',
  mask: '9577',
  currency: 'GBP',
  balancePence: 390_000,
  availablePence: 390_000,
};

function bankTxn(overrides: Partial<BankTransaction>): BankTransaction {
  return {
    transactionId: 'txn_1',
    accountId: CURRENT.accountId,
    date: '2026-11-14',
    amountPence: -2073,
    description: 'Groceries',
    merchant: 'Fresh Basket',
    pending: false,
    isTransfer: false,
    ...overrides,
  };
}

const FIRST_SYNC: BankSync = {
  dataset: 'simulated-bank',
  added: [
    bankTxn({ transactionId: 'txn_groceries' }),
    bankTxn({ transactionId: 'txn_coffee', description: 'Coffee', merchant: 'Corner Café' }),
    bankTxn({ transactionId: 'txn_pending', description: 'Takeaway', pending: true }),
    bankTxn({ transactionId: 'txn_saver', accountId: SAVINGS.accountId, amountPence: 20_000 }),
  ],
  modified: [],
  removed: [],
  nextCursor: 'c0',
};

function fakeBank(overrides: Partial<BankClient> = {}) {
  const client = {
    connect: vi.fn<BankClient['connect']>(() =>
      Promise.resolve({
        dataset: 'simulated-bank',
        linkId: 'link_1',
        accessToken: TOKEN,
        institution: 'PencePlot Test Bank (simulated)',
        expiresAt: '2026-11-16T12:00:00.000Z',
        accounts: [CURRENT, SAVINGS],
      }),
    ),
    accounts: vi.fn<BankClient['accounts']>(() => Promise.resolve([CURRENT, SAVINGS])),
    sync: vi.fn<BankClient['sync']>(() => Promise.resolve(FIRST_SYNC)),
    simulate: vi.fn<BankClient['simulate']>(() =>
      Promise.resolve({ dataset: 'simulated-bank', eventId: 'evt_1', newTransactions: 3 }),
    ),
    events: vi.fn<BankClient['events']>(() => Promise.resolve([])),
    disconnect: vi.fn<BankClient['disconnect']>(() => Promise.resolve()),
    ...overrides,
  };
  return client;
}

function section() {
  return screen.getByRole('region', { name: 'Simulated bank' });
}

async function connected(client = fakeBank(), demoRepository = createMemoryRepository()) {
  const view = renderRoute('/settings', { mode: 'demo', bankClient: client, demoRepository });
  await view.user.click(within(section()).getByRole('button', { name: 'Connect' }));
  await within(section()).findByText('PencePlot Test Bank (simulated)');
  return { ...view, client };
}

describe('Simulated bank in Settings', () => {
  it('is hidden without an API, and in your own data', () => {
    renderRoute('/settings', { mode: 'demo' });
    expect(screen.queryByRole('region', { name: 'Simulated bank' })).not.toBeInTheDocument();

    renderRoute('/settings', { mode: 'personal', bankClient: fakeBank() });
    expect(screen.queryByRole('region', { name: 'Simulated bank' })).not.toBeInTheDocument();
  });

  it('connects and shows both fictional accounts, keeping the token out of localStorage', async () => {
    const { bankSessions } = await connected();
    expect(within(section()).getByText('Everyday Current Account')).toBeInTheDocument();
    expect(within(section()).getByText('£2,839.02')).toBeInTheDocument();
    expect(within(section()).getByText('£2,818.29 available')).toBeInTheDocument();
    expect(within(section()).getByText('£3,900.00')).toBeInTheDocument();

    expect(bankSessions.get()).toMatchObject({
      accessToken: TOKEN,
      importAccountId: 'acc_current',
    });
    expect(
      Object.keys(window.localStorage).map((key) => window.localStorage.getItem(key)),
    ).not.toContainEqual(expect.stringContaining(TOKEN));
  });

  it('syncs posted current-account transactions into the demo, each once', async () => {
    const demoRepository = createMemoryRepository();
    const { user, client, router } = await connected(fakeBank(), demoRepository);

    await user.click(within(section()).getByRole('button', { name: 'Sync' }));
    expect(
      await within(section()).findByText(
        'Added 2 transactions to the demo. 1 pending payment will be added once it posts.',
      ),
    ).toBeInTheDocument();
    expect(client.sync).toHaveBeenLastCalledWith(TOKEN, null);

    const imported = demoRepository.saved?.transactions.filter((t) => t.source) ?? [];
    expect(imported.map((t) => t.source?.transactionId).sort()).toEqual([
      'txn_coffee',
      'txn_groceries',
    ]);
    expect(imported.every((t) => t.isDemo)).toBe(true);

    // The same transactions again (a lost response, say) add nothing.
    await user.click(within(section()).getByRole('button', { name: 'Sync' }));
    expect(await within(section()).findByText(/Nothing new to add/)).toBeInTheDocument();
    expect(client.sync).toHaveBeenLastCalledWith(TOKEN, 'c0');
    expect(demoRepository.saved?.transactions.filter((t) => t.source)).toHaveLength(2);

    await act(() => router.navigate('/transactions'));
    expect(await screen.findAllByText(/Simulated\s+bank/)).toHaveLength(2);
  });

  it('simulates activity with one idempotency key across retries, then shows the webhook’s news', async () => {
    const simulate = vi
      .fn<BankClient['simulate']>()
      .mockRejectedValueOnce(new BankRequestError('offline'))
      .mockResolvedValue({ dataset: 'simulated-bank', eventId: 'evt_1', newTransactions: 3 });
    const events = vi.fn<BankClient['events']>(() =>
      Promise.resolve([
        {
          eventId: 'evt_1',
          type: 'TRANSACTIONS_AVAILABLE',
          linkId: 'link_1',
          createdAt: '2026-11-15T12:00:00.000Z',
          newTransactions: 3,
        },
      ]),
    );
    const { user } = await connected(fakeBank({ simulate, events }));

    await user.click(within(section()).getByRole('button', { name: 'Simulate activity' }));
    expect(await within(section()).findByRole('alert')).toHaveTextContent(/isn’t reachable/);
    await user.click(within(section()).getByRole('button', { name: 'Try again' }));
    await within(section()).findByRole('button', { name: 'Simulate activity' });

    const keys = simulate.mock.calls.map(([, key]) => key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);

    // The tab becoming visible checks for webhook events straight away.
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(
      await within(section()).findByText('3 new transactions available, ready to sync.'),
    ).toBeInTheDocument();
    expect(events).toHaveBeenCalledWith(TOKEN, expect.any(AbortSignal));
  });

  it('says when the connection has expired and offers to connect again', async () => {
    const { user, bankSessions } = await connected(
      fakeBank({ sync: vi.fn(() => Promise.reject(new BankRequestError('expired'))) }),
    );
    await user.click(within(section()).getByRole('button', { name: 'Sync' }));
    expect(
      await within(section()).findByText('The last connection expired. Connect again to carry on.'),
    ).toBeInTheDocument();
    expect(within(section()).getByRole('button', { name: 'Connect' })).toBeInTheDocument();
    expect(bankSessions.get()).toBeNull();
  });

  it('treats a stored connection past its expiry as gone', () => {
    const bankSessions = memoryBankSessions();
    bankSessions.set({
      linkId: 'link_1',
      accessToken: TOKEN,
      expiresAt: '2026-11-15T11:00:00.000Z',
      institution: 'PencePlot Test Bank (simulated)',
      importAccountId: 'acc_current',
      cursor: 'c0',
      syncedAt: null,
    });
    renderRoute('/settings', { mode: 'demo', bankClient: fakeBank(), bankSessions });
    expect(within(section()).getByText(/The last connection expired/)).toBeInTheDocument();
  });

  it('disconnects and forgets the token', async () => {
    const { user, client, bankSessions } = await connected();
    await user.click(within(section()).getByRole('button', { name: 'Disconnect' }));
    expect(await within(section()).findByRole('button', { name: 'Connect' })).toBeInTheDocument();
    expect(client.disconnect).toHaveBeenCalledWith(TOKEN);
    expect(bankSessions.get()).toBeNull();
  });

  it('ends the connection when you reset the demo', async () => {
    const { user, client, bankSessions } = await connected();
    await user.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = screen.getByRole('dialog', { name: 'Reset demo data?' });
    expect(dialog).toHaveTextContent('the simulated bank is disconnected');
    await user.click(within(dialog).getByRole('button', { name: 'Reset demo data' }));

    expect(bankSessions.get()).toBeNull();
    expect(client.disconnect).toHaveBeenCalledWith(TOKEN);
    expect(within(section()).getByRole('button', { name: 'Connect' })).toBeInTheDocument();
  });

  it('ends the connection when you switch to your own data', async () => {
    const { user, client, bankSessions } = await connected();
    const demoSection = screen.getByRole('region', { name: 'Demo mode' });
    await user.click(within(demoSection).getByRole('button', { name: 'Switch to my data' }));
    expect(bankSessions.get()).toBeNull();
    expect(client.disconnect).toHaveBeenCalledWith(TOKEN);
    expect(screen.queryByRole('region', { name: 'Simulated bank' })).not.toBeInTheDocument();
  });
});
