import type { z } from 'zod';
import type {
  AskAnswer,
  AskTurn,
  DemoExplanation,
  DemoInsights,
  ParsedTransaction,
} from '../../shared/api/contracts';
import {
  ApiErrorSchema,
  ASK_TIMEOUT_MS,
  AskAnswerSchema,
  DemoExplanationSchema,
  DemoInsightsSchema,
  ParsedTransactionSchema,
} from '../../shared/api/contracts';
import type { MonthKey } from '../../utils/dates';

/** What went wrong, in terms the interface can explain. */
export type AiErrorKind =
  | 'offline'
  | 'timeout'
  | 'rate-limited'
  | 'quota'
  | 'visitor-quota'
  | 'unavailable'
  | 'rejected'
  | 'not-found'
  | 'invalid-response';

const MESSAGES: Record<AiErrorKind, string> = {
  offline: 'The demo AI server isn’t reachable right now. Please try again later.',
  timeout: 'The AI took too long to answer. Please try again.',
  'rate-limited': 'Too many AI requests. Please wait a minute and try again.',
  quota: 'The demo’s AI is resting until tomorrow: today’s free allowance has been used.',
  'visitor-quota':
    'Your network has reached today’s limit for demo AI requests. You can ask again tomorrow.',
  unavailable: 'The AI couldn’t answer this time. Please try again.',
  rejected: 'The server couldn’t accept that. Please check what you typed.',
  'not-found': 'That isn’t in the original demo data, so the server can’t explain it.',
  'invalid-response': 'The server sent a reply the app couldn’t read.',
};

export class AiRequestError extends Error {
  readonly kind: AiErrorKind;
  constructor(kind: AiErrorKind, message: string = MESSAGES[kind]) {
    super(message);
    this.name = 'AiRequestError';
    this.kind = kind;
  }
}

export interface AiClient {
  insights(month: MonthKey, signal?: AbortSignal): Promise<DemoInsights>;
  /** Why a "Worth a look" item stands out. Sends only the month and the item's ID. */
  explain(month: MonthKey, itemId: string, signal?: AbortSignal): Promise<DemoExplanation>;
  parseTransaction(text: string, signal?: AbortSignal): Promise<ParsedTransaction>;
  ask(question: string, history: readonly AskTurn[], signal?: AbortSignal): Promise<AskAnswer>;
}

interface Options {
  /** The API Worker's origin, e.g. http://localhost:8787. */
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  askTimeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 25_000;

/**
 * Talks to the API Worker's demo AI routes. Every response is checked
 * against the shared contract; anything else is an error, never shown.
 * Only demo-mode text and month keys are ever sent.
 */
export function createAiClient({
  baseUrl,
  fetch: fetchFn = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  askTimeoutMs = ASK_TIMEOUT_MS,
}: Options): AiClient {
  const root = `${baseUrl.replace(/\/+$/, '')}/api/v1/ai`;

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    body: unknown,
    signal: AbortSignal | undefined,
    limitMs = timeoutMs,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(limitMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetchFn(`${root}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        signal: combined,
        // Nothing to send but the request itself: no cookies or credentials.
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new AiRequestError(timeout.aborted ? 'timeout' : 'offline');
    }

    const payload: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw new AiRequestError('invalid-response');
      return parsed.data;
    }
    throw errorFrom(response.status, payload);
  }

  return {
    insights: (month, signal) =>
      request(
        `/insights?month=${encodeURIComponent(month)}`,
        DemoInsightsSchema,
        undefined,
        signal,
      ),
    explain: (month, itemId, signal) =>
      request(
        `/explain?${new URLSearchParams({ month, item: itemId }).toString()}`,
        DemoExplanationSchema,
        undefined,
        signal,
      ),
    parseTransaction: (text, signal) =>
      request('/parse-transaction', ParsedTransactionSchema, { text }, signal),
    ask: (question, history, signal) =>
      request(
        '/ask',
        AskAnswerSchema,
        history.length > 0 ? { question, history } : { question },
        signal,
        askTimeoutMs,
      ),
  };
}

function errorFrom(status: number, body: unknown): AiRequestError {
  const error = ApiErrorSchema.safeParse(body);
  const reason = error.success ? error.data.error.reason : undefined;
  if (status === 429) return new AiRequestError('rate-limited');
  if (status === 503) {
    if (reason === 'quota' || reason === 'visitor-quota') return new AiRequestError(reason);
    if (reason === 'timeout') return new AiRequestError('timeout');
    return new AiRequestError('unavailable');
  }
  if (status === 404) return new AiRequestError('not-found');
  if (status >= 400 && status < 500) return new AiRequestError('rejected');
  return new AiRequestError('unavailable');
}

/**
 * Where the API Worker is: VITE_API_BASE_URL when a build sets it (a public
 * address, never a secret), otherwise the local Worker during development.
 * A production build without it has no AI features.
 */
export function apiBaseUrl(env: { DEV: boolean; VITE_API_BASE_URL?: string }): string | null {
  const configured = env.VITE_API_BASE_URL?.trim();
  if (configured) return configured;
  return env.DEV ? 'http://localhost:8787' : null;
}
