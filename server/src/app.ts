import { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { version } from '../../package.json';
import type { AppEnv, AppOptions } from './env';
import { ApiError, errorBody } from './lib/errors';
import { consoleLogger } from './lib/logger';
import { createMemoryKv } from './lib/kv';
import { createMemoryRateLimiter } from './lib/memoryRateLimiter';
import { config } from './middleware/config';
import { RATE_LIMIT_WINDOW_SECONDS, rateLimit } from './middleware/rateLimit';
import { requestContext } from './middleware/requestContext';
import { aiRoutes } from './routes/v1/ai';
import { bankRoutes, WEBHOOK_PATH } from './routes/v1/bank';
import { demoSummaryRoutes } from './routes/v1/demoSummary';
import { healthRoutes } from './routes/v1/health';

export const API_PREFIX = '/api/v1';
/** Larger bodies are refused before any handler reads them. */
export const MAX_BODY_BYTES = 8 * 1024;
/** Requests per client per minute, across all routes. */
export const RATE_LIMIT_PER_MINUTE = 60;
/** AI requests per client per minute, on top of the general limit. */
export const AI_RATE_LIMIT_PER_MINUTE = 10;

/** Every route and the methods it accepts, for 405 responses. */
const ALLOWED_METHODS: Readonly<Record<string, string>> = {
  [`${API_PREFIX}/health`]: 'GET',
  [`${API_PREFIX}/demo/summary`]: 'GET',
  [`${API_PREFIX}/openapi.json`]: 'GET',
  [`${API_PREFIX}/ai/insights`]: 'GET',
  [`${API_PREFIX}/ai/parse-transaction`]: 'POST',
  [`${API_PREFIX}/ai/categorise`]: 'POST',
  [`${API_PREFIX}/ai/ask`]: 'POST',
  [`${API_PREFIX}/bank/link`]: 'POST, DELETE',
  [`${API_PREFIX}/bank/accounts`]: 'GET',
  [`${API_PREFIX}/bank/transactions/sync`]: 'POST',
  [`${API_PREFIX}/bank/sandbox/simulate`]: 'POST',
  [`${API_PREFIX}/bank/events`]: 'GET',
  [`${API_PREFIX}${WEBHOOK_PATH}`]: 'POST',
};

export function createApp({
  now = () => new Date(),
  logger = consoleLogger,
  rateLimiter = createMemoryRateLimiter({
    limit: RATE_LIMIT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_SECONDS * 1000,
  }),
  aiRateLimiter = createMemoryRateLimiter({
    limit: AI_RATE_LIMIT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_SECONDS * 1000,
  }),
  aiProvider,
  bankKv = createMemoryKv(),
  webhookTransport,
  webhookDelaysMs,
}: AppOptions = {}) {
  const app = new OpenAPIHono<AppEnv>({
    // Invalid input gets the same envelope as every other error.
    defaultHook: (result) => {
      if (!result.success) {
        throw new ApiError(
          400,
          'VALIDATION_FAILED',
          'The request is not valid.',
          result.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        );
      }
    },
  });

  // Outermost, so even errors get an ID, security headers and a log line.
  app.use('*', requestContext(logger));
  app.use(
    '*',
    secureHeaders({
      // An API returns data, never pages: nothing may load, frame or run.
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.use('*', config);
  // CORS decides which web pages may read responses in a browser. It is
  // not authentication: any non-browser client can still call the API.
  app.use(
    '*',
    cors({
      origin: (origin, c: Context<AppEnv>) =>
        c.var.config.allowedOrigins.includes(origin) ? origin : null,
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
      exposeHeaders: ['X-Request-Id', 'Retry-After', 'Idempotent-Replayed'],
      maxAge: 600,
    }),
  );
  app.use('*', rateLimit(rateLimiter));
  app.use(
    '*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body is larger than 8 KB.');
      },
    }),
  );

  app.use(
    `${API_PREFIX}/ai/*`,
    rateLimit(
      aiRateLimiter,
      'AI_RATE_LIMITER',
      'Too many AI requests. Please wait a minute and try again.',
    ),
  );

  app.route(API_PREFIX, healthRoutes(now));
  app.route(API_PREFIX, aiRoutes(now, aiProvider));
  app.route(API_PREFIX, demoSummaryRoutes(now));
  app.route(
    API_PREFIX,
    bankRoutes({
      now,
      // The in-memory store is for development only: once deployed, each
      // isolate would have its own, so the BANK_KV binding is required.
      kvFor: (c) => c.env.BANK_KV ?? (c.var.config.environment === 'development' ? bankKv : null),
      // A Worker can't fetch its own address, so webhooks are handed to the
      // app in memory: still a signed HTTP request through every check.
      deliver: (request, env) =>
        webhookTransport?.(request, env) ?? Promise.resolve(app.fetch(request, env)),
      ...(webhookDelaysMs ? { webhookDelaysMs } : {}),
    }),
  );
  app.doc31(`${API_PREFIX}/openapi.json`, {
    openapi: '3.1.0',
    info: {
      title: 'PencePlot API',
      version,
      description:
        'Backend for the PencePlot demo. It works only with synthetic data and is not for personal financial records. AI output is checked before use and is never financial advice. All amounts are integer pence (GBP).',
    },
    servers: [{ url: 'http://localhost:8787', description: 'Local development' }],
  });

  app.notFound((c) => {
    const allowed = ALLOWED_METHODS[c.req.path];
    if (allowed) {
      c.header('Allow', allowed);
      return c.json(
        errorBody('METHOD_NOT_ALLOWED', `Use ${allowed} for this address.`, c.var.requestId),
        405,
      );
    }
    return c.json(
      errorBody('NOT_FOUND', 'There is nothing at this address.', c.var.requestId),
      404,
    );
  });

  app.onError((error, c) => {
    const requestId = c.var.requestId;
    if (error instanceof ApiError) {
      for (const [name, value] of Object.entries(error.headers ?? {})) c.header(name, value);
      return c.json(
        errorBody(error.code, error.message, requestId, error.details, error.reason),
        error.status,
      );
    }
    if (error instanceof HTTPException && error.status < 500) {
      return c.json(errorBody('BAD_REQUEST', 'The request could not be read.', requestId), 400);
    }
    // Anything else is a bug: say nothing about it beyond the ID to quote.
    return c.json(
      errorBody(
        'INTERNAL',
        'Something went wrong. Quote the request ID if reporting it.',
        requestId,
      ),
      500,
    );
  });

  return app;
}
