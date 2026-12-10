import { use, useCallback, useSyncExternalStore } from 'react';
import { BankClientContext, BankSessionContext } from '../context/bankClientContext';
import { useDataMode } from './useDataMode';

/** The simulated bank's client, only in demo mode: your own data never meets it. */
export function useDemoBank() {
  const client = use(BankClientContext);
  const { mode } = useDataMode();
  return mode === 'demo' ? client : null;
}

/** The stored bank connection and its store; re-renders when either changes. */
export function useBankSession() {
  const store = use(BankSessionContext);
  const session = useSyncExternalStore(store.subscribe, store.get, store.get);
  return { store, session };
}

/**
 * Forgets the demo's bank connection and, as a courtesy, asks the server to
 * delete it too. The server's answer is not awaited: the connection expires
 * there within 24 hours anyway, so a failure here changes nothing.
 */
export function useEndBankConnection() {
  const client = use(BankClientContext);
  const store = use(BankSessionContext);
  return useCallback(() => {
    const token = store.get()?.accessToken;
    store.clear();
    if (token && client) void client.disconnect(token).catch(() => undefined);
  }, [client, store]);
}
