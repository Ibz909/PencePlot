import { describe, expect, it, vi } from 'vitest';
import {
  BankAccountsSchema,
  BankEventsSchema,
  BankLinkSchema,
  BankSyncSchema,
} from '../../src/shared/api/contracts';
import type { BankEvent, BankLink, BankSync } from '../../src/shared/api/contracts';
import type { AppOptions, Bindings } from '../src/env';
import { sha256Hex, signatureHeader } from '../src/lib/hmac';
import { createMemoryKv } from '../src/lib/kv';
import { createWebhookSender } from '../src/services/bank/webhooks';
import type { ErrorJson } from './helpers';
import { ENV, NOW, setup } from './helpers';

const SECRET = ENV.WEBHOOK_SIGNING_SECRET ?? '';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** An app with an inspectable KV store, a settable clock and no waits between webhook attempts. */
function bankApp(options: AppOptions = {}) {
  let time = NOW.getTime();
  const kv = createMemoryKv(() => time);
  const context = setup({
    now: () => new Date(time),
    bankKv: kv,
    webhookDelaysMs: [0, 0],
    ...options,
  });
  const auth = (token: string, extra: Record<string, string> = {}) => ({
    Authorization: `Bearer ${token}`,
    ...extra,
  });

  return {
    ...context,
    kv,
    advance: (ms: number) => {
      time += ms;
    },
    auth,
    connect: async () => {
      const response = await context.call('/api/v1/bank/link', { method: 'POST' });
      expect(response.status).toBe(201);
      return BankLinkSchema.parse(await response.json());
    },
    sync: async (token: string, cursor?: string) => {
      const response = await context.call('/api/v1/bank/transactions/sync', {
        method: 'POST',
        headers: auth(token, JSON_HEADERS),
        body: JSON.stringify(cursor === undefined ? {} : { cursor }),
      });
      return { response, body: await response.json<BankSync & ErrorJson>() };
    },
    simulate: (token: string, key = 'key-00000001') =>
      context.call('/api/v1/bank/sandbox/simulate', {
        method: 'POST',
        headers: auth(token, { 'Idempotency-Key': key }),
      }),
    events: async (token: string) => {
      const response = await context.call('/api/v1/bank/events', { headers: auth(token) });
      return { response, body: await response.json<{ events: BankEvent[] } & ErrorJson>() };
    },
  };
}

describe('simulated bank: connecting', () => {
  it('creates a fictional link with two accounts, valid for 24 hours', async () => {
    const { connect } = bankApp();
    const link: BankLink = await connect();

    expect(link).toMatchObject({
      dataset: 'simulated-bank',
      institution: 'PencePlot Test Bank (simulated)',
      expiresAt: '2026-11-16T12:00:00.000Z',
    });
    expect(link.accessToken).toMatch(/^sim-[A-Za-z0-9_-]{43}$/);
    expect(link.accounts.map((a) => a.type)).toEqual(['current', 'savings']);
  });

  it('gives each link its own token and data', async () => {
    const { connect } = bankApp();
    const [a, b] = [await connect(), await connect()];
    expect(a.accessToken).not.toBe(b.accessToken);
    expect(a.linkId).not.toBe(b.linkId);
  });

  it('stores links under a hash of the token, never the token itself', async () => {
    const { connect, kv } = bankApp();
    const { accessToken } = await connect();
    expect(await kv.get(`bank:link:${accessToken}`)).toBeNull();
    const stored = await kv.get(`bank:link:${await sha256Hex(accessToken)}`);
    expect(stored).not.toBeNull();
    expect(stored).not.toContain(accessToken);
  });

  it('never logs the token', async () => {
    const { connect, call, auth, logs } = bankApp();
    const { accessToken } = await connect();
    await call('/api/v1/bank/accounts', { headers: auth(accessToken) });
    expect(JSON.stringify(logs)).not.toContain(accessToken);
  });
});

describe('simulated bank: access', () => {
  it.each([
    ['no header', {}],
    ['another scheme', { Authorization: 'Basic abc' }],
    ['an unknown token', { Authorization: `Bearer sim-${'a'.repeat(43)}` }],
    ['a malformed token', { Authorization: 'Bearer nope' }],
  ])('refuses %s with 401', async (_name, headers: Record<string, string>) => {
    const { call } = bankApp();
    const response = await call('/api/v1/bank/accounts', { headers });
    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
    expect((await response.json<ErrorJson>()).error.code).toBe('UNAUTHORIZED');
  });

  it('expires links after 24 hours', async () => {
    const { connect, call, auth, advance } = bankApp();
    const { accessToken } = await connect();
    advance(24 * 60 * 60 * 1000 - 1);
    expect((await call('/api/v1/bank/accounts', { headers: auth(accessToken) })).status).toBe(200);
    advance(1);
    expect((await call('/api/v1/bank/accounts', { headers: auth(accessToken) })).status).toBe(401);
  });

  it('deletes the link and its events on disconnect', async () => {
    const { connect, call, auth, simulate, events } = bankApp();
    const { accessToken } = await connect();
    await simulate(accessToken);

    const response = await call('/api/v1/bank/link', {
      method: 'DELETE',
      headers: auth(accessToken),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ dataset: 'simulated-bank', disconnected: true });
    expect((await call('/api/v1/bank/accounts', { headers: auth(accessToken) })).status).toBe(401);
    expect((await events(accessToken)).response.status).toBe(401);
  });

  it('explains when the bank is not set up', async () => {
    const { call } = bankApp();
    const noSecret: Bindings = { ...ENV, WEBHOOK_SIGNING_SECRET: undefined };
    const response = await call('/api/v1/bank/link', { method: 'POST' }, noSecret);
    expect(response.status).toBe(503);
    expect((await response.json<ErrorJson & { error: { reason: string } }>()).error).toMatchObject({
      code: 'BANK_UNAVAILABLE',
      reason: 'not-configured',
    });
  });

  it('refuses the in-memory store in production: BANK_KV is required there', async () => {
    const { call } = bankApp();
    const production: Bindings = { ...ENV, ENVIRONMENT: 'production' };
    expect((await call('/api/v1/bank/link', { method: 'POST' }, production)).status).toBe(503);
    const withKv: Bindings = { ...production, BANK_KV: createMemoryKv() };
    expect((await call('/api/v1/bank/link', { method: 'POST' }, withKv)).status).toBe(201);
  });

  it('lets the site send the bank’s headers across origins', async () => {
    const { call } = bankApp();
    const response = await call('/api/v1/bank/link', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'DELETE',
        'Access-Control-Request-Headers': 'authorization,idempotency-key',
      },
    });
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('DELETE');
    expect(response.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain(
      'idempotency-key',
    );
  });
});

describe('simulated bank: accounts and sync', () => {
  it('lists accounts in the shape the app reads', async () => {
    const { connect, call, auth } = bankApp();
    const link = await connect();
    const response = await call('/api/v1/bank/accounts', { headers: auth(link.accessToken) });
    expect(BankAccountsSchema.parse(await response.json()).accounts).toEqual(link.accounts);
  });

  it('syncs everything first, then only what changed', async () => {
    const { connect, sync, simulate } = bankApp();
    const { accessToken } = await connect();

    const first = await sync(accessToken);
    BankSyncSchema.parse(first.body);
    expect(first.body.added.length).toBeGreaterThan(40);
    expect(first.body.modified).toEqual([]);
    expect(first.body.nextCursor).toBe('c0');

    expect((await sync(accessToken, 'c0')).body).toMatchObject({ added: [], modified: [] });

    const sim = await (
      await simulate(accessToken, 'key-burst-1')
    ).json<{ newTransactions: number }>();
    const second = await sync(accessToken, 'c0');
    expect(second.body.added).toHaveLength(sim.newTransactions);
    expect(second.body.added.filter((t) => t.pending)).toHaveLength(1);
    expect(second.body.nextCursor).toBe('c1');

    await simulate(accessToken, 'key-burst-2');
    const third = await sync(accessToken, 'c1');
    expect(third.body.modified).toHaveLength(1);
    expect(third.body.modified[0]).toMatchObject({
      transactionId: second.body.added.find((t) => t.pending)?.transactionId,
      pending: false,
    });
  });

  it.each(['c9', 'nonsense', 'c-1'])('refuses the cursor %j', async (cursor) => {
    const { connect, sync } = bankApp();
    const { accessToken } = await connect();
    const { response, body } = await sync(accessToken, cursor);
    expect(response.status).toBe(400);
    expect(body.error.code).toBe('BAD_REQUEST');
  });
});

describe('simulated bank: idempotent simulation', () => {
  it('requires an Idempotency-Key', async () => {
    const { connect, call, auth } = bankApp();
    const { accessToken } = await connect();
    for (const headers of [auth(accessToken), auth(accessToken, { 'Idempotency-Key': 'short' })]) {
      const response = await call('/api/v1/bank/sandbox/simulate', { method: 'POST', headers });
      expect(response.status).toBe(400);
    }
  });

  it('replays the first result for a repeated key, without acting twice', async () => {
    const { connect, simulate, sync } = bankApp();
    const { accessToken } = await connect();

    const first = await simulate(accessToken, 'retry-me-123');
    const again = await simulate(accessToken, 'retry-me-123');
    expect(again.status).toBe(200);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(first.headers.get('Idempotent-Replayed')).toBeNull();
    expect(await again.json()).toEqual(await first.json());
    expect((await sync(accessToken, 'c0')).body.nextCursor).toBe('c1');

    await simulate(accessToken, 'a-new-key-456');
    expect((await sync(accessToken, 'c0')).body.nextCursor).toBe('c2');
  });

  it('keeps one connection’s keys apart from another’s', async () => {
    const { connect, simulate } = bankApp();
    const a = await connect();
    const b = await connect();
    const first = await (await simulate(a.accessToken, 'same-key-789')).json<{ eventId: string }>();
    const other = await simulate(b.accessToken, 'same-key-789');
    expect(other.headers.get('Idempotent-Replayed')).toBeNull();
    expect((await other.json<{ eventId: string }>()).eventId).not.toBe(first.eventId);
  });
});

describe('simulated bank: webhooks', () => {
  it('delivers a signed event that the app records once and hands over once', async () => {
    const { connect, simulate, events, logs } = bankApp();
    const link = await connect();
    const sim = await (
      await simulate(link.accessToken)
    ).json<{
      eventId: string;
      newTransactions: number;
    }>();

    const first = await events(link.accessToken);
    expect(BankEventsSchema.parse(first.body).events).toEqual([
      {
        eventId: sim.eventId,
        type: 'TRANSACTIONS_AVAILABLE',
        linkId: link.linkId,
        createdAt: NOW.toISOString(),
        newTransactions: sim.newTransactions,
      },
    ]);
    expect((await events(link.accessToken)).body.events).toEqual([]);
    expect(logs.some((l) => l.path === '/api/v1/webhooks/bank' && l.status === 200)).toBe(true);
  });

  it('retries a failed delivery and records the event once', async () => {
    const transport = vi.fn<(request: Request, env: Bindings) => Promise<Response>>();
    const context = bankApp({ webhookTransport: (request, env) => transport(request, env) });
    let calls = 0;
    transport.mockImplementation(async (request, env) => {
      calls += 1;
      if (calls === 1) return new Response(null, { status: 503 });
      // The second attempt reaches the app but its answer is "lost", so a third is sent.
      const response = await context.app.request(request, undefined, env);
      return calls === 2 ? new Response(null, { status: 500 }) : response;
    });

    const { accessToken } = await context.connect();
    await context.simulate(accessToken);
    expect(calls).toBe(3);
    expect((await context.events(accessToken)).body.events).toHaveLength(1);
  });

  it('gives up after three attempts, and never retries a rejection', async () => {
    const sleep = vi.fn(() => Promise.resolve());
    const event: BankEvent = {
      eventId: 'evt_1',
      type: 'TRANSACTIONS_AVAILABLE',
      linkId: 'link_1',
      createdAt: NOW.toISOString(),
      newTransactions: 2,
    };
    const failing = vi.fn(() => Promise.reject(new Error('network')));
    const send = createWebhookSender({
      secret: SECRET,
      url: 'https://example.test/hook',
      now: () => NOW,
      transport: failing,
      sleep,
    });
    expect(await send(event)).toEqual({ delivered: false, attempts: 3 });
    expect(sleep.mock.calls).toEqual([[1000], [4000]]);

    const rejecting = vi.fn(() => Promise.resolve(new Response(null, { status: 401 })));
    const sendRejected = createWebhookSender({
      secret: SECRET,
      url: 'https://example.test/hook',
      now: () => NOW,
      transport: rejecting,
      sleep,
    });
    expect(await sendRejected(event)).toEqual({ delivered: false, attempts: 1, status: 401 });
  });

  async function postWebhook(
    call: ReturnType<typeof bankApp>['call'],
    body: string,
    signature?: string,
  ) {
    return call('/api/v1/webhooks/bank', {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...(signature ? { 'PencePlot-Signature': signature } : {}) },
      body,
    });
  }

  const eventBody = (linkId: string, eventId = 'evt_forged') =>
    JSON.stringify({
      eventId,
      type: 'TRANSACTIONS_AVAILABLE',
      linkId,
      createdAt: NOW.toISOString(),
      newTransactions: 99,
    });
  const nowSeconds = Math.floor(NOW.getTime() / 1000);

  it('refuses unsigned, wrongly signed and old events, storing nothing', async () => {
    const { connect, call, events } = bankApp();
    const link = await connect();
    const body = eventBody(link.linkId);

    const attempts = [
      await postWebhook(call, body),
      await postWebhook(call, body, await signatureHeader('wrong-secret', nowSeconds, body)),
      await postWebhook(call, body, await signatureHeader(SECRET, nowSeconds - 301, body)),
      await postWebhook(call, `${body} `, await signatureHeader(SECRET, nowSeconds, body)),
    ];
    for (const response of attempts) {
      expect(response.status).toBe(401);
      expect((await response.json<ErrorJson>()).error.code).toBe('UNAUTHORIZED');
    }
    expect((await events(link.accessToken)).body.events).toEqual([]);
  });

  it('acknowledges a replayed event without storing it again', async () => {
    const { connect, call, events } = bankApp();
    const link = await connect();
    const body = eventBody(link.linkId, 'evt_once');
    const signature = await signatureHeader(SECRET, nowSeconds, body);

    expect(await (await postWebhook(call, body, signature)).json()).toEqual({
      received: true,
      duplicate: false,
    });
    expect(await (await postWebhook(call, body, signature)).json()).toEqual({
      received: true,
      duplicate: true,
    });
    expect((await events(link.accessToken)).body.events).toHaveLength(1);
  });

  it('refuses a correctly signed body that is not an event', async () => {
    const { call } = bankApp();
    const body = '{"hello":"world"}';
    const response = await postWebhook(call, body, await signatureHeader(SECRET, nowSeconds, body));
    expect(response.status).toBe(400);
  });
});
