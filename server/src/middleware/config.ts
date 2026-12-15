import { defineMiddleware } from 'hono/handler';
import type { AppEnv } from '../env';
import { parseConfig } from '../env';
import { ApiError } from '../lib/errors';

/**
 * Refuses to serve with invalid settings rather than run half-configured.
 * The details go nowhere public: the response says only that the server
 * is misconfigured.
 */
export const config = defineMiddleware<AppEnv>(async (c, next) => {
  const result = parseConfig(c.env);
  if (!result.ok) {
    throw new ApiError(500, 'CONFIG_INVALID', 'The server is not configured correctly.');
  }
  c.set('config', result.config);
  await next();
});
