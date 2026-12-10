import { describe, expect, it, vi } from 'vitest';
import { BankRequestError, createBankClient } from './bankClient';

const TOKEN = 'sim-test-token';
const ACCOUNT = {
  accountId: 'acc_1',
  name: 'Everyday Current Account',
  type: 'current',
  mask: '3882',
  currency: 'GBP',
  balancePence: 283_902,
  availablePence: 283_902,
};

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

function clientReturning(response: () => Promise<Response>) {
  const fetch = vi.fn<typeof globalThis.fetch>(response);
  return { fetch, client: createBankClient({ baseUrl: 'http://api.test/', fetch }) };
}

async function kindOf(promise: Promise<unknown>) {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error instanceof BankRequestError ? error.kind : 'other';
  }
}

describe('bank client', () => {
  it('sends the token only in the Authorization header, never in the URL', async () => {
    const { client, fetch } = clientReturning(() =>
      json(200, { dataset: 'simulated-bank', accounts: [ACCOUNT] }),
    );
    await expect(client.accounts(TOKEN)).resolves.toEqual([ACCOUNT]);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('http://api.test/api/v1/bank/accounts');
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
  });

  it('syncs from a cursor, or from the start without one', async () => {
    const { client, fetch } = clientReturning(() =>
      json(200, {
        dataset: 'simulated-bank',
        added: [],
        modified: [],
        removed: [],
        nextCursor: 'c1',
      }),
    );
    await client.sync(TOKEN, null);
    await client.sync(TOKEN, 'c0');
    expect(fetch.mock.calls.map(([, init]) => init?.body)).toEqual(['{}', '{"cursor":"c0"}']);
  });

  it('sends the idempotency key it is given', async () => {
    const { client, fetch } = clientReturning(() =>
      json(200, { dataset: 'simulated-bank', eventId: 'evt_1', newTransactions: 3 }),
    );
    await client.simulate(TOKEN, 'key-0001');
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ 'Idempotency-Key': 'key-0001' });
  });

  it('refuses a reply that doesn’t match the contract', async () => {
    const { client } = clientReturning(() =>
      json(200, { dataset: 'simulated-bank', accounts: [{}] }),
    );
    expect(await kindOf(client.accounts(TOKEN))).toBe('invalid-response');
  });

  const apiError = (code: string) => ({ error: { code, message: 'm', requestId: 'r' } });

  it.each([
    [401, 'expired', apiError('UNAUTHORIZED')],
    [409, 'limit-reached', apiError('BANK_LIMIT_REACHED')],
    [409, 'rejected', apiError('IDEMPOTENCY_CONFLICT')],
    [429, 'rate-limited', {}],
    [503, 'unavailable', apiError('BANK_UNAVAILABLE')],
    [400, 'rejected', {}],
    [500, 'unavailable', {}],
  ])('explains a %i reply as %s', async (status, kind, body) => {
    const { client } = clientReturning(() => json(status, body));
    expect(await kindOf(client.events(TOKEN))).toBe(kind);
  });

  it('tells being offline from a slow server', async () => {
    const offline = clientReturning(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await kindOf(offline.client.connect())).toBe('offline');

    const fetch = vi.fn<typeof globalThis.fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const slow = createBankClient({ baseUrl: 'http://api.test', fetch, timeoutMs: 10 });
    expect(await kindOf(slow.connect())).toBe('timeout');
  });
});
