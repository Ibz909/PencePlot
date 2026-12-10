import type { BankAccount, BankEvent, BankSync } from '../../../../src/shared/api/contracts';

/**
 * What the API needs from a bank. The simulated bank implements it; a
 * different provider (for example Plaid's free Sandbox, if adopted) could
 * implement it too without the routes changing.
 */
export interface BankingProvider {
  readonly institution: string;
  /** Creates a connection. The access token is returned once and never stored as is. */
  connect(): Promise<{ accessToken: string; linkId: string; expiresAt: string }>;
  /** null when the token doesn't name a live connection. */
  accounts(accessToken: string): Promise<BankAccount[] | null>;
  /** Changes since the cursor (null: everything). */
  sync(accessToken: string, cursor: string | null): Promise<SyncOutcome>;
  disconnect(accessToken: string): Promise<boolean>;
}

export type SyncOutcome =
  | { ok: true; changes: Omit<BankSync, 'dataset'> }
  | { ok: false; problem: 'unknown-link' | 'invalid-cursor' };

/** Sandbox-only: makes the bank produce new activity and announce it by webhook. */
export interface SimulatesActivity {
  simulate(accessToken: string): Promise<SimulateOutcome>;
}

export type SimulateOutcome =
  { ok: true; event: BankEvent } | { ok: false; problem: 'unknown-link' | 'limit-reached' };
