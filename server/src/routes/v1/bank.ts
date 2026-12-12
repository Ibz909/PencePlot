import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv, Bindings } from '../../env';
import { ApiError } from '../../lib/errors';
import { SIGNATURE_HEADER, verifySignature } from '../../lib/hmac';
import { idempotent, IDEMPOTENCY_HEADER } from '../../lib/idempotency';
import type { KvStore } from '../../lib/kv';
import { visitorKey } from '../../lib/visitor';
import { VISITOR_BANK_LINKS_PER_DAY } from '../../limits';
import { ErrorSchema, errorResponses } from '../../schemas';
import { storeFor } from '../../store/storeFor';
import { BankEventSchema as BankEventContract } from '../../../../src/shared/api/contracts';
import { createSimulatedBank, linkIdFor } from '../../services/bank/simulatedBankProvider';
import {
  createWebhookSender,
  deletePendingEvents,
  recordEvent,
  takePendingEvents,
} from '../../services/bank/webhooks';

export const WEBHOOK_PATH = '/webhooks/bank';
/** Not a real address: requests to it are handed to the app in memory. */
const WEBHOOK_URL = `https://penceplot-api.internal/api/v1${WEBHOOK_PATH}`;

// ---------------------------------------------------------------- OpenAPI shapes

const AccountSchema = z
  .object({
    accountId: z.string().openapi({ example: 'acc_3f9a1c0b7e2d' }),
    name: z.string().openapi({ example: 'Everyday Current Account' }),
    type: z.enum(['current', 'savings']),
    mask: z.string().openapi({ example: '4821', description: 'Last four digits, fictional' }),
    currency: z.literal('GBP'),
    balancePence: z.number().int().openapi({ description: 'Posted transactions only' }),
    availablePence: z.number().int().openapi({ description: 'Including pending' }),
  })
  .openapi('BankAccount');

const TransactionSchema = z
  .object({
    transactionId: z.string(),
    accountId: z.string(),
    date: z.string().openapi({ example: '2026-11-14' }),
    amountPence: z
      .number()
      .int()
      .openapi({ example: -345, description: 'Positive is money in, negative money out' }),
    description: z.string().openapi({ example: 'Coffee' }),
    merchant: z.string().nullable().openapi({ example: 'Corner Café' }),
    pending: z.boolean(),
    isTransfer: z
      .boolean()
      .openapi({ description: 'Money moved between the holder’s own accounts' }),
  })
  .openapi('BankTransaction');

const LinkSchema = z
  .object({
    dataset: z.literal('simulated-bank'),
    linkId: z.string(),
    accessToken: z.string().openapi({
      description:
        'Grants access to this connection until it expires. Returned only here; send it as a Bearer token.',
    }),
    institution: z.string(),
    expiresAt: z.string(),
    accounts: z.array(AccountSchema),
  })
  .openapi('BankLink');

const AccountsSchema = z
  .object({ dataset: z.literal('simulated-bank'), accounts: z.array(AccountSchema) })
  .openapi('BankAccounts');

const SyncRequestSchema = z
  .object({
    cursor: z
      .string()
      .max(16)
      .nullish()
      .openapi({ description: 'The nextCursor from the last sync; omit for everything' }),
  })
  .openapi('BankSyncRequest');

const SyncSchema = z
  .object({
    dataset: z.literal('simulated-bank'),
    added: z.array(TransactionSchema),
    modified: z.array(TransactionSchema),
    removed: z.array(z.string()),
    nextCursor: z.string(),
  })
  .openapi('BankSync');

const EventSchema = z
  .object({
    eventId: z.string(),
    type: z.literal('TRANSACTIONS_AVAILABLE'),
    linkId: z.string(),
    createdAt: z.string(),
    newTransactions: z.number().int().min(0),
  })
  .openapi('BankEvent');

const EventsSchema = z
  .object({ dataset: z.literal('simulated-bank'), events: z.array(EventSchema) })
  .openapi('BankEvents');

const SimulateSchema = z
  .object({
    dataset: z.literal('simulated-bank'),
    eventId: z.string(),
    newTransactions: z.number().int(),
  })
  .openapi('BankSimulation');

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

const bankErrors = {
  ...errorResponses,
  401: json(ErrorSchema, 'Missing, unknown or expired access token'),
  503: json(ErrorSchema, 'The simulated bank is not configured'),
} as const;

const security = [{ bankToken: [] }];
const idempotencyHeader = z.object({
  [IDEMPOTENCY_HEADER]: z.string().openapi({
    description: 'A new random value per action; repeat it only to retry the same action',
    example: 'b2f6a9c4-1d7e-4f0a-9c3b-5e8d2a6f1b70',
  }),
});

// ---------------------------------------------------------------- routes

const tag = ['Simulated bank'];

const connectRoute = createRoute({
  method: 'post',
  path: '/bank/link',
  tags: tag,
  summary: 'Connect to the simulated bank',
  description:
    'Creates a fictional connection with two GBP accounts and 60 days of made-up transactions. Nothing here is a real bank or real money. The connection and everything about it are deleted after 24 hours.',
  responses: { 201: json(LinkSchema, 'The connection'), ...bankErrors },
});

const accountsRoute = createRoute({
  method: 'get',
  path: '/bank/accounts',
  tags: tag,
  security,
  summary: 'The connection’s accounts and balances',
  responses: { 200: json(AccountsSchema, 'Accounts'), ...bankErrors },
});

const syncRoute = createRoute({
  method: 'post',
  path: '/bank/transactions/sync',
  tags: tag,
  security,
  summary: 'Transactions changed since the last sync',
  description:
    'Without a cursor, every transaction. With the nextCursor from the previous sync, only what was added or modified since. Keep the cursor between syncs.',
  request: {
    body: { content: { 'application/json': { schema: SyncRequestSchema } }, required: false },
  },
  responses: { 200: json(SyncSchema, 'Changes'), ...bankErrors },
});

const simulateRoute = createRoute({
  method: 'post',
  path: '/bank/sandbox/simulate',
  tags: tag,
  security,
  summary: 'Make new activity happen (sandbox only)',
  description:
    'Posts any pending transactions, adds 2 to 4 new ones, and sends a signed TRANSACTIONS_AVAILABLE webhook. Requires an Idempotency-Key: repeating a key returns the first result instead of acting twice.',
  request: { headers: idempotencyHeader },
  responses: {
    200: json(SimulateSchema, 'What happened'),
    409: json(ErrorSchema, 'Idempotency-Key reused, or the connection’s activity limit reached'),
    ...bankErrors,
  },
});

const eventsRoute = createRoute({
  method: 'get',
  path: '/bank/events',
  tags: tag,
  security,
  summary: 'Webhook events received for this connection',
  description: 'Events the app received and verified. Each is returned once, then deleted.',
  responses: { 200: json(EventsSchema, 'Events'), ...bankErrors },
});

const disconnectRoute = createRoute({
  method: 'delete',
  path: '/bank/link',
  tags: tag,
  security,
  summary: 'Disconnect and delete the connection',
  responses: {
    200: json(
      z.object({ dataset: z.literal('simulated-bank'), disconnected: z.literal(true) }),
      'Deleted',
    ),
    ...bankErrors,
  },
});

const webhookRoute = createRoute({
  method: 'post',
  path: WEBHOOK_PATH,
  tags: ['Webhooks'],
  summary: 'Receives the simulated bank’s signed webhooks',
  description: `The body is a BankEvent. The ${SIGNATURE_HEADER} header is "t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">". Refused if the signature is wrong or more than 5 minutes old; an event ID already received is acknowledged but not stored again.`,
  responses: {
    200: json(
      z.object({ received: z.literal(true), duplicate: z.boolean() }).openapi('WebhookReceipt'),
      'Accepted',
    ),
    ...bankErrors,
  },
});

// ---------------------------------------------------------------- handlers

const BEARER = /^Bearer (\S+)$/;

function bearerToken(c: Context<AppEnv>): string {
  const token = BEARER.exec(c.req.header('Authorization') ?? '')?.[1];
  if (!token) throw unauthorized();
  return token;
}

function unauthorized() {
  return new ApiError(
    401,
    'UNAUTHORIZED',
    'Connect to the simulated bank first, or connect again: connections last 24 hours.',
    undefined,
    { 'WWW-Authenticate': 'Bearer' },
  );
}

const notConfigured = () =>
  new ApiError(
    503,
    'BANK_UNAVAILABLE',
    'The simulated bank is not set up on this server.',
    undefined,
    undefined,
    'not-configured',
  );

/** Runs background work after the response where the platform allows it, else before. */
async function inBackground(c: Context<AppEnv>, work: Promise<unknown>) {
  let ctx: { waitUntil(promise: Promise<unknown>): void } | undefined;
  try {
    ctx = c.executionCtx;
  } catch {
    ctx = undefined; // Not running on Workers (tests): finish it now.
  }
  if (ctx) ctx.waitUntil(work);
  else await work;
}

export function bankRoutes({
  now,
  memoryKv,
  deliver,
  webhookDelaysMs,
}: {
  now: () => Date;
  /** Used without the STORE binding, which production always has. */
  memoryKv: KvStore;
  deliver: (request: Request, env: Bindings) => Promise<Response>;
  webhookDelaysMs?: readonly number[];
}) {
  const needs = (c: Context<AppEnv>) => {
    const secret = c.env.WEBHOOK_SIGNING_SECRET;
    if (!secret) throw notConfigured();
    return { kv: storeFor(c) ?? memoryKv, secret };
  };

  const bankFor = (c: Context<AppEnv>) => {
    const { kv, secret } = needs(c);
    const send = createWebhookSender({
      secret,
      url: WEBHOOK_URL,
      now,
      transport: (request) => deliver(request, c.env),
      ...(webhookDelaysMs ? { delaysMs: webhookDelaysMs } : {}),
    });
    return {
      kv,
      bank: createSimulatedBank({ kv, now, notify: (event) => inBackground(c, send(event)) }),
    };
  };

  const app = new OpenAPIHono<AppEnv>();
  app.openAPIRegistry.registerComponent('securitySchemes', 'bankToken', {
    type: 'http',
    scheme: 'bearer',
    description: 'The accessToken from POST /bank/link',
  });

  return app
    .openapi(connectRoute, async (c) => {
      const { bank } = bankFor(c);
      const allowed = await storeFor(c)?.countToday(
        'bank-link',
        visitorKey(c) ?? 'local',
        VISITOR_BANK_LINKS_PER_DAY,
      );
      if (allowed === false) {
        throw new ApiError(
          429,
          'RATE_LIMITED',
          'Your network has reached today’s limit for new connections. You can connect again tomorrow.',
        );
      }
      const link = await bank.connect();
      const accounts = (await bank.accounts(link.accessToken)) ?? [];
      return c.json(
        {
          dataset: 'simulated-bank' as const,
          ...link,
          institution: bank.institution,
          accounts,
        },
        201,
      );
    })
    .openapi(accountsRoute, async (c) => {
      const { bank } = bankFor(c);
      const accounts = await bank.accounts(bearerToken(c));
      if (!accounts) throw unauthorized();
      return c.json({ dataset: 'simulated-bank' as const, accounts }, 200);
    })
    .openapi(syncRoute, async (c) => {
      const { bank } = bankFor(c);
      const token = bearerToken(c);
      const cursor = ((await c.req.json().catch(() => ({}))) as { cursor?: unknown }).cursor;
      const parsed = SyncRequestSchema.safeParse({ cursor });
      if (!parsed.success) throw new ApiError(400, 'BAD_REQUEST', 'The cursor is not valid.');
      const outcome = await bank.sync(token, parsed.data.cursor ?? null);
      if (!outcome.ok) {
        if (outcome.problem === 'unknown-link') throw unauthorized();
        throw new ApiError(
          400,
          'BAD_REQUEST',
          'The cursor is not one this connection issued. Sync again without one.',
        );
      }
      return c.json({ dataset: 'simulated-bank' as const, ...outcome.changes }, 200);
    })
    .openapi(simulateRoute, async (c) => {
      const { kv, bank } = bankFor(c);
      const token = bearerToken(c);
      if (!(await linkIdFor(kv, token, now()))) throw unauthorized();
      return idempotent(c, kv, `simulate\n${token}`, 'simulate', 200, async () => {
        const outcome = await bank.simulate(token);
        if (!outcome.ok) {
          if (outcome.problem === 'unknown-link') throw unauthorized();
          throw new ApiError(
            409,
            'BANK_LIMIT_REACHED',
            'This connection has had as much simulated activity as it can. Disconnect and connect again.',
          );
        }
        return {
          dataset: 'simulated-bank' as const,
          eventId: outcome.event.eventId,
          newTransactions: outcome.event.newTransactions,
        };
      });
    })
    .openapi(eventsRoute, async (c) => {
      const { kv } = needs(c);
      const linkId = await linkIdFor(kv, bearerToken(c), now());
      if (!linkId) throw unauthorized();
      return c.json(
        { dataset: 'simulated-bank' as const, events: await takePendingEvents(kv, linkId) },
        200,
      );
    })
    .openapi(disconnectRoute, async (c) => {
      const { kv, bank } = bankFor(c);
      const token = bearerToken(c);
      const linkId = await linkIdFor(kv, token, now());
      if (!linkId || !(await bank.disconnect(token))) throw unauthorized();
      await deletePendingEvents(kv, linkId);
      return c.json({ dataset: 'simulated-bank' as const, disconnected: true as const }, 200);
    })
    .openapi(webhookRoute, async (c) => {
      const { kv, secret } = needs(c);
      // Verify the exact bytes received, before parsing anything.
      const body = await c.req.text();
      const check = await verifySignature(
        secret,
        c.req.header(SIGNATURE_HEADER),
        body,
        Math.floor(now().getTime() / 1000),
      );
      if (!check.ok) {
        throw new ApiError(
          401,
          'UNAUTHORIZED',
          'The webhook signature is missing, wrong or too old.',
        );
      }
      let value: unknown;
      try {
        value = JSON.parse(body);
      } catch {
        value = null;
      }
      const event = BankEventContract.safeParse(value);
      if (!event.success) throw new ApiError(400, 'BAD_REQUEST', 'The event could not be read.');
      const outcome = await recordEvent(kv, event.data);
      return c.json({ received: true as const, duplicate: outcome === 'duplicate' }, 200);
    });
}
