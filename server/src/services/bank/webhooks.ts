import type { BankEvent } from '../../../../src/shared/api/contracts';
import { SIGNATURE_HEADER, signatureHeader } from '../../lib/hmac';
import type { KvStore } from '../../lib/kv';
import { getJson } from '../../lib/kv';

// ---------------------------------------------------------------- sending (the bank's side)

/** Waits before the 2nd and 3rd attempts: 3 attempts in all. */
export const RETRY_DELAYS_MS = [1000, 4000] as const;

export interface DeliveryResult {
  delivered: boolean;
  attempts: number;
  /** The last response's status, if there was one. */
  status?: number;
}

const retryable = (status: number) => status >= 500 || status === 429 || status === 408;

/**
 * Sends one event, signed, retrying failures that might pass next time
 * (network errors, 5xx, 429, 408) after a growing wait. Other 4xx answers
 * mean the receiver rejected it, so trying again would not help. Every
 * attempt is signed afresh, so its timestamp is current.
 */
export function createWebhookSender({
  secret,
  url,
  now,
  transport,
  delaysMs = RETRY_DELAYS_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  secret: string;
  url: string;
  now: () => Date;
  transport: (request: Request) => Promise<Response>;
  delaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}) {
  return async (event: BankEvent): Promise<DeliveryResult> => {
    const body = JSON.stringify(event);
    let status: number | undefined;
    for (let attempt = 1; attempt <= delaysMs.length + 1; attempt += 1) {
      if (attempt > 1) await sleep(delaysMs[attempt - 2] ?? 0);
      const timestamp = Math.floor(now().getTime() / 1000);
      try {
        const response = await transport(
          new Request(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [SIGNATURE_HEADER]: await signatureHeader(secret, timestamp, body),
            },
            body,
          }),
        );
        status = response.status;
        if (response.ok) return { delivered: true, attempts: attempt, status };
        if (!retryable(response.status)) return { delivered: false, attempts: attempt, status };
      } catch {
        status = undefined;
      }
    }
    return { delivered: false, attempts: delaysMs.length + 1, ...(status ? { status } : {}) };
  };
}

// ---------------------------------------------------------------- receiving (the app's side)

/** Event IDs and pending events are kept this long at most. */
export const EVENT_TTL_SECONDS = 24 * 60 * 60;
/** Pending events kept per link; older ones are dropped (a sync catches up anyway). */
export const MAX_PENDING_EVENTS = 20;

const seenKey = (eventId: string) => `bank:seen:${eventId}`;
const pendingKey = (linkId: string) => `bank:pending:${linkId}`;

/**
 * Records a verified event once. A repeat of an ID already seen (a retry
 * whose first delivery did arrive, or a replay) is acknowledged but not
 * stored again.
 */
export async function recordEvent(kv: KvStore, event: BankEvent): Promise<'new' | 'duplicate'> {
  if ((await kv.get(seenKey(event.eventId))) !== null) return 'duplicate';
  await kv.put(seenKey(event.eventId), '1', { expirationTtl: EVENT_TTL_SECONDS });
  const pending = (await getJson<BankEvent[]>(kv, pendingKey(event.linkId))) ?? [];
  await kv.put(
    pendingKey(event.linkId),
    JSON.stringify([...pending, event].slice(-MAX_PENDING_EVENTS)),
    { expirationTtl: EVENT_TTL_SECONDS },
  );
  return 'new';
}

/** A link's pending events, deleted as they are handed over. */
export async function takePendingEvents(kv: KvStore, linkId: string): Promise<BankEvent[]> {
  const events = (await getJson<BankEvent[]>(kv, pendingKey(linkId))) ?? [];
  if (events.length > 0) await kv.delete(pendingKey(linkId));
  return events;
}

export async function deletePendingEvents(kv: KvStore, linkId: string): Promise<void> {
  await kv.delete(pendingKey(linkId));
}
