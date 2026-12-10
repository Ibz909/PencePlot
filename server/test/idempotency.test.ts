import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { AppEnv } from '../src/env';
import { ApiError, errorBody } from '../src/lib/errors';
import { idempotent } from '../src/lib/idempotency';
import { createMemoryKv } from '../src/lib/kv';

/** A tiny app whose POST body is the request's identity, counting real runs. */
function app() {
  const kv = createMemoryKv();
  let runs = 0;
  const hono = new Hono<AppEnv>()
    .post('/act', async (c) => {
      const body = await c.req.text();
      return idempotent(c, kv, 'caller-1', body, 201, () => {
        runs += 1;
        return Promise.resolve({ run: runs });
      });
    })
    .onError((error, c) =>
      error instanceof ApiError
        ? c.json(errorBody(error.code, error.message, 'test'), error.status)
        : c.json({}, 500),
    );
  const post = (key: string, body: string) =>
    hono.request('/act', { method: 'POST', headers: { 'Idempotency-Key': key }, body });
  return { post, runs: () => runs };
}

describe('Idempotency-Key handling', () => {
  it('runs once per key and replays the first response with its status', async () => {
    const { post, runs } = app();
    const first = await post('key-aaaaaaaa', 'a');
    const second = await post('key-aaaaaaaa', 'a');
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(await second.json()).toEqual({ run: 1 });
    expect(second.headers.get('Idempotent-Replayed')).toBe('true');
    expect(runs()).toBe(1);
  });

  it('refuses the same key for a different request', async () => {
    const { post, runs } = app();
    await post('key-bbbbbbbb', 'a');
    const conflict = await post('key-bbbbbbbb', 'b');
    expect(conflict.status).toBe(409);
    expect((await conflict.json<{ error: { code: string } }>()).error.code).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    expect(runs()).toBe(1);
  });

  it.each(['', 'short', 'has spaces in it', 'x'.repeat(65), 'semi;colon1'])(
    'refuses the key %j',
    async (key) => {
      const { post } = app();
      expect((await post(key, 'a')).status).toBe(400);
    },
  );
});
