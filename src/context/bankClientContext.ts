import { createContext } from 'react';
import type { BankSessionStore } from '../features/bank/bankSession';
import { createBankSessionStore } from '../features/bank/bankSession';
import { apiBaseUrl } from '../services/api/aiClient';
import type { BankClient } from '../services/api/bankClient';
import { createBankClient } from '../services/api/bankClient';

const baseUrl = apiBaseUrl(import.meta.env);

/**
 * The client for the simulated bank, or null when no API Worker is
 * configured (as on the live site): then the bank is hidden. Tests provide
 * their own.
 */
export const BankClientContext = createContext<BankClient | null>(
  baseUrl ? createBankClient({ baseUrl }) : null,
);

/** Where the demo's bank connection is kept: sessionStorage. Tests provide their own. */
export const BankSessionContext = createContext<BankSessionStore>(createBankSessionStore());
