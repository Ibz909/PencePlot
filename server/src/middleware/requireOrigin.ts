import { defineMiddleware } from 'hono/handler';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';

/**
 * In production, the AI and bank routes answer only requests that say they
 * come from the PencePlot site. Browsers set Origin themselves, so other
 * websites can't use the demo's allowance. It is not access control: any
 * other client can send whatever Origin it likes, and the limits are what
 * protect the allowance from those.
 */
export const requireOrigin = defineMiddleware<AppEnv>(async (c, next) => {
  const { environment, allowedOrigins } = c.var.config;
  const origin = c.req.header('Origin');
  if (environment === 'production' && !(origin && allowedOrigins.includes(origin))) {
    throw new ApiError(403, 'FORBIDDEN', 'This part of the API only serves the PencePlot site.');
  }
  await next();
});
