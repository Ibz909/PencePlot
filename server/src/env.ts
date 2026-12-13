import { z } from 'zod';
import type { AiModelId } from './ai/models';
import { DEFAULT_AI_MODEL, isAiModelId } from './ai/models';
import type { AiProvider } from './ai/provider';
import type { AiBinding } from './ai/workersAiProvider';
import type { KvStore } from './lib/kv';
import type { AiLog, Logger } from './lib/logger';
import type { StoreBinding } from './store/types';

/** A per-minute limit held in memory: development without the store, and tests. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** What Cloudflare passes to the Worker: plain-text vars, bindings and one secret. */
export interface Bindings {
  ENVIRONMENT?: string;
  ALLOWED_ORIGINS?: string;
  /**
   * The Durable Object behind every limit, the saved answers and the
   * simulated bank. Required in production; without it, development falls
   * back to memory.
   */
  STORE?: StoreBinding;
  /** The Workers AI binding: present only with `npm run worker:dev:ai` (or once deployed). */
  AI?: AiBinding;
  /** Which shortlisted model to use; defaults to gpt-oss-120b (see docs/AI_EVALUATION.md). */
  AI_MODEL?: string;
  /** The off switch: "false" stops every model call. The rest keeps working. */
  AI_ENABLED?: string;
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
  aiEnabled: z.enum(['true', 'false']).transform((value) => value === 'true'),
  aiModel: z.string().refine(isAiModelId, 'AI_MODEL must be one of the shortlisted models'),
});

export type Config = z.infer<typeof configSchema> & { aiModel: AiModelId };

export type ConfigResult = { ok: true; config: Config } | { ok: false; problem: string };

/** Validates the Worker's vars. Pure, so it is easy to test. */
export function parseConfig(bindings: Bindings): ConfigResult {
  // Without it every limit would be per isolate, and the daily cap gone.
  if (bindings.ENVIRONMENT === 'production' && !bindings.STORE) {
    return { ok: false, problem: 'Production needs the STORE binding' };
  }
  const result = configSchema.safeParse({
    environment: bindings.ENVIRONMENT,
    allowedOrigins: (bindings.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    aiEnabled: bindings.AI_ENABLED ?? 'true',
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
  /** Makes each request's ID. The warm-up replaces it: random values aren't allowed while a Worker starts. */
  newRequestId?: () => string;
  /** Used when no STORE binding is present (development only). */
  rateLimiter?: RateLimiter;
  /** As rateLimiter, for the stricter limit on AI routes. */
  aiRateLimiter?: RateLimiter;
  /**
   * Overrides provider selection (tests). `null` means no AI is available.
   * Otherwise: the binding if present, the mock in development, else none.
   */
  aiProvider?: AiProvider | null;
  /** Holds bank data and saved answers when no STORE binding is present (development only). */
  memoryKv?: KvStore;
  /**
   * How the simulated bank's webhooks reach the receiver. Defaults to the
   * app's own fetch, in memory (a Worker can't request its own address).
   */
  webhookTransport?: (request: Request, env: Bindings) => Promise<Response>;
  /** Waits between webhook attempts (tests pass zeros). */
  webhookDelaysMs?: readonly number[];
}
