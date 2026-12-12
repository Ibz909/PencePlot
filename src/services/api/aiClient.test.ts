import { describe, expect, it, vi } from 'vitest';
import { AiRequestError, apiBaseUrl, createAiClient } from './aiClient';

const INSIGHTS = {
  dataset: 'synthetic-demo',
  month: '2026-11',
  source: 'ai',
  model: 'mock',
  sentences: ['In November 2026 the demo shows £2,700.00 coming in.'],
  notice: 'AI-generated from fictional data. Not financial advice.',
  fallbackReason: null,
};

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

function clientReturning(response: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(response);
  return { fetch, client: createAiClient({ baseUrl: 'http://api.test/', fetch }) };
}

async function kindOf(promise: Promise<unknown>) {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof AiRequestError ? error.kind : 'other';
  }
}

describe('AI client', () => {
  it('asks for a month without credentials and returns the checked answer', async () => {
    const { client, fetch } = clientReturning(() => json(200, INSIGHTS));
    await expect(client.insights('2026-11')).resolves.toEqual(INSIGHTS);

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/api/v1/ai/insights?month=2026-11');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit' });
  });

  it('posts the text as JSON', async () => {
    const { client, fetch } = clientReturning(() =>
      json(200, { understood: false, draft: null, categorySource: null, model: 'm', notice: 'n' }),
    );
    await client.parseTransaction('coffee £3');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ text: 'coffee £3' }),
    });
  });

  it('refuses a reply that doesn’t match the contract', async () => {
    const { client } = clientReturning(() => json(200, { ...INSIGHTS, sentences: [] }));
    expect(await kindOf(client.insights('2026-11'))).toBe('invalid-response');
  });

  it.each([
    [429, {}, 'rate-limited'],
    [
      503,
      { error: { code: 'AI_UNAVAILABLE', message: 'm', requestId: 'r', reason: 'quota' } },
      'quota',
    ],
    [
      503,
      { error: { code: 'AI_UNAVAILABLE', message: 'm', requestId: 'r', reason: 'visitor-quota' } },
      'visitor-quota',
    ],
    [
      503,
      { error: { code: 'AI_UNAVAILABLE', message: 'm', requestId: 'r', reason: 'timeout' } },
      'timeout',
    ],
    [
      503,
      { error: { code: 'AI_UNAVAILABLE', message: 'm', requestId: 'r', reason: 'invalid-output' } },
      'unavailable',
    ],
    [400, { error: { code: 'VALIDATION_FAILED', message: 'm', requestId: 'r' } }, 'rejected'],
    [500, 'not json', 'unavailable'],
  ])('explains a %i response', async (status, body, kind) => {
    const { client } = clientReturning(() => json(status, body));
    expect(await kindOf(client.parseTransaction('x'))).toBe(kind);
  });

  it('reports an unreachable server', async () => {
    const { client } = clientReturning(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await client.insights('2026-11').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiRequestError);
    expect((error as AiRequestError).message).toBe(
      'The demo AI server isn’t reachable right now. Please try again later.',
    );
  });

  it('gives up after the timeout', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const client = createAiClient({ baseUrl: 'http://api.test', fetch, timeoutMs: 10 });
    expect(await kindOf(client.insights('2026-11'))).toBe('timeout');
  });

  it('passes a caller’s cancellation through rather than reporting it', async () => {
    const controller = new AbortController();
    const fetch = vi.fn<typeof globalThis.fetch>(() => {
      controller.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    const client = createAiClient({ baseUrl: 'http://api.test', fetch });
    await expect(client.insights('2026-11', controller.signal)).rejects.toBeInstanceOf(
      DOMException,
    );
  });
});

describe('AI client: explain', () => {
  const EXPLANATION = { ...INSIGHTS, item: 'unusual:demo-2026-11-shopping' };

  it('asks with only the month and the item’s ID', async () => {
    const { client, fetch } = clientReturning(() => json(200, EXPLANATION));
    await expect(client.explain('2026-11', 'unusual:demo-2026-11-shopping')).resolves.toEqual(
      EXPLANATION,
    );
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(
      'http://api.test/api/v1/ai/explain?month=2026-11&item=unusual%3Ademo-2026-11-shopping',
    );
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit' });
    expect(init).not.toHaveProperty('body');
  });

  it('reports an item the server doesn’t have', async () => {
    const { client } = clientReturning(() =>
      json(404, { error: { code: 'NOT_FOUND', message: 'Not found' } }),
    );
    expect(await kindOf(client.explain('2026-11', 'unusual:x'))).toBe('not-found');
  });
});

describe('AI client: ask', () => {
  const ANSWER = {
    dataset: 'synthetic-demo',
    kind: 'answer',
    source: 'ai',
    model: 'mock',
    sentences: ['You spent £1,133.00.'],
    lookups: [{ tool: 'monthSummary', title: 'November 2026 summary', rows: [] }],
    notice: 'AI-generated from fictional data. Not financial advice.',
    fallbackReason: null,
  };

  it('posts the question, with history only when there is some', async () => {
    const { client, fetch } = clientReturning(() => json(200, ANSWER));
    await expect(client.ask('Spending?', [])).resolves.toEqual(ANSWER);
    const history = [{ question: 'Spending?', answer: 'You spent £1,133.00.' }];
    await client.ask('And October?', history);

    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(init?.body as string) as unknown);
    expect(fetch.mock.calls[0]?.[0]).toBe('http://api.test/api/v1/ai/ask');
    expect(bodies).toEqual([{ question: 'Spending?' }, { question: 'And October?', history }]);
  });

  it('refuses an answer that doesn’t match the contract', async () => {
    const { client } = clientReturning(() => json(200, { ...ANSWER, sentences: [] }));
    expect(await kindOf(client.ask('Spending?', []))).toBe('invalid-response');
  });

  it('waits longer than other routes, since the server makes two model calls', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const client = createAiClient({
      baseUrl: 'http://api.test',
      fetch,
      timeoutMs: 5,
      askTimeoutMs: 40,
    });
    const started = Date.now();
    expect(await kindOf(client.ask('Spending?', []))).toBe('timeout');
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });
});

describe('apiBaseUrl', () => {
  it('uses the configured address, else the local Worker in development, else none', () => {
    expect(apiBaseUrl({ DEV: false, VITE_API_BASE_URL: 'https://api.example.dev' })).toBe(
      'https://api.example.dev',
    );
    expect(apiBaseUrl({ DEV: true })).toBe('http://localhost:8787');
    expect(apiBaseUrl({ DEV: false })).toBeNull();
    expect(apiBaseUrl({ DEV: false, VITE_API_BASE_URL: '  ' })).toBeNull();
  });
});
