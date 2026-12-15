import { defineMiddleware } from 'hono/handler';
import type { AppEnv, RateLimiter } from '../env';
import { ApiError } from '../lib/errors';
import { visitorKey } from '../lib/visitor';
import { RATE_LIMIT_WINDOW_SECONDS } from '../limits';
import { storeFor } from '../store/storeFor';
import type { MinuteLimit } from '../store/types';

/**
 * Limits requests per visitor per minute. The IP address is only counted,
 * in memory, and never logged. The store counts when there is one, else
 * the fallback limiter. CORS preflights are not counted, nor, in
 * production, are the Worker's own webhooks to itself: they have no
 * address, so every visitor's would share one count.
 */
export function rateLimit(
  limit: MinuteLimit,
  fallback: RateLimiter,
  message = 'Too many requests. Please wait a minute and try again.',
) {
  return defineMiddleware<AppEnv>(async (c, next) => {
    const visitor = visitorKey(c);
    const internal = visitor === null && c.var.config.environment === 'production';
    if (c.req.method === 'OPTIONS' || internal) {
      await next();
      return;
    }
    const key = visitor ?? 'local';
    const store = storeFor(c);
    const allowed = store ? await store.hit(limit, key) : (await fallback.limit({ key })).success;
    if (!allowed) {
      throw new ApiError(429, 'RATE_LIMITED', message, undefined, {
        'Retry-After': String(RATE_LIMIT_WINDOW_SECONDS),
      });
    }
    await next();
  });
}
