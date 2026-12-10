import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppData, useAppDispatch, useClock } from '../../hooks/useAppData';
import { useBankSession } from '../../hooks/useBankClient';
import type { BankClient } from '../../services/api/bankClient';
import { BankRequestError } from '../../services/api/bankClient';
import type { BankAccount } from '../../shared/api/contracts';
import { nowIsoDateTime } from '../../utils/dates';
import { hasExpired } from './bankSession';
import { fromBank, importedBankIds } from './fromBank';

/** How often to ask the server for webhook events while the section is on screen. */
export const EVENT_POLL_MS = 30_000;
/** A webhook is sent just after simulated activity; look for it shortly after. */
const FIRST_EVENT_CHECK_MS = 1_500;

export type BankAction = 'connect' | 'sync' | 'simulate' | 'disconnect';

export interface SyncSummary {
  added: number;
  pending: number;
}

/**
 * Everything the Simulated bank section does: connect, sync into the demo,
 * simulate activity, listen for its webhook events and disconnect. Only
 * mounted in demo mode, with a client.
 */
export function useSimulatedBank(client: BankClient) {
  const { store, session: stored } = useBankSession();
  const { transactions } = useAppData();
  const dispatch = useAppDispatch();
  const clock = useClock();

  const [accounts, setAccounts] = useState<BankAccount[] | null>(null);
  const [busy, setBusy] = useState<BankAction | null>(null);
  const [error, setError] = useState<{ action: BankAction; message: string } | null>(null);
  const [expiredFlag, setExpired] = useState(false);
  /** New transactions the bank's webhooks have announced since the last sync. */
  const [available, setAvailable] = useState(0);
  const [lastSync, setLastSync] = useState<SyncSummary | null>(null);
  /** Kept until the simulation succeeds, so a retry can never make activity twice. */
  const simulationKey = useRef<string | null>(null);

  // A connection that expired while the tab was away is gone on the server
  // too: treat it as no connection, and say so.
  const session = stored && !hasExpired(stored, clock()) ? stored : null;
  const expired = expiredFlag || (stored !== null && session === null);
  const token = session?.accessToken ?? null;

  const forget = useCallback(
    (wasExpired: boolean) => {
      store.clear();
      setAccounts(null);
      setAvailable(0);
      setLastSync(null);
      simulationKey.current = null;
      setExpired(wasExpired);
    },
    [store],
  );

  /** Expiry ends the connection; anything else is shown beside the action. */
  const fail = useCallback(
    (action: BankAction, caught: unknown) => {
      if (caught instanceof BankRequestError && caught.kind === 'expired') {
        forget(true);
        setError(null);
        return;
      }
      setError({
        action,
        message:
          caught instanceof BankRequestError
            ? caught.message
            : 'Something went wrong. Please try again.',
      });
    },
    [forget],
  );

  // Balances for the connected accounts, fetched when the section opens.
  useEffect(() => {
    if (!token || accounts) return;
    let cancelled = false;
    client.accounts(token).then(
      (list) => {
        if (!cancelled) setAccounts(list);
      },
      (caught: unknown) => {
        if (!cancelled) fail('sync', caught);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client, token, accounts, fail]);

  // Webhook events, checked while the section is on screen and the tab is visible.
  const checkEvents = useCallback(
    async (signal?: AbortSignal) => {
      if (!token || document.hidden) return;
      try {
        const events = await client.events(token, signal);
        const count = events.reduce((sum, event) => sum + event.newTransactions, 0);
        if (count > 0) setAvailable((n) => n + count);
      } catch (caught) {
        if (signal?.aborted) return;
        // A missed check is retried on the next one; only expiry matters now.
        if (caught instanceof BankRequestError && caught.kind === 'expired') fail('sync', caught);
      }
    },
    [client, token, fail],
  );

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const check = () => void checkEvents(controller.signal);
    const timer = window.setInterval(check, EVENT_POLL_MS);
    const onVisible = () => {
      if (!document.hidden) check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token, checkEvents]);

  async function run(action: BankAction, work: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await work();
    } catch (caught) {
      fail(action, caught);
    } finally {
      setBusy(null);
    }
  }

  const connect = () =>
    run('connect', async () => {
      const link = await client.connect();
      const current = link.accounts.find((account) => account.type === 'current');
      if (!current) throw new BankRequestError('invalid-response');
      setExpired(false);
      setAccounts(link.accounts);
      setAvailable(0);
      setLastSync(null);
      store.set({
        linkId: link.linkId,
        accessToken: link.accessToken,
        expiresAt: link.expiresAt,
        institution: link.institution,
        importAccountId: current.accountId,
        cursor: null,
        syncedAt: null,
      });
    });

  /** Balances change with activity; a failed refresh keeps the last ones shown. */
  const refreshAccounts = (accessToken: string) => {
    client.accounts(accessToken).then(setAccounts, () => undefined);
  };

  const sync = () =>
    run('sync', async () => {
      if (!session) return;
      const changes = await client.sync(session.accessToken, session.cursor);
      const now = nowIsoDateTime(clock());
      const result = fromBank([...changes.added, ...changes.modified], {
        accountId: session.importAccountId,
        importedIds: importedBankIds(transactions),
        newId: () => crypto.randomUUID(),
        now,
      });
      if (result.transactions.length > 0) {
        dispatch({ type: 'transactionsImported', transactions: result.transactions });
      }
      store.set({ ...session, cursor: changes.nextCursor, syncedAt: now });
      setAvailable(0);
      setLastSync({ added: result.transactions.length, pending: result.pending });
      refreshAccounts(session.accessToken);
    });

  const simulate = () =>
    run('simulate', async () => {
      if (!session) return;
      simulationKey.current ??= crypto.randomUUID();
      await client.simulate(session.accessToken, simulationKey.current);
      simulationKey.current = null;
      refreshAccounts(session.accessToken);
      window.setTimeout(() => void checkEvents(), FIRST_EVENT_CHECK_MS);
    });

  const disconnect = () =>
    run('disconnect', async () => {
      if (!session) return;
      try {
        await client.disconnect(session.accessToken);
      } catch (caught) {
        // Already gone on the server is as good as disconnected.
        if (!(caught instanceof BankRequestError && caught.kind === 'expired')) throw caught;
      }
      forget(false);
    });

  return {
    session,
    accounts,
    busy,
    error,
    expired,
    available,
    lastSync,
    connect,
    sync,
    simulate,
    disconnect,
  };
}
