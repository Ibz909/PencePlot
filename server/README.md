# PencePlot API (Cloudflare Worker)

A small Hono API for the PencePlot demo. It works only with synthetic data and never receives anyone's personal financial records. It is not deployed yet.

## Run it locally

```bash
npm run worker:dev
```

It serves on http://localhost:8787. No Cloudflare account, keys or payment method are needed: AI routes answer from a mock that never contacts Cloudflare.

### Real AI models (optional, owner only)

```bash
npm run worker:dev:ai
```

This adds a remote Workers AI binding (Workers AI cannot run locally). It needs a free Cloudflare account on the Workers Free plan, with no payment method, and `npx wrangler login`. On the Free plan, calls past 10,000 neurons a day fail with `503 AI_UNAVAILABLE` (reason `quota`); nothing is billed. Never use it in CI or tests. Set `AI_MODEL` to try another model from `server/src/ai/models.ts` (default `@cf/openai/gpt-oss-120b`; the fallback, if the daily allowance runs short, is `@cf/meta/llama-4-scout-17b-16e-instruct`). `npm run ai:eval` compares the models: see `docs/AI_EVALUATION.md`. `EVAL_TASKS=ask` runs only the assistant cases.

| Route                                    | What it returns                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /api/v1/health`                     | Status, app version and server time                                                              |
| `GET /api/v1/demo/summary?month=YYYY-MM` | One month of the fictional demo: income, spending, net and spending by category, in pence        |
| `GET /api/v1/ai/insights?month=YYYY-MM`  | Up to three plain sentences about that demo month, or the calculated summary if AI fails         |
| `POST /api/v1/ai/parse-transaction`      | `{ text }` (≤ 300 characters) → a draft transaction to check; nothing is saved                   |
| `POST /api/v1/ai/categorise`             | `{ type, description, merchant? }` → a category, from local rules first                          |
| `POST /api/v1/ai/ask`                    | `{ question, history? }` → a short answer from read-only lookups on the demo, with their results |
| `GET /api/v1/openapi.json`               | The OpenAPI 3.1 description, generated from the Zod schemas                                      |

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
- **Telemetry:** Wrangler's usage telemetry is turned off in `wrangler.jsonc`.
