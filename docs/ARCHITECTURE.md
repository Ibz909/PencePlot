# PencePlot: architecture

Status: proposal for approval. Nothing here is built yet.

**Revision 2 (2 Dec 2026): zero-cost requirement.** The ongoing cost must be £0, and any service that could bill is excluded. This supersedes revision 1's paid Anthropic API, Render/Express options and spend-based circuit breaker. The changes are recorded in the change log at the end.

## 1. Principles

1. **Local-first.** Personal records stay in the browser. The app works fully with no backend and no AI.
2. **Code calculates, AI explains.** Every figure comes from a tested, deterministic engine. The model chooses tools and writes words. The figures shown come from tool results, not from the model's prose.
3. **£0 to run, and failure is safe.** Every service is on a free plan that rejects excess use instead of billing it. When a limit is reached, the feature says so and the rest of the app keeps working.
4. **The public demo uses synthetic data, held on the server.** Cloud AI in the demo reads a fictional dataset that the backend generates itself. No visitor's records are needed.
5. **Small.** One Worker, no microservices, no accounts, no permanent cloud storage of financial records.

## 2. Component diagram

```mermaid
flowchart LR
  subgraph Pages["GitHub Pages (static, free)"]
    UI[React UI]
    Engine[Finance engine<br/>pure TS, shared]
    Repo[(localStorage<br/>personal data)]
    DemoRepo[(localStorage<br/>demo data, separate key)]
    UI --> Engine
    UI --> Repo
    UI --> DemoRepo
  end

  subgraph Worker["Cloudflare Worker (Free plan), Hono"]
    API["/api/v1<br/>validation, limits, errors"]
    AISvc[AI service<br/>provider interface]
    Tools[Read-only tools<br/>on the synthetic dataset]
    Synth[Synthetic dataset<br/>same generator as the demo]
    BankSim[Simulated bank<br/>signed webhooks]
    Events[(KV: pending events,<br/>usage counters; TTL)]
    API --> AISvc --> Tools --> Synth
    API --> BankSim --> Events
  end

  UI -- "demo questions, short typed text" --> API
  AISvc --> WAI[Workers AI binding<br/>10k neurons/day free]
  AISvc --> MockAI[Mock provider<br/>tests and local dev]
  API -. optional .-> Plaid[Plaid Sandbox<br/>free, optional adapter]
```

## 3. Decisions that stay valid (from revision 1)

- React 19, TypeScript, Tailwind CSS, Vite, GitHub Pages and localStorage, with IndexedDB deferred.
- Hono as the backend framework. It now also runs on the chosen host, Cloudflare Workers.
- A consolidated finance engine (`src/domain/finance`) and shared Zod schemas (`src/shared`).
- An AI provider interface with a mock provider, plus validated structured outputs.
- Read-only, allow-listed tools; capped tool rounds; model output rendered as plain text.
- JSON backup and restore; a CSP before rendering model output; OpenAPI generated from the Zod schemas.

## 4. Decisions that change

| Before (revision 1)                                       | Now                                                                                                                                                                       | Why                                                                                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anthropic Haiku (paid API)                                | **Cloudflare Workers AI**, free 10,000 neurons a day; model chosen by evaluation (section 6)                                                                              | Free allocation that fails instead of billing; no API key (it uses a binding)                                                                      |
| Hosting: Workers or Render                                | **Cloudflare Workers Free**                                                                                                                                               | 100,000 requests a day, then rejected with error 1027; no sleep; HTTPS                                                                             |
| Tools run in the browser on the user's data               | **Demo:** tools run on the server against a server-generated synthetic dataset. **Personal-data AI:** deferred, needs separate approval.                                  | No personal data leaves the browser; simpler and safer; matches "prefer server-controlled synthetic datasets"                                      |
| Session tokens, optional Turnstile, spend circuit breaker | Per-IP and per-session limits, input and output caps, a daily neuron budget guard, graceful exhaustion messages                                                           | Workers AI already hard-stops at the free limit; no money to protect, only availability                                                            |
| Plaid Sandbox as the main banking integration             | **Self-built simulated bank first** (fully free, controlled, GBP). Plaid Sandbox as an optional, clearly labelled second adapter if UK Transactions support is confirmed. | Plaid's docs don't confirm Transactions for UK sandbox institutions; our own simulator demonstrates signatures, idempotency and retries end to end |
| Demo data mixed into personal data (flagged `isDemo`)     | **A separate demo dataset and mode**, under its own storage key                                                                                                           | A demo can never overwrite or mingle with personal records                                                                                         |

## 5. Backend (one Worker)

```
server/
  src/
    app.ts                Hono app: routes + middleware
    env.ts                typed bindings (AI, KV), validated vars
    middleware/           requestId, securityHeaders, cors (Pages origin only), bodyLimit, rateLimit, errorHandler
    routes/v1/            health, ai (insights, chat, parse-transaction, categorise), bank (simulator), webhooks
    services/ai/          AiProvider interface; workersAiProvider; mockProvider; prompts; output schemas
    services/tools/       tool registry: definitions, arg schemas, handlers on the synthetic dataset
    services/bank/        BankingProvider interface; simulatedBank; plaidSandbox (optional, later)
    lib/                  errors, redacting logger, ids, hmac
  wrangler.jsonc          AI binding (opt-in env), KV namespace later; no paid features
  test/                   Vitest against the mock provider
```

- **As built in Phase 2 (3 Dec 2026):**
  - The Worker lives in `server/` (`app.ts`, `env.ts`, `middleware/`, `routes/v1/`, `lib/`, `schemas.ts`), configured by `wrangler.jsonc` at the repository root.
  - It shares the root `package.json`, so the app and the Worker use one copy of Zod. A boundary test keeps Hono and `server/` out of the browser bundle, and the Worker may import only `src/shared`, `src/models` and `src/utils`.
  - Middleware order: request ID and log line, security headers, `no-store`, config validation, CORS, rate limit, body limit. Errors from any of them use the same envelope.
  - Rate limiting uses a `RateLimiter` interface shaped like Cloudflare's binding: in memory locally (best-effort per isolate if deployed), the binding when configured. The binding's docs don't state Free-plan availability or cost, so it's confirmed before use. The platform's 100,000-requests-a-day cap is the hard backstop and rejects rather than bills.
  - Tests run in Node with `app.request()`; Cloudflare's Workers test pool doesn't yet support Vitest 5.
- **As built in Phase 3a (3 Dec 2026):**
  - AI code lives in `server/src/ai/` (not `services/ai/`): `provider.ts` (the `AiProvider` interface and `AiUnavailableError` with a reason), `workersAiProvider.ts` (the binding adapter, which reads both the Chat Completions and Workers AI reply shapes, with a 20-second timeout), `mockProvider.ts`, `models.ts` (the shortlist), `run.ts` (JSON parsing and Zod validation of every reply), `guards.ts` and one file per task in `tasks/`.
  - Routes: `GET /api/v1/ai/insights`, `POST /api/v1/ai/parse-transaction`, `POST /api/v1/ai/categorise`. Chat with tools is not built yet.
  - Provider choice: an injected provider (tests), else the `AI` binding, else the mock in development, else none (production without a binding returns `503 AI_UNAVAILABLE`, or the calculated summary for insights).
  - Guardrails: system rules and user text travel in separate messages, with user text JSON-quoted and labelled as data; every reply is schema-validated, then re-validated with the app's own rules (amount parser, date range, category type); insights are refused if they read as advice or mention a figure or percentage the model wasn't given; local rules (`src/shared/categorisation`) decide the category whenever they match, so the model is asked only when they don't.
  - A separate AI rate limit of 10 requests a minute per client, on top of the general 60.
  - The daily neuron budget guard (section 7) needs KV, so it waits for deployment. Until then, Workers AI's own hard stop at 10,000 neurons applies and surfaces as reason `quota`.
- **As built in Phase 3b (3 Dec 2026), the browser side:**
  - `src/services/api/aiClient.ts` calls the AI routes with no credentials, a 25-second timeout, and checks every response against `src/shared/api/contracts.ts`. The Worker's tests check its responses against the same schemas.
  - The client exists only when an API is configured: `VITE_API_BASE_URL` (a public address, never a secret), or the local Worker during development. A production build without it has no AI features at all. The live site gets it from the repository variable `VITE_API_BASE_URL`, read by `deploy.yml` (since 7c-2b); deleting the variable and rerunning the deploy switches the features off.
  - AI features appear only in demo mode: "Month in brief" on Overview (written on request, cached in memory per month and day) and "Describe it" in Add transaction (fills the form; nothing is saved until the person adds it).
  - Local category suggestions (`src/shared/categorisation`) run in the browser in both modes and send nothing.
  - A Vite plugin (`build/csp.ts`) adds a meta Content Security Policy to production builds: only the app's own files, the inline theme script by its SHA-256 hash, network calls to the app's origin and the API, and no plugins, frames or workers. `frame-ancestors` can't be set by a meta tag on GitHub Pages.
- **As built in Phase 4a (3 Dec 2026), the assistant's server side:**
  - `POST /api/v1/ai/ask` with `{ question (≤ 300 characters), history? (≤ 3 earlier question/answer pairs) }`. The server stores nothing; the client sends the history it wants used.
  - **Structured replies, not native tool calling.** Workers AI's tool-calling output is poorly documented for the chosen models, so the assistant uses the same JSON-schema mode that 3c measured:
    1. A pre-check refuses advice questions ("should I…", investing, pensions, "take out a loan", "can I afford" and similar) with no model call (`source: "rule"`). Debt, loan and mortgage words alone pass, as factual questions (since the 4c fixes).
    2. **Plan:** the model gets the lookup list, today's date, the months the demo covers and the conversation (quoted as data), and returns `lookup` with 1–3 calls, `refuse` (advice or off-topic) or `clarify`. Zod checks the reply; tool names come from a fixed list, and the app checks every argument (months the demo covers, categories that exist). Month-based lookups with no month are refused rather than read as this month (since the 4c fixes).
    3. **Lookups** (`server/src/ai/assistant/lookups.ts`) run in the Worker on the synthetic demo using the shared finance engine: `monthSummary`, `spendingByCategory`, `compareMonths`, `budgetStatus`, `recurringPayments`, `savingsGoals`, `findTransactions` (≤ 10 rows). All read-only and deterministic. Each returns a title and label/value rows, which the response includes for the app to show.
    4. **Answer:** the model gets only the question (the plan's stand-alone `restated` version when given, so follow-ups read correctly) and the lookup results, and writes 1–4 sentences. They're refused if they read as advice, pass a judgement ("too much", "a concern"; since the 4c fixes) or contain any amount or percentage not shown in the results; the response then keeps the results, labelled as calculated.
  - A refusal from the model is shown in the app's own words. A question back from the model is shown only if it contains no figures and no advice.
  - About two model calls per question; logs record the outcome, reason and combined token counts, never the question.
- **As built in Phase 4b (8 Dec 2026), the Ask panel:** `src/features/ask/AskPanel.tsx`, opened from the top bar in demo mode when an API is configured. It calls `aiClient.ask` (45-second timeout, response checked against `AskAnswerSchema`), sends the last three answered turns as history, and shows each lookup's rows as a table. The conversation is React state in the app shell: never stored, and cleared when the mode changes because the shell remounts.
- **As built in Phase 5a (10 Dec 2026), the simulated bank (server only):**
  - `server/src/services/bank/`: a `BankingProvider` interface (connect, accounts, sync, disconnect) with sandbox-only `simulate`; `simulatedBank.ts` generates fictional GBP data from a seed (pure and repeatable); `simulatedBankProvider.ts` keeps each connection in KV under a SHA-256 hash of its access token, expiring after 24 hours.
  - Sync works like Plaid's `/transactions/sync`: changes arrive in numbered batches, and the cursor is the last batch the client saw, so a sync returns only what was added or modified since. Pending transactions are posted in the next batch and reported as modified.
  - **Webhooks:** the bank signs each event (HMAC-SHA256 over `<timestamp>.<body>`) and sends it to `POST /api/v1/webhooks/bank`, retrying 5xx, 429, 408 and network failures after 1 and 4 seconds (3 attempts). A Worker can't fetch its own address, so the request is handed to the app in memory; it still passes every middleware and check. The receiver verifies the raw body in constant time, refuses anything over 5 minutes old, records each event ID once (KV, 24 hours), and queues the event for `GET /bank/events`, which hands each over once. Delivery runs after the response with `waitUntil`.
  - **Idempotency:** `POST /bank/sandbox/simulate` requires an `Idempotency-Key`, scoped to the connection; a repeat returns the stored response. Connecting is not idempotent, because its response holds the access token, which would then be stored in clear.
  - **KV** (replaced by the Durable Object in 7c-1): `BANK_KV` once deployed; locally and in tests an in-memory store with the same interface (never used in production). About 4 writes per simulated burst and 1 per connection, so roughly 250 actions a day within the free 1,000 writes. KV has no transactions: simultaneous requests on one connection can overwrite each other, acceptable for a single-visitor demo.
- **As built in Phase 5b (10 Dec 2026), the simulated bank in the app (demo mode only):**
  - `src/services/api/bankClient.ts` calls the bank routes with the token in the `Authorization` header and checks every response against the shared contracts. `BankClientContext` is null without an API, which hides the feature.
  - The connection (access token, expiry, cursor, the account to import) lives in `sessionStorage` (`finance-tracker:bank-session`) through an observable store, so the Settings section, the demo reset and the mode switch agree. It is never in localStorage, backups or personal mode.
  - `src/features/bank/fromBank.ts` is a pure function from bank transactions to demo transactions: posted ones from the current account, each bank transaction ID once (the stored `source`), transfers as the transfer kind, categories from the local rules. Imports use the existing `transactionsImported` action, so the reducer is unchanged.
  - Webhook news reaches the browser by polling `GET /bank/events` every 30 seconds while the section is visible: the browser can't receive a webhook itself, so the Worker receives it and holds the event.
- **As built in Phase 5c (10 Dec 2026), CSV column mapping (browser only):** `src/features/importExport/columnMapping.ts` guesses which column holds what, reads dates in four formats and signed or split amounts, and turns each row into PencePlot's own row shape; `planImport` takes the mapping and runs every row through the existing `validateCsvRow`. The import dialog adds a "Match the columns" step for files that don't use PencePlot's column names. No storage, server or dependency change.
- **As built in Phase 5d (11 Dec 2026), finding regular payments (browser only):** `src/shared/finance/regularPayments.ts` (`findRegularPayments`, `tidyPayeeName`) is a pure part of the finance engine that finds repeating payments with no recurring item yet. The Recurring page lists them; Add fills the existing form (`suggestionToFormValues`), starting at the next expected payment. Dismissals are component state only. No storage, server or dependency change.
- **As built in Phase 7c-1 (12 Dec 2026), ready to deploy (not deployed yet; see [DEPLOYMENT.md](DEPLOYMENT.md)):**
  - **One Durable Object** (`server/src/store/`, SQLite storage, free on Workers Free) replaces the planned KV and the Rate Limiting binding. Its docs say it's free, where the binding's don't; its counts are exact, where the binding's are approximate and per location; and a write is visible at once, where KV can take 60 seconds. A single object running all day stays inside the free duration allowance.
  - `core.ts` holds the logic as plain SQL, tested on Node's built-in SQLite; `demoStore.ts` is the thin Cloudflare class around it, with an hourly clean-up alarm.
  - **AI budget** (`server/src/ai/budget.ts`): each model call reserves its worst case before it runs and is corrected from the reported usage after. A failed call keeps its reservation.
  - **Saved answers:** Month in brief and "Why?" are the same for every visitor, so the first AI answer each day is reused. Nothing a visitor typed is ever stored.
  - **Origin check** on AI and bank routes in production. It stops other websites, not other programs; the limits are the real protection.
  - **CPU:** "Worth a look" went from about 5.7 ms to 0.35 ms with the same results, because the free plan allows 10 ms a request.
  - **Warm-up (7c-2a):** `server/src/warmUp.ts` runs the main paths once while the Worker starts, on fictional data with no store, AI or log lines, because first runs are the slowest and start-up has its own 1-second limit. Cloudflare forbids responses with a body at that point, so `Response` is swapped for one without and put back before any request. A failed step is skipped and named in a warning. `src/models` no longer imports icons, which also keeps React out of the Worker.
  - Production refuses to start without the store. `AI_ENABLED=false` switches AI off.
- **Local development:** `npm run worker:dev` uses the mock provider and never contacts Cloudflare. `npm run worker:dev:ai` (the `ai` environment in `wrangler.jsonc`) adds a remote `AI` binding: Workers AI has no local simulation, so it needs the owner's free account and `wrangler login`, and uses the same free allocation. Tests and CI use the mock and make no calls.
- **Secrets:** none are needed for Workers AI. The simulated bank's webhook signing key (`WEBHOOK_SIGNING_SECRET`) is a Worker secret, in `.dev.vars` locally (ignored by git; `.dev.vars.example` shows the format), and Plaid sandbox keys (if adopted) would be too. Nothing secret goes into `VITE_*` variables.

## 6. Workers AI model shortlist (verified 2 Dec 2026)

Rates are in neurons per million tokens. The free allocation is 10,000 neurons a day.

| Model                                          | Function calling | Structured output                | Context | Input / output rate | Notes                                                                                                                                  |
| ---------------------------------------------- | ---------------- | -------------------------------- | ------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `@cf/openai/gpt-oss-20b`                       | Yes              | `response_format`                | 128K    | 18,182 / 27,273     | Cheapest tool-capable option; reasoning effort adjustable                                                                              |
| `@cf/meta/llama-4-scout-17b-16e-instruct`      | Yes              | `guided_json`, `response_format` | 131K    | 24,545 / 77,273     | Llama 4 licence                                                                                                                        |
| `@cf/mistralai/mistral-small-3.1-24b-instruct` | Yes              | `guided_json`                    | 128K    | 31,876 / 50,488     |                                                                                                                                        |
| `@cf/openai/gpt-oss-120b`                      | Yes              | `response_format`                | 128K    | 31,818 / 68,182     | Stronger, about 1.8× the cost                                                                                                          |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast`     | Yes              | JSON mode                        | 24K     | 26,668 / 204,805    | Expensive output; small context                                                                                                        |
| Excluded                                       |                  |                                  |         |                     | `qwen3-30b-a3b-fp8` and `llama-3.1-8b-instruct-fp8` are deprecated; `gemma-3-12b-it` and `hermes-2-pro` are no longer in the catalogue |

Sources: [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [model catalogue](https://developers.cloudflare.com/workers-ai/models/), [function calling](https://developers.cloudflare.com/workers-ai/features/function-calling/), [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/).

**Evaluated in Phase 3c (3 Dec 2026), see [AI_EVALUATION.md](AI_EVALUATION.md):** 32 fictional cases per model through the real task code. Recommended default `gpt-oss-120b` (joint-best parsing, all insights usable), fallback `llama-4-scout-17b-16e-instruct` (about half the neurons, fastest). `gpt-oss-20b` was ruled out: its insights took 23–54 seconds, past the Worker's 20-second timeout. Measured costs were far below the estimates: about 4–22 neurons a call.

## 7. Abuse prevention and usage limits (all £0)

| Control         | Implementation                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily AI budget | Durable Object: 8,000 neurons a day, reserved before each call and corrected after (built in 7c-1)                                                    |
| Per-IP          | Durable Object: 60 requests and 10 AI requests a minute; 40 AI requests and 20 bank connections a day. IPv6 counts per /64 (built in 7c-1)            |
| Per-session     | Anonymous random id in the browser; for example 10 AI requests per hour (easy to bypass, so a courtesy limit only)                                    |
| Request shape   | Body ≤ 8 KB; typed text ≤ 300 characters; ≤ 6 turns of history; ≤ 3 tool rounds; output token cap per route                                           |
| Concurrency     | One AI request in flight per session (client-enforced; the server limits above are the real control)                                                  |
| Exhaustion      | Return `503 AI_UNAVAILABLE` with a reason ("daily demo AI allowance used; resets 00:00 UTC"). The UI shows deterministic summaries, labelled as such. |

KV free limits are 1,000 writes a day, failing with an error when exceeded, so counters must be written sparingly (about 1–2 writes per AI request). This fits within the budget of about 40 assistant questions a day.

## 8. Change log

- **Phase 2 (3 Dec 2026):** the Worker foundation as built (section 5).
- **Phase 4a (3 Dec 2026):** the assistant route, using structured replies and server-run lookups instead of native tool calling (section 5).
- **Phase 4b (8 Dec 2026):** the Ask panel in the app (section 5).
- **Phase 4c (9 Dec 2026):** the assistant evaluated on real models (docs/AI_EVALUATION.md). gpt-oss-120b stays the model; Llama 4 Scout isn't suitable for the assistant without changes. The Ask timeout moved to `src/shared/api/contracts.ts` (`ASK_TIMEOUT_MS`) so the evaluation can check against it.
- **Phase 4c fixes (10 Dec 2026):** month-based lookups require a month; the advice rule catches debt and loan words only with advice wording; a judgement guard (`readsAsJudgement`) on assistant answers, with fallback reason `judgement`.
- **Phase 4 follow-ups (10 Dec 2026):** the plan step returns `restated`, a stand-alone version of the question, which the answer step gets instead of the original; a missing month gets its own message; more judgement phrases.
- **Phase 5a (10 Dec 2026):** the simulated bank and its webhook receiver, server only (section 5).
- **Phase 5b (10 Dec 2026):** the simulated bank in the app, demo mode only; storage v7 adds an optional `source` to transactions (section 5).
- **Phase 5c (10 Dec 2026):** CSV column mapping for files in other layouts, in the browser (section 5).
- **Phase 5d (11 Dec 2026):** regular payments found in the history and offered as recurring items, in the browser (section 5).
- **Phase 6a (11 Dec 2026):** a `/privacy` page describing what is stored and sent, driven by `STORED_ITEMS` (`src/features/privacy/storedItems.ts`), which a test keeps in step with the storage key constants.
- **Phase 6b (11 Dec 2026):** data lifecycle tests against real browser storage (`src/features/privacy/*.test.tsx`, helper `src/test/browserStorage.ts`): backup, reset and restore round trips, what Reset leaves, an inventory of every stored key against `STORED_ITEMS`, and no network requests with your own data.
- **Phase 6c (11 Dec 2026):** security review (`docs/SECURITY_REVIEW.md`); GitHub Actions pinned to commit SHAs, Dependabot config, production `npm audit` in CI; CSP adds `frame-src 'none'` and `worker-src 'none'`; `SECURITY.md`; draft privacy notice and terms in `docs/`.
- **Phase 7a (11 Dec 2026):** a local insight engine (`src/shared/finance/insights.ts`: unusual transactions, month changes, spending pace, `worthALook`) feeding a "Worth a look" section on Overview and an "Unusual" line on transaction rows. Dismissals live in memory (`src/features/insights/dismissedInsights*`), provided by the app shell.
- **Phase 7b (12 Dec 2026):** `src/shared/finance/insightExplanation.ts` turns an item into plain sentences and what it was compared with, used by "Why?" in the browser and as the only facts for `GET /api/v1/ai/explain` (demo only; the Worker recomputes the item from its own demo). Month in brief's facts gain changes from usual and what stood out. Ask gains `unusualSpending`, `whatChanged` and `spendingPace` lookups, and its suggested questions come from the demo's insights. A shared `multiplesGrounded` guard joins the figure check.

- **Revision 1 (2 Dec 2026):** initial Phase 0 proposal, with the Anthropic API, Hono or Express, and Render or Workers.
- **Revision 2 (2 Dec 2026):** zero-cost requirement. The changes are listed in section 4.
