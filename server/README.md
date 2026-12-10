# PencePlot API (Cloudflare Worker)

A small Hono API for the PencePlot demo. It works only with synthetic data and never receives anyone's personal financial records. It is not deployed yet.

## Run it locally

```bash
npm run worker:dev
```

It serves on http://localhost:8787. No Cloudflare account, keys or payment method are needed: AI routes answer from a mock that never contacts Cloudflare.

For the simulated bank, first copy `.dev.vars.example` to `.dev.vars` and put a long random value in it (`openssl rand -hex 32`). `.dev.vars` is ignored by git. Without it the bank routes answer `503 BANK_UNAVAILABLE`.

### Real AI models (optional, owner only)

```bash
npm run worker:dev:ai
```

This adds a remote Workers AI binding (Workers AI cannot run locally). It needs a free Cloudflare account on the Workers Free plan, with no payment method, and `npx wrangler login`. On the Free plan, calls past 10,000 neurons a day fail with `503 AI_UNAVAILABLE` (reason `quota`); nothing is billed. Never use it in CI or tests. Set `AI_MODEL` to try another model from `server/src/ai/models.ts` (default `@cf/openai/gpt-oss-120b`; the fallback, if the daily allowance runs short, is `@cf/meta/llama-4-scout-17b-16e-instruct`). `npm run ai:eval` compares the models: see `docs/AI_EVALUATION.md`. `EVAL_TASKS=ask` runs only the assistant cases.

| Route                                    | What it returns                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health`                     | Status, app version and server time                                                                            |
| `GET /api/v1/demo/summary?month=YYYY-MM` | One month of the fictional demo: income, spending, net and spending by category, in pence                      |
| `GET /api/v1/ai/insights?month=YYYY-MM`  | Up to three plain sentences about that demo month, or the calculated summary if AI fails                       |
| `POST /api/v1/ai/parse-transaction`      | `{ text }` (≤ 300 characters) → a draft transaction to check; nothing is saved                                 |
| `POST /api/v1/ai/categorise`             | `{ type, description, merchant? }` → a category, from local rules first                                        |
| `POST /api/v1/ai/ask`                    | `{ question, history? }` → a short answer from read-only lookups on the demo, with their results               |
| `POST /api/v1/bank/link`                 | Connects to the simulated bank: fictional GBP accounts, 60 days of history, an access token valid for 24 hours |
| `GET /api/v1/bank/accounts`              | The connection's accounts and balances (Bearer token)                                                          |
| `POST /api/v1/bank/transactions/sync`    | `{ cursor? }` → transactions added or modified since the cursor, and the next cursor (Bearer token)            |
| `POST /api/v1/bank/sandbox/simulate`     | New activity plus a signed webhook; needs an `Idempotency-Key` (Bearer token)                                  |
| `GET /api/v1/bank/events`                | Webhook events received for the connection, each returned once (Bearer token)                                  |
| `DELETE /api/v1/bank/link`               | Disconnects and deletes the connection (Bearer token)                                                          |
| `POST /api/v1/webhooks/bank`             | Receives the bank's webhooks: HMAC-SHA256 signed, at most 5 minutes old, each event ID stored once             |
| `GET /api/v1/openapi.json`               | The OpenAPI 3.1 description, generated from the Zod schemas                                                    |

## Checks

- `npm test` runs the Worker's tests (the `server` Vitest project) with the app's.
- `npm run worker:build` bundles the Worker without deploying it, to catch bundling errors and size problems.

## Protections

- **Request IDs:** every response has an `X-Request-Id`, also given in error bodies and logs. IDs sent by clients are ignored.
- **Errors:** always `{ "error": { "code", "message", "requestId" } }`, with no internal details.
- **Config:** `ENVIRONMENT` and `ALLOWED_ORIGINS` (in `wrangler.jsonc`) are validated; invalid settings return a generic 500.
- **Headers:** `Content-Security-Policy: default-src 'none'`, `nosniff`, `no-referrer`, HSTS and `Cache-Control: no-store`.
- **CORS:** only the listed origins may read responses in a browser. **CORS is not authentication or access control**: any non-browser client can still call the API, so nothing here may depend on it.
- **Limits:** request bodies up to 8 KB; 60 requests a minute per client, and 10 a minute for AI routes.
- **AI output:** user text is sent as quoted data in its own message, never mixed into the rules. Every reply is validated against a schema and then the app's own rules (amounts, dates, categories); anything else is refused with `503 AI_UNAVAILABLE` (reason `invalid-output`). Insights that read as advice, or mention a figure the model wasn't given, are replaced by the calculated summary.
- **AI failures:** `503 AI_UNAVAILABLE` with a `reason`: `not-configured`, `timeout`, `quota`, `invalid-output` or `error`.
- **Logs:** method, path, status, duration and request ID; for AI calls also the task, model, outcome, failure reason, token counts and latency. Never bodies, prompts, model replies, query values, headers or IP addresses.
- **Simulated bank:** fictional data only, never a real bank. Access tokens are 32 random bytes, sent as `Authorization: Bearer`, never in URLs (so never in logs), and stored only as a SHA-256 hash. Everything a connection creates expires after 24 hours.
- **Webhooks:** signed with HMAC-SHA256 over `<timestamp>.<body>` (`PencePlot-Signature: t=…,v1=…`), verified in constant time on the exact bytes received, refused beyond 5 minutes, and recorded once per event ID. Failed deliveries are retried twice more, after 1 and 4 seconds; rejections (4xx) are not retried.
- **Idempotency:** `POST /bank/sandbox/simulate` needs an `Idempotency-Key`; repeating a key returns the first response (`Idempotent-Replayed: true`), and reusing it for a different request is refused with `409`. Keys are scoped to the connection. KV has no locks, so two identical requests at the same instant could both run.
- **Telemetry:** Wrangler's usage telemetry is turned off in `wrangler.jsonc`.
