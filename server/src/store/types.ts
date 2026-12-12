import type { KvStore } from '../lib/kv';

export type MinuteLimit = 'api' | 'ai';

/** Whether an AI call may go ahead, and the UTC day its neurons count towards. */
export type AiStart = { ok: true; day: string } | { ok: false; reason: 'quota' | 'visitor-quota' };

/**
 * What the Worker asks of its store. Deployed, this is one Durable Object
 * (a single copy, so counts are exact); calls to it cross the network.
 * `visitor` is the key from lib/visitor.ts.
 */
export interface DemoStoreApi extends KvStore {
  /** Counts a request against a per-minute limit. False when over it. */
  hit(limit: MinuteLimit, visitor: string): Promise<boolean>;
  /** Counts an action against a visitor's daily limit. False when over it. */
  countToday(action: string, visitor: string, limit: number): Promise<boolean>;
  /**
   * Reserves neurons for a model call before it is made, so simultaneous
   * calls can't overshoot the daily cap together. `countRequest` is true
   * for a request's first call only.
   */
  startAi(visitor: string, neurons: number, countRequest: boolean): Promise<AiStart>;
  /** Corrects a reservation once the real usage is known. */
  settleAi(day: string, difference: number): Promise<void>;
}

/** The part of a Durable Object namespace binding the Worker uses. */
export interface StoreBinding {
  getByName(name: string, options?: { locationHint?: 'weur' }): DemoStoreApi;
}
