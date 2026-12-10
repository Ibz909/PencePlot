import type { BankEvent } from '../../../../src/shared/api/contracts';
import { sha256Hex } from '../../lib/hmac';
import type { KvStore } from '../../lib/kv';
import { getJson } from '../../lib/kv';
import type { BankingProvider, SimulatesActivity } from './provider';
import type { LinkState } from './simulatedBank';
import {
  accountsOf,
  batchOf,
  changesSince,
  INSTITUTION,
  newLink,
  simulateActivity,
} from './simulatedBank';

/** Access tokens: "sim-" and 43 base64url characters (32 random bytes). */
export const ACCESS_TOKEN = /^sim-[A-Za-z0-9_-]{43}$/;

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `sim-${base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

/**
 * Links are stored under a SHA-256 hash of their access token, so the store
 * never holds a token that could be used. Each key expires with its link.
 */
const linkKey = async (accessToken: string) => `bank:link:${await sha256Hex(accessToken)}`;

/**
 * The simulated bank, keeping each link in KV. `notify` is how it sends
 * webhooks: the bank only knows that it calls it, not how delivery works.
 */
export function createSimulatedBank({
  kv,
  now,
  notify,
}: {
  kv: KvStore;
  now: () => Date;
  notify: (event: BankEvent) => Promise<unknown>;
}): BankingProvider & SimulatesActivity {
  const load = async (accessToken: string) => {
    if (!ACCESS_TOKEN.test(accessToken)) return null;
    const state = await getJson<LinkState>(kv, await linkKey(accessToken));
    if (state?.version !== 1) return null;
    // KV deletes expired keys itself; this also covers the moments before it does.
    return Date.parse(state.expiresAt) > now().getTime() ? state : null;
  };

  const save = async (accessToken: string, state: LinkState) => {
    await kv.put(await linkKey(accessToken), JSON.stringify(state), {
      expiration: Math.floor(Date.parse(state.expiresAt) / 1000),
    });
  };

  return {
    institution: INSTITUTION,

    async connect() {
      const accessToken = randomToken();
      const [seed = 0] = crypto.getRandomValues(new Uint32Array(1));
      const state = newLink(seed, `link_${crypto.randomUUID()}`, now());
      await save(accessToken, state);
      return { accessToken, linkId: state.linkId, expiresAt: state.expiresAt };
    },

    async accounts(accessToken) {
      const state = await load(accessToken);
      return state ? accountsOf(state) : null;
    },

    async sync(accessToken, cursor) {
      const state = await load(accessToken);
      if (!state) return { ok: false, problem: 'unknown-link' };
      const since = cursor === null ? null : batchOf(cursor, state);
      if (cursor !== null && since === null) return { ok: false, problem: 'invalid-cursor' };
      return { ok: true, changes: changesSince(state, since) };
    },

    async simulate(accessToken) {
      const state = await load(accessToken);
      if (!state) return { ok: false, problem: 'unknown-link' };
      const time = now();
      const result = simulateActivity(state, time);
      if (!result) return { ok: false, problem: 'limit-reached' };
      await save(accessToken, result.state);

      const event: BankEvent = {
        eventId: `evt_${crypto.randomUUID()}`,
        type: 'TRANSACTIONS_AVAILABLE',
        linkId: state.linkId,
        createdAt: time.toISOString(),
        newTransactions: result.added,
      };
      await notify(event);
      return { ok: true, event };
    },

    async disconnect(accessToken) {
      const state = await load(accessToken);
      if (!state) return false;
      await kv.delete(await linkKey(accessToken));
      return true;
    },
  };
}

/** The link ID for a token, so the app side can find that link's webhook events. */
export async function linkIdFor(
  kv: KvStore,
  accessToken: string,
  now: Date,
): Promise<string | null> {
  if (!ACCESS_TOKEN.test(accessToken)) return null;
  const state = await getJson<LinkState>(kv, await linkKey(accessToken));
  return state && Date.parse(state.expiresAt) > now.getTime() ? state.linkId : null;
}
