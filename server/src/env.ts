import { z } from 'zod';
import type { AiModelId } from './ai/models';
import { DEFAULT_AI_MODEL, isAiModelId } from './ai/models';
import type { AiProvider } from './ai/provider';
import type { AiBinding } from './ai/workersAiProvider';
import type { KvStore } from './lib/kv';
import type { AiLog, Logger } from './lib/logger';

/**
 * The shape of Cloudflare's Rate Limiting binding, so the binding can be
 * passed in as it is. Locally an in-memory limiter with the same shape is used.
 */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** What Cloudflare passes to the Worker: plain-text vars and (later) bindings. */
export interface Bindings {
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  /** Optional. Used only once it is confirmed to be free on the Workers Free plan. */
  RATE_LIMITER?: RateLimiter;
  /** As RATE_LIMITER, for the stricter limit on AI routes. */
  AI_RATE_LIMITER?: RateLimiter;
  /** The Workers AI binding: present only with `npm run worker:dev:ai` (or once deployed). */
  AI?: AiBinding;
  /** Which shortlisted model to use; defaults to gpt-oss-120b (see docs/AI_EVALUATION.md). */
  AI_MODEL?: string;
  /**
   * KV for the simulated bank: links, idempotency records and webhook events,
   * all with a TTL. Locally an in-memory store is used when it's absent.
   */
  BANK_KV?: KvStore;
  /** Signs and verifies the simulated bank's webhooks. A Worker secret; locally in .dev.vars. */
  WEBHOOK_SIGNING_SECRET?: string;
}

const origin = z
  .string()
  .trim()
  .refine((value) => {
    try {
      const url = new URL(value);
      // An origin only: scheme, host and port, with nothing after them.
      const isOrigin = url.origin === value;
      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      return isOrigin && (url.protocol === 'https:' || (isLocal && url.protocol === 'http:'));
    } catch {
      return false;
    }
  }, 'Each allowed origin must be https://host, or http://localhost:port');

export const configSchema = z.object({
  environment: z.enum(['development', 'production']),
  allowedOrigins: z.array(origin).min(1),
  aiModel: z.string().refine(isAiModelId, 'AI_MODEL must be one of the shortlisted models'),
});

export type Config = z.infer<typeof configSchema> & { aiModel: AiModelId };

export type ConfigResult = { ok: true; config: Config } | { ok: false; problem: string };

/** Validates the Worker's vars. Pure, so it is easy to test. */
export function parseConfig(bindings: Bindings): ConfigResult {
  const result = configSchema.safeParse({
    environment: bindings.ENVIRONMENT,
    allowedOrigins: (bindings.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    aiModel: bindings.AI_MODEL ?? DEFAULT_AI_MODEL,
  });
  return result.success
    ? { ok: true, config: result.data }
    : { ok: false, problem: result.error.issues.map((issue) => issue.message).join('; ') };
}

/** Values every handler can read from the request context. */
export interface Variables {
  requestId: string;
  config: Config;
  /** Set by AI routes, for the request's log line. */
  ai?: AiLog;
}

export interface AppEnv {
  Bindings: Bindings;
  Variables: Variables;
}

/** Things tests (and a future deployment) can replace. */
export interface AppOptions {
  now?: () => Date;
  logger?: Logger;
  /** Used when no RATE_LIMITER binding is present. */
  rateLimiter?: RateLimiter;
  /** Used when no AI_RATE_LIMITER binding is present. */
  aiRateLimiter?: RateLimiter;
  /**
   * Overrides provider selection (tests). `null` means no AI is available.
   * Otherwise: the binding if present, the mock in development, else none.
   */
  aiProvider?: AiProvider | null;
  /** Used when no BANK_KV binding is present, in development only. */
  bankKv?: KvStore;
  /**
   * How the simulated bank's webhooks reach the receiver. Defaults to the
   * app's own fetch, in memory (a Worker can't request its own address).
   */
  webhookTransport?: (request: Request, env: Bindings) => Promise<Response>;
  /** Waits between webhook attempts (tests pass zeros). */
  webhookDelaysMs?: readonly number[];
}
