import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from './errors';
import { sha256Hex } from './hmac';
import type { KvStore } from './kv';
import { getJson } from './kv';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

interface Saved {
  fingerprint: string;
  body: unknown;
}

/**
 * Runs `work` once per Idempotency-Key. A retry with the same key (say,
 * after a dropped connection) gets the first response again, marked
 * `Idempotent-Replayed: true`, instead of doing the work twice. The same
 * key with a different request is refused. Keys are scoped to the caller
 * (`scope`), so one client can't replay another's response.
 *
 * Two identical requests arriving at the same moment could both run: KV
 * has no locks. That is acceptable for a demo and noted in the docs.
 */
export async function idempotent<T, S extends 200 | 201>(
  c: Context<AppEnv>,
  kv: KvStore,
  scope: string,
  fingerprintSource: string,
  status: S,
  work: () => Promise<T>,
) {
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (!key || !KEY.test(key)) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      'Send an Idempotency-Key header of 8 to 64 letters, digits, hyphens or underscores.',
    );
  }
  const storeKey = `bank:idem:${await sha256Hex(`${scope}\n${key}`)}`;
  const fingerprint = await sha256Hex(fingerprintSource);

  const saved = await getJson<Saved>(kv, storeKey);
  if (saved) {
    if (saved.fingerprint !== fingerprint) {
      throw new ApiError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'That Idempotency-Key was already used for a different request.',
      );
    }
    c.header('Idempotent-Replayed', 'true');
    return c.json(saved.body as T, status);
  }

  const body = await work();
  await kv.put(storeKey, JSON.stringify({ fingerprint, body } satisfies Saved), {
    expirationTtl: IDEMPOTENCY_TTL_SECONDS,
  });
  return c.json(body, status);
}
