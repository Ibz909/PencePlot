import { describe, expect, it, vi } from 'vitest';
import { BankLinkSchema } from '../../src/shared/api/contracts';
import { neuronEstimate, withBudget } from '../src/ai/budget';
import { createMockProvider } from '../src/ai/mockProvider';
import { DEFAULT_AI_MODEL, neuronsFor } from '../src/ai/models';
import type { AiProvider } from '../src/ai/provider';
import { AiUnavailableError } from '../src/ai/provider';
import {
  DAILY_NEURON_CAP,
  RATE_LIMIT_PER_MINUTE,
  VISITOR_AI_REQUESTS_PER_DAY,
  VISITOR_BANK_LINKS_PER_DAY,
} from '../src/limits';
import type { ErrorJson } from './helpers';
import { NOW, setupProduction, testStore } from './helpers';

const DAY = '2026-11-15';
const USAGE = { inputTokens: 500, outputTokens: 100 };

/** The mock's sensible replies, reporting usage as Workers AI does. */
function meteredProvider() {
  const mock = createMockProvider();
  const generate = vi.fn<AiProvider['generate']>(async (request) => ({
    ...(await mock.generate(request)),
    usage: USAGE,
  }));
  return { name: 'metered', generate };
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const errorOf = async (response: Response) =>
  (await response.json<ErrorJson & { error: { reason?: string } }>()).error;

describe('production settings', () => {
  it('refuses to serve without the store', async () => {
    const { call } = setupProduction();
    const response = await call('/api/v1/health', {}, { bindings: { STORE: undefined } });
    expect(response.status).toBe(500);
    expect((await errorOf(response)).code).toBe('CONFIG_INVALID');
  });

  it('never uses the mock', async () => {
    const { call } = setupProduction();
    const response = await call('/api/v1/ai/parse-transaction', post({ text: 'coffee £3.40' }));
    expect(response.status).toBe(503);
    expect((await errorOf(response)).reason).toBe('not-configured');
  });

  it('stops every model call when AI is switched off, and still answers from the figures', async () => {
    const provider = meteredProvider();
    const { call } = setupProduction({ aiProvider: provider });
    const off = { bindings: { AI_ENABLED: 'false' } };
    // Even an AI answer already saved today isn't shown.
    expect(await (await call('/api/v1/ai/insights')).json()).toMatchObject({ source: 'ai' });
    provider.generate.mockClear();

    expect(await (await call('/api/v1/ai/insights', {}, off)).json()).toMatchObject({
      source: 'fallback',
      fallbackReason: 'not-configured',
    });
    expect((await call('/api/v1/ai/ask', post({ question: 'Any budgets?' }), off)).status).toBe(
      503,
    );
    expect(provider.generate).not.toHaveBeenCalled();
  });

  it('refuses an off switch it doesn’t understand', async () => {
    const { call } = setupProduction();
    const response = await call('/api/v1/health', {}, { bindings: { AI_ENABLED: 'off' } });
    expect(response.status).toBe(500);
  });
});

describe('the origin check', () => {
  it.each([null, 'https://evil.example', 'http://localhost:5173', 'null'])(
    'refuses AI and bank requests from %s',
    async (origin) => {
      const provider = meteredProvider();
      const { call } = setupProduction({ aiProvider: provider });
      for (const response of [
        await call('/api/v1/ai/insights', {}, { origin }),
        await call('/api/v1/ai/ask', post({ question: 'How much on food?' }), { origin }),
        await call('/api/v1/bank/link', { method: 'POST' }, { origin }),
      ]) {
        expect(response.status).toBe(403);
        expect((await errorOf(response)).code).toBe('FORBIDDEN');
      }
      expect(provider.generate).not.toHaveBeenCalled();
    },
  );

  it('leaves the health check and API description open', async () => {
    const { call } = setupProduction();
    for (const path of ['/api/v1/health', '/api/v1/openapi.json']) {
      expect((await call(path, {}, { origin: null })).status).toBe(200);
    }
  });
});

describe('limits kept by the store', () => {
  it('limits each visitor’s requests a minute', async () => {
    const { call } = setupProduction();
    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) {
      expect((await call('/api/v1/health')).status).toBe(200);
    }
    expect((await call('/api/v1/health')).status).toBe(429);
    expect((await call('/api/v1/health', {}, { ip: '198.51.100.1' })).status).toBe(200);
  });

  it('rests when the day’s allowance is used: summaries fall back, Ask explains', async () => {
    const provider = meteredProvider();
    const { call, store } = setupProduction({ aiProvider: provider });
    await store.startAi('someone else', DAILY_NEURON_CAP, true);

    expect(await (await call('/api/v1/ai/insights')).json()).toMatchObject({
      source: 'fallback',
      fallbackReason: 'quota',
    });
    const ask = await call('/api/v1/ai/ask', post({ question: 'How much on food?' }));
    expect(ask.status).toBe(503);
    expect(await errorOf(ask)).toMatchObject({
      reason: 'quota',
      message: 'The demo’s AI is resting until tomorrow: today’s free allowance has been used.',
    });
    expect(provider.generate).not.toHaveBeenCalled();
  });

  it('stops one visitor for the day without stopping others', async () => {
    const { call, store } = setupProduction({ aiProvider: meteredProvider() });
    for (let i = 0; i < VISITOR_AI_REQUESTS_PER_DAY; i++)
      await store.startAi('203.0.113.9', 1, true);

    const question = post({ question: 'How much did I spend on food this month?' });
    const response = await call('/api/v1/ai/ask', question);
    expect(response.status).toBe(503);
    expect((await errorOf(response)).reason).toBe('visitor-quota');
    expect((await call('/api/v1/ai/ask', question, { ip: '198.51.100.1' })).status).toBe(200);
  });

  it('limits new bank connections a day', async () => {
    const { call } = setupProduction();
    for (let i = 0; i < VISITOR_BANK_LINKS_PER_DAY; i++) {
      expect((await call('/api/v1/bank/link', { method: 'POST' })).status).toBe(201);
    }
    const refused = await call('/api/v1/bank/link', { method: 'POST' });
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).code).toBe('RATE_LIMITED');
  });
});

describe('the budget around each model call', () => {
  const request = {
    task: 'insights' as const,
    messages: [{ role: 'user' as const, content: 'x'.repeat(3000) }],
    jsonSchema: {},
    maxOutputTokens: 600,
    input: null,
  };
  const used = (sql: ReturnType<typeof testStore>['sql']) =>
    Number(sql.exec('SELECT used FROM daily_neurons WHERE day = ?', DAY).toArray()[0]?.used);

  it('ends up counting exactly what was reported', async () => {
    const { store, sql } = testStore();
    const budget = { store, visitor: 'v', model: DEFAULT_AI_MODEL };
    const provider = withBudget(
      { name: 'p', generate: () => Promise.resolve({ text: '', model: 'm', usage: USAGE }) },
      budget,
    );
    await provider.generate(request);
    await provider.generate(request);
    expect(used(sql)).toBeCloseTo(2 * neuronsFor(DEFAULT_AI_MODEL, 500, 100), 6);
    const visits = sql.exec('SELECT count FROM daily_counts').toArray();
    expect(visits).toEqual([expect.objectContaining({ count: 1 })]);
  });

  it('keeps the whole reservation when a call fails or reports nothing', async () => {
    const { store, sql } = testStore();
    const budget = { store, visitor: 'v', model: DEFAULT_AI_MODEL };
    const estimate = neuronEstimate(DEFAULT_AI_MODEL, request);
    const failing: AiProvider = {
      name: 'p',
      generate: () => Promise.reject(new AiUnavailableError('timeout')),
    };
    await expect(withBudget(failing, budget).generate(request)).rejects.toThrow('timeout');
    expect(used(sql)).toBeCloseTo(estimate, 6);
    await withBudget(
      { name: 'p', generate: () => Promise.resolve({ text: '', model: 'm' }) },
      budget,
    ).generate(request);
    expect(used(sql)).toBeCloseTo(2 * estimate, 6);
  });
});

describe('answers saved for the day', () => {
  it('asks the model once per month, whoever asks', async () => {
    const provider = meteredProvider();
    const { call, logs } = setupProduction({ aiProvider: provider });
    const first = await (await call('/api/v1/ai/insights?month=2026-10')).json();
    const second = await (
      await call('/api/v1/ai/insights?month=2026-10', {}, { ip: '198.51.100.1' })
    ).json();

    expect(first).toMatchObject({ source: 'ai' });
    expect(second).toEqual(first);
    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(logs.map((l) => l.ai?.outcome)).toEqual(['ok', 'saved']);
    await call('/api/v1/ai/insights?month=2026-09');
    expect(provider.generate).toHaveBeenCalledTimes(2);
  });

  it('tries again after a fallback, rather than keeping it', async () => {
    const provider = meteredProvider();
    provider.generate.mockRejectedValueOnce(new AiUnavailableError('timeout'));
    const { call } = setupProduction({ aiProvider: provider });
    expect(await (await call('/api/v1/ai/insights')).json()).toMatchObject({ source: 'fallback' });
    expect(await (await call('/api/v1/ai/insights')).json()).toMatchObject({ source: 'ai' });
  });

  it('never stores what a visitor typed', async () => {
    const { call, sql } = setupProduction({ aiProvider: meteredProvider() });
    await call('/api/v1/ai/ask', post({ question: 'How much did I spend on food this month?' }));
    await call('/api/v1/ai/parse-transaction', post({ text: 'coffee at Pret £3.40' }));
    expect(sql.exec('SELECT * FROM entries').toArray()).toEqual([]);
  });
});

describe('the simulated bank on the store', () => {
  it('connects, simulates, receives its own webhook and deletes everything', async () => {
    const { call, sql } = setupProduction({ webhookDelaysMs: [0, 0] });
    const link = BankLinkSchema.parse(
      await (await call('/api/v1/bank/link', { method: 'POST' })).json(),
    );
    const auth = { Authorization: `Bearer ${link.accessToken}` };
    const simulated = await call('/api/v1/bank/sandbox/simulate', {
      method: 'POST',
      headers: { ...auth, 'Idempotency-Key': 'key-00000001' },
    });
    expect(simulated.status).toBe(200);
    const { events } = await (
      await call('/api/v1/bank/events', { headers: auth })
    ).json<{ events: unknown[] }>();
    expect(events).toHaveLength(1);

    const stored = JSON.stringify(sql.exec('SELECT * FROM entries').toArray());
    expect(stored).not.toContain(link.accessToken);
    const ends = sql.exec('SELECT expires_at FROM entries').toArray();
    const limit = NOW.getTime() + 24 * 60 * 60 * 1000;
    expect(ends.every((r) => Number(r.expires_at) > 0 && Number(r.expires_at) <= limit)).toBe(true);
    expect((await call('/api/v1/bank/link', { method: 'DELETE', headers: auth })).status).toBe(200);
    expect((await call('/api/v1/bank/accounts', { headers: auth })).status).toBe(401);
  });
});
