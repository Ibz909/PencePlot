import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import type { AiLog } from '../lib/logger';
import { visitorKey } from '../lib/visitor';
import { storeFor } from '../store/storeFor';
import { withBudget } from './budget';
import { createMockProvider } from './mockProvider';
import type { AiProvider, AiReply, UnavailableReason } from './provider';
import { AiUnavailableError } from './provider';
import { createWorkersAiProvider } from './workersAiProvider';

const mock = createMockProvider();

/**
 * The provider for this request, inside the day's limits when there is a
 * store to count them, or null when AI is switched off or not set up.
 */
export function selectProvider(
  c: Context<AppEnv>,
  injected: AiProvider | null | undefined,
): AiProvider | null {
  if (!c.var.config.aiEnabled) return null;
  const provider = chooseProvider(c, injected);
  const store = storeFor(c);
  // The development mock costs nothing, so it isn't counted.
  if (!provider || !store || provider === mock) return provider;
  return withBudget(provider, {
    store,
    visitor: visitorKey(c) ?? 'local',
    model: c.var.config.aiModel,
  });
}

/**
 * Which provider answers this request: an injected one (tests), the Workers
 * AI binding when present, the mock in development, otherwise none. The mock
 * is never used in production, so fake output can't be presented as AI.
 */
function chooseProvider(
  c: Context<AppEnv>,
  injected: AiProvider | null | undefined,
): AiProvider | null {
  if (injected !== undefined) return injected;
  if (c.env.AI) return createWorkersAiProvider(c.env.AI, c.var.config.aiModel);
  return c.var.config.environment === 'development' ? mock : null;
}

const MESSAGES: Record<UnavailableReason, string> = {
  'not-configured': 'AI isn’t available on this server.',
  timeout: 'The AI took too long to answer. Please try again.',
  quota: 'The demo’s AI is resting until tomorrow: today’s free allowance has been used.',
  'visitor-quota':
    'Your network has reached today’s limit for demo AI requests. You can ask again tomorrow.',
  'invalid-output': 'The AI’s answer didn’t pass our checks, so it wasn’t used.',
  error: 'The AI couldn’t answer just now. Please try again.',
};

export function unavailable(reason: UnavailableReason): ApiError {
  return new ApiError(503, 'AI_UNAVAILABLE', MESSAGES[reason], undefined, undefined, reason);
}

/** Records what an AI route did, for its log line. */
export function recordAi(
  c: Context<AppEnv>,
  entry: Omit<AiLog, 'inputTokens' | 'outputTokens'>,
  reply?: AiReply,
) {
  c.set('ai', {
    ...entry,
    ...(reply?.usage
      ? { inputTokens: reply.usage.inputTokens, outputTokens: reply.usage.outputTokens }
      : {}),
  });
}

/** Turns a provider failure into a 503, recording it; rethrows anything else. */
export function handleAiFailure(
  c: Context<AppEnv>,
  error: unknown,
  task: string,
  model: string,
  started: number,
): never {
  if (error instanceof AiUnavailableError) {
    recordAi(c, {
      task,
      model,
      outcome: 'unavailable',
      reason: error.reason,
      latencyMs: Date.now() - started,
    });
    throw unavailable(error.reason);
  }
  throw error;
}
