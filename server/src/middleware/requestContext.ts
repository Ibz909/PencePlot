import { defineMiddleware } from 'hono/handler';
import type { AppEnv } from '../env';
import type { Logger } from '../lib/logger';

/**
 * Gives every request a fresh ID, returns it in `X-Request-Id` and logs one
 * line when the response is ready. An ID sent by the client is ignored, so
 * logs can't be filled with misleading or oversized values.
 */
export function requestContext(
  logger: Logger,
  newRequestId: () => string = () => crypto.randomUUID(),
  now: () => number = () => Date.now(),
) {
  return defineMiddleware<AppEnv>(async (c, next) => {
    const requestId = newRequestId();
    c.set('requestId', requestId);
    const started = now();
    await next();
    c.header('X-Request-Id', requestId);
    logger({
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: now() - started,
      ...(c.error ? { error: c.error.name } : {}),
      ...(c.var.ai ? { ai: c.var.ai } : {}),
    });
  });
}
