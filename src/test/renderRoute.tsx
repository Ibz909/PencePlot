import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RouteObject } from 'react-router';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AiClientContext } from '../context/aiClientContext';
import { BankClientContext, BankSessionContext } from '../context/bankClientContext';
import { DataModeProvider } from '../context/DataModeProvider';
import { ReportingMonthProvider } from '../context/ReportingMonthProvider';
import { ThemeProvider } from '../context/ThemeProvider';
import { ToastProvider } from '../context/ToastProvider';
import { TransactionDialogProvider } from '../context/TransactionDialogProvider';
import type { BankSessionStore } from '../features/bank/bankSession';
import { createBankSessionStore } from '../features/bank/bankSession';
import type { AiClient } from '../services/api/aiClient';
import type { BankClient } from '../services/api/bankClient';
import type { DataRepository } from '../services/storage/DataRepository';
import { createMemoryRepository } from '../services/storage/memoryRepository';
import type { DataMode, ModeStore } from '../services/storage/modeStore';
import { createMemoryModeStore } from '../services/storage/modeStore';
import { eagerRoutes } from './eagerRoutes';

/** Fixed "today" for tests: 15 November 2026, local time. */
export const TEST_NOW = new Date(2026, 10, 15, 12, 0);

interface Options {
  /** Your own data. Defaults to an empty in-memory repository, isolated per test. */
  repository?: DataRepository;
  /** The demo data. Defaults to an empty in-memory repository, so demo mode generates it. */
  demoRepository?: DataRepository;
  /** The mode the app opens in. Defaults to personal. */
  mode?: DataMode;
  /** Where the mode is remembered. Defaults to an in-memory store opening in `mode`. */
  modeStore?: ModeStore;
  /** "Today" for the reporting month and recurring payments. Defaults to TEST_NOW. */
  now?: Date;
  /** Defaults to the app's routes with pages imported directly (no waiting). */
  routes?: RouteObject[];
  /** The router's basename, as when the app is served from a sub-folder. */
  basename?: string;
  /** The demo AI client. Defaults to none, as on a site without an API. */
  aiClient?: AiClient | null;
  /** The simulated bank's client. Defaults to none, as on a site without an API. */
  bankClient?: BankClient | null;
  /** Where the bank connection is kept. Defaults to a fresh store over an in-memory Storage. */
  bankSessions?: BankSessionStore;
}

/**
 * Renders the real route tree at a given URL using an in-memory history,
 * wrapped in the same providers as App, so tests exercise real behaviour.
 */
export function renderRoute(
  path = '/',
  {
    repository = createMemoryRepository(),
    demoRepository = createMemoryRepository(),
    mode = 'personal',
    modeStore = createMemoryModeStore(mode),
    now = TEST_NOW,
    routes = eagerRoutes,
    basename,
    aiClient = null,
    bankClient = null,
    bankSessions = memoryBankSessions(),
  }: Options = {},
) {
  const router = createMemoryRouter(routes, {
    initialEntries: [path],
    ...(basename === undefined ? {} : { basename }),
  });
  const user = userEvent.setup();
  return {
    user,
    router,
    repository,
    demoRepository,
    modeStore,
    bankSessions,
    ...render(
      <AiClientContext value={aiClient}>
        <BankClientContext value={bankClient}>
          <BankSessionContext value={bankSessions}>
            <ThemeProvider>
              <ToastProvider>
                <DataModeProvider
                  personalRepository={repository}
                  demoRepository={demoRepository}
                  modeStore={modeStore}
                  clock={() => now}
                >
                  <TransactionDialogProvider>
                    <ReportingMonthProvider now={now}>
                      <RouterProvider router={router} />
                    </ReportingMonthProvider>
                  </TransactionDialogProvider>
                </DataModeProvider>
              </ToastProvider>
            </ThemeProvider>
          </BankSessionContext>
        </BankClientContext>
      </AiClientContext>,
    ),
  };
}

/** A Storage kept in memory, for one test's sessionStorage. */
export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

/** A bank connection store over its own in-memory Storage. */
export function memoryBankSessions(storage: Storage = memoryStorage()): BankSessionStore {
  return createBankSessionStore({ getStorage: () => storage });
}
