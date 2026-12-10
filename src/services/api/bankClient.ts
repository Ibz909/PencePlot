import { z } from 'zod';
import type { BankAccount, BankEvent, BankLink, BankSync } from '../../shared/api/contracts';
import {
  ApiErrorSchema,
  BankAccountsSchema,
  BankEventsSchema,
  BankLinkSchema,
  BankSyncSchema,
} from '../../shared/api/contracts';

/** What went wrong, in terms the interface can explain. */
export type BankErrorKind =
  | 'offline'
  | 'timeout'
  | 'rate-limited'
  | 'expired'
  | 'unavailable'
  | 'limit-reached'
  | 'rejected'
  | 'invalid-response';

const MESSAGES: Record<BankErrorKind, string> = {
  offline: 'The simulated bank isn’t reachable right now. Please try again later.',
  timeout: 'The simulated bank took too long to answer. Please try again.',
  'rate-limited': 'Too many requests. Please wait a minute and try again.',
  expired: 'This connection has expired. Connect again to carry on.',
  unavailable: 'The simulated bank isn’t available on this server.',
  'limit-reached':
    'This connection has had as much simulated activity as it can. Disconnect and connect again.',
  rejected: 'The simulated bank couldn’t accept that request.',
  'invalid-response': 'The server sent a reply the app couldn’t read.',
};

export class BankRequestError extends Error {
  readonly kind: BankErrorKind;
  constructor(kind: BankErrorKind) {
    super(MESSAGES[kind]);
    this.name = 'BankRequestError';
    this.kind = kind;
  }
}

const SimulationSchema = z.object({
  dataset: z.literal('simulated-bank'),
  eventId: z.string(),
  newTransactions: z.number().int(),
});
export type BankSimulation = z.infer<typeof SimulationSchema>;

const DisconnectedSchema = z.object({
  dataset: z.literal('simulated-bank'),
  disconnected: z.literal(true),
});

export interface BankClient {
  connect(): Promise<BankLink>;
  accounts(accessToken: string): Promise<BankAccount[]>;
  sync(accessToken: string, cursor: string | null): Promise<BankSync>;
  /** Repeat the same key only to retry the same action: the server then replays its first answer. */
  simulate(accessToken: string, idempotencyKey: string): Promise<BankSimulation>;
  events(accessToken: string, signal?: AbortSignal): Promise<BankEvent[]>;
  disconnect(accessToken: string): Promise<void>;
}

interface Options {
  /** The API Worker's origin, e.g. http://localhost:8787. */
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * Talks to the API Worker's simulated bank. Every response is checked
 * against the shared contract. The access token goes only in the
 * Authorization header, never in a URL.
 */
export function createBankClient({
  baseUrl,
  fetch: fetchFn = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: Options): BankClient {
  const root = `${baseUrl.replace(/\/+$/, '')}/api/v1/bank`;

  async function request<T>(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    schema: z.ZodType<T>,
    {
      token,
      body,
      headers = {},
      signal,
    }: { token?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal },
  ): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetchFn(`${root}${path}`, {
        method,
        signal: combined,
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new BankRequestError(timeout.aborted ? 'timeout' : 'offline');
    }

    const payload: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw new BankRequestError('invalid-response');
      return parsed.data;
    }
    throw errorFrom(response.status, payload);
  }

  return {
    connect: () => request('POST', '/link', BankLinkSchema, {}),
    accounts: async (token) =>
      (await request('GET', '/accounts', BankAccountsSchema, { token })).accounts,
    sync: (token, cursor) =>
      request('POST', '/transactions/sync', BankSyncSchema, {
        token,
        body: cursor === null ? {} : { cursor },
      }),
    simulate: (token, idempotencyKey) =>
      request('POST', '/sandbox/simulate', SimulationSchema, {
        token,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    events: async (token, signal) =>
      (
        await request('GET', '/events', BankEventsSchema, {
          token,
          ...(signal ? { signal } : {}),
        })
      ).events,
    disconnect: async (token) => {
      await request('DELETE', '/link', DisconnectedSchema, { token });
    },
  };
}

function errorFrom(status: number, body: unknown): BankRequestError {
  const code = ApiErrorSchema.safeParse(body).data?.error.code;
  if (status === 401) return new BankRequestError('expired');
  if (status === 429) return new BankRequestError('rate-limited');
  if (status === 409 && code === 'BANK_LIMIT_REACHED') return new BankRequestError('limit-reached');
  if (status === 503) return new BankRequestError('unavailable');
  if (status >= 400 && status < 500) return new BankRequestError('rejected');
  return new BankRequestError('unavailable');
}
