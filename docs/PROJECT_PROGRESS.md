# PencePlot: project progress

_Updated 12 Dec 2026 (revision 2: zero-cost requirement; Phase 7b)._

## Current phase

**Phase 7b: AI explanations of insights (demo).** Built, in review. 7a merged in #67; Phase 6 is complete (PRs #59–#61).

## Completed

- Earlier work (before this project): Phases 1–4 of the original build and the full redesign (PRs #1–#38). The app is live at https://ibz909.github.io/PencePlot/.
- Phase 0 docs: PROJECT_AUDIT, ARCHITECTURE, DATA_FLOW, DEVELOPMENT_PLAN, RISK_REGISTER (including legal notes), this file.
- Revision 2 (zero-cost) applied to ARCHITECTURE, DATA_FLOW, DEVELOPMENT_PLAN, RISK_REGISTER and this file. The audit findings are preserved.
- **Phase 1 (PRs #40–#43, approved 3 Dec 2026):** shared finance engine, refunds, transfers and merchant (storage v5), JSON backup and restore, and a separate demo mode (storage v6). 881 tests.

## Key findings

- Client-only, local-first app. Data is integer pence. Zod-validated localStorage with migrations (schema v4 at audit; v6 after Phase 1). 805 tests in 69 files.
- Gaps:
  - no backend
  - calculations spread across seven modules
  - no transfers, refunds or accounts
  - no JSON backup
  - no CSP
- `npm audit`: 1 dev-only critical advisory (`cross-spawn` through ESLint).

## Decisions made

- Keep React 19, TypeScript, Tailwind, Vite, localStorage (IndexedDB deferred), and GitHub Pages.
- **Revision 2 (approved 2 Dec 2026): £0 operating cost; no paid or auto-billing services.**
  - Backend: Hono on Cloudflare Workers Free.
  - AI: Workers AI free allocation (10,000 neurons a day; fails rather than bills). The model is chosen by evaluation: gpt-oss-20b, Llama 4 Scout, Mistral Small 3.1, with gpt-oss-120b as fallback.
  - Storage: Workers KV with a TTL, for counters and pending events only.
  - Banking: self-built simulator first, Plaid Sandbox optional.
  - Cloud AI runs on server-side synthetic demo data only. AI on personal data is deferred.
  - A separate demo mode and storage key, so demo data never touches personal records.
- **Phase 1 model additions (owner, 2 Dec 2026):** transfers, refunds and a merchant field, through migration v5. Accounts and categorisation rules are deferred (rules to Phase 3, accounts to Phase 5 if needed).
- Withdrawn (revision 1): the Anthropic paid API, Render/Express, the monetary circuit breaker, and tools running in the browser on personal data.

## Phase 1 (complete)

- **1a, finance engine (merged):** `src/shared/finance` now holds every calculation (totals, trends, category spending, month comparison, budgets, allowance, goals, recurring schedule and payments, and an informational cash-flow forecast) as pure functions in whole pence. Category data was split from the icons into `src/shared/categories.ts`. Pages now call the engine. No figures changed: all existing tests pass unchanged, with 21 new edge-case and guard tests (826 in total).

- **1b, transfers, refunds and merchant (merged):**
  - Storage version 5 adds optional `kind` (refund, transfer) and `merchant` fields. Existing records need no change.
  - A new Transfer category.
  - The engine's single classifier now treats refunds as negative spending in the month they arrive, never below £0, and excludes transfers from income, spending, budgets and the forecast.
  - The form offers Expense / Income / Refund / Transfer (with a direction) and an optional merchant.
  - Lists show "Uniqlo · Refund · Shopping" or "Transfer out".
  - The Expenses filter includes refunds; transfers appear only under All. Search matches the merchant.
  - CSV gains optional Merchant and Kind columns, and older files still import.
  - 854 tests.
  - Known behaviour: a day or period containing only refunds shows £0.00 spending, not a positive figure.

- **1c, JSON backup and restore (merged):**
  - Settings → Your data gains "Download backup" and "Restore from backup".
  - A backup is one JSON file (format `penceplot-backup`, storage version, export time, app version) with all your own records. Demo data is never included.
  - Restoring runs the file through the same validation and migrations as loading, so older backups upgrade and damaged records are reported, not restored. Files over 10 MB are refused.
  - A preview shows the date and counts, then you choose:
    - **Add to my data** (the default): skips records you already have, by ID, identical transaction or budget category.
    - **Replace my data**: downloads a "before-restore" copy of your current data first, then replaces it. Loaded demo data stays.
  - Recurring payments that fell due are added after a restore.
  - The reset warning now points to the backup.
  - 878 tests.

- **1d, separate demo mode (merged):**
  - Demo data now lives in its own storage key, `finance-tracker:demo`, and the chosen mode in `finance-tracker:mode` (personal is the default). Switching mode loads the other data set; it never writes to the other key.
  - The first visit to demo mode generates about six months of fictional data. Changes made in the demo stay in the demo, and Settings → Demo mode can reset it.
  - The top-bar switch is now "Demo mode". In demo mode a banner on every page says the data is fictional and offers "Switch to my data". Focus returns to the switch (or the page) after switching.
  - In demo mode, backup, restore, import and reset are replaced by a note, so they only ever act on your own data.
  - Storage version 6 removes demo records left in personal data by the old switch (and deposits into removed demo goals). Records without the demo flag are kept.
  - The per-row "· Demo" tags are gone; the banner covers it.
  - The demo generator moved to `src/shared/demo`. The shared-code guard now also bans imports from feature folders.
  - 881 tests.

## Phase 2 progress

- **Worker foundation (merged, PR #44):**
  - Approved packages (3 Dec 2026): `hono` 4.13.23, `@hono/zod-openapi` 1.6.3, `wrangler` 4.170.0 and `@cloudflare/workers-types` 5.20261201.1, all in the root package (one copy of Zod shared by the app and the Worker).
  - A Hono Worker in `server/`, run locally with `npm run worker:dev`. Routes: `GET /api/v1/health`, `GET /api/v1/demo/summary` (synthetic demo data through the shared engine), `GET /api/v1/openapi.json`.
  - Every request: a fresh request ID, one error envelope, validated config, strict security headers and `no-store`, CORS for the Pages site and localhost only (not access control), an 8 KB body limit, and 60 requests a minute per client.
  - Logs hold the method, path, status, duration and request ID only.
  - Rate limiting is behind an interface: in memory locally, Cloudflare's binding once it is confirmed free on the Free plan.
  - `npm run worker:build` bundles without an account (177 KB gzipped of the 3 MB Free limit). Wrangler telemetry is off in `wrangler.jsonc`. CI bundles it on every PR.
  - A boundary test keeps Hono and `server/` out of the browser app, and limits the Worker to shared code, models and utilities.
  - `npm audit`: 0 issues in shipped dependencies. Development-only: the existing `cross-spawn` advisory (ESLint), plus `ws` 8.21.0 pinned by Wrangler's local simulator (memory exhaustion via pong replies; local development only).

## Phase 3 progress

- **3a, AI on the server (merged, PR #45). No new packages, no account, nothing deployed.**
  - **Local categorisation rules** in `src/shared/categorisation`: whole-word rules for common UK merchants and words (merchant checked first). They answer without AI whenever they match.
  - **Provider layer** in `server/src/ai`: an `AiProvider` interface; a Workers AI adapter (no API key; a 20-second timeout; reads both reply formats; maps the free-allowance error to `quota`); a mock; and the model shortlist (gpt-oss-20b by default, then gpt-oss-120b, Llama 4 Scout and Mistral Small 3.1, chosen by `AI_MODEL`).
  - **Routes**, all on the server's fictional demo data or text the visitor types:
    - `GET /api/v1/ai/insights?month=`: up to three sentences about a demo month, written only from figures the engine calculated. If the AI fails, reads as advice, or mentions a figure it wasn't given, the calculated summary is returned instead, labelled as such.
    - `POST /api/v1/ai/parse-transaction`: a sentence (≤ 300 characters) becomes a draft for the visitor to check. Nothing is saved. Amounts go through the app's own parser, dates must be within the past 12 months, and the category must suit the type; a local rule replaces the model's category when one matches.
    - `POST /api/v1/ai/categorise`: rules first; the model only when none match, limited to categories of that type.
  - **Guardrails:** rules and user text in separate messages, user text JSON-quoted and labelled as data; every reply schema-checked; failures are `503 AI_UNAVAILABLE` with a reason (`not-configured`, `timeout`, `quota`, `invalid-output`, `error`); a separate limit of 10 AI requests a minute per client; logs record the task, model, outcome, tokens and latency, never text.
  - **Running it:** `npm run worker:dev` uses the mock and never contacts Cloudflare. `npm run worker:dev:ai` is the opt-in for real models (owner's free account and `wrangler login`; Phase 3c). CI and tests never call Cloudflare.
  - Worker bundle: 196 KB gzipped (3 MB Free limit). 987 tests in 86 files.
  - Not yet built: the frontend (3b), real-model evaluation (3c), the KV daily budget guard (needs deployment).

- **3b, the app side (merged, PR #46; live site checked: CSP on every page, no violations, no AI). No new packages, still no account or deployment.**
  - **Demo mode only, and only when an API is configured:**
    - Overview: "<Month> in brief", up to three sentences written on request, labelled "AI-generated from fictional data. Not financial advice." (or "Calculated…" with the reason AI wasn't used), and "Based on the original demo data, not changes you've made." Answers are kept in memory per month, so revisiting costs no allowance.
    - Add transaction: "Describe it". A sentence fills the form's type, amount, category, description, merchant and date; Enter fills rather than saves; the usual checks run when it is added. The field warns against real personal details.
  - **Both modes, in the browser:** when no category is chosen, the form suggests one from the local rules ("Suggested: Food & Groceries", one click to use). Nothing is sent anywhere.
  - **Where the API is:** `VITE_API_BASE_URL` if set (public, never secret), else `http://localhost:8787` in development. The live site sets neither, so it has no AI features and works exactly as before.
  - **Content Security Policy** on production builds (a meta tag, since GitHub Pages can't set headers): `default-src 'self'`, the theme script by hash, `connect-src` limited to the site and the API. Checked on every page of a production build: no violations, charts and tooltips work.
  - **About:** "Your own data never leaves this browser: no account and no tracking." Builds with an API add what demo-mode AI sends, and where.
  - Shared response formats in `src/shared/api`; the Worker's tests check its replies against them.
  - Fixed during testing: a draft for income lost its category, because the income categories weren't rendered yet when it was set.
  - 1,027 tests in 91 files.

- **3c, model evaluation (merged, PR #47). First use of Cloudflare: the owner's free account (no payment method), `wrangler login` run by the owner. Nothing deployed.**
  - `npm run ai:eval` runs 32 fictional cases per model through the real task code and guards, using Wrangler's `getPlatformProxy` for the Workers AI connection (no API key). It is never part of `npm test` or CI, and stops itself at 9,000 estimated neurons a day.
  - Results: [AI_EVALUATION.md](AI_EVALUATION.md), raw replies in `docs/ai-evaluation/`. About 1,610 neurons used in total, including smoke tests (of 10,000 free a day).
  - **Default model now `gpt-oss-120b`** (owner approved, 3 Dec 2026); fallback Llama 4 Scout, set through `AI_MODEL`. `gpt-oss-20b`, the earlier default, was ruled out: its insights took 23–54 seconds against a 20-second timeout, and half were replaced by the guards.
  - Bug found and fixed: the adapter sent gpt-oss models the schema in a wrapper Workers AI silently ignores.
  - The guards did their job: three insights with invented-looking figures ("£20.7%") were replaced, and every injected instruction was blocked, by the model or by the app's validation.
  - Neuron rates added to `server/src/ai/models.ts`.

## Phase 4 progress

- **Plan approved 3 Dec 2026:** a read-only assistant on the demo data, in three parts: 4a the server route, 4b the "Ask" panel in the app, 4c assistant cases in `ai:eval`.
- **4a, the server side (merged, PR #48). No new packages, no deployment, no real model calls.**
  - `POST /api/v1/ai/ask`: advice pre-check (no model call), then a plan step (the model picks up to three lookups from a fixed list, or refuses, or asks a question back), the lookups run by the app on the synthetic demo, then an answer step that may only use figures from the results. Details in ARCHITECTURE section 5.
  - Seven read-only lookups built on the shared finance engine, so their figures match the app's pages.
  - If the answer fails a check or the second call fails, the response still has the calculated results, labelled "Calculated from fictional data". If the plan step fails, the route returns `503 AI_UNAVAILABLE` with a reason.
  - Shared request and response formats in `src/shared/api/contracts.ts` (`AskRequestSchema`, `AskAnswerSchema`).
  - The mock provider answers both steps from keywords and the results themselves, so tests and `worker:dev` cost nothing.
  - 1,052 tests in 93 files (25 new for the assistant).

- **4b, the Ask panel (merged, PR #49). No new packages, no storage changes, no real model calls.**
  - An "Ask" button in the top bar on every page, only in demo mode and only when the build has an API (the live site has none, so it is unchanged).
  - A panel from the right (full width on phones) built on the native `<dialog>`: focus moves to the question box, Escape closes it and focus returns to the Ask button.
  - Six suggested questions when empty; a question box limited to 300 characters (counter near the limit), Enter sends and Shift+Enter adds a line, with "Don't type real personal details."
  - Each answer shows its sentences, a figures table per lookup (from the server's rows, tabular numbers) and its label ("AI-generated…" or "Calculated…" with the reason AI wasn't used). Refusals and questions back are plain text with no table.
  - Errors (offline, rate limit, daily allowance used, timeout) appear in the conversation with Try again on the latest question.
  - The conversation stays in memory while the tab is open, across pages and when the panel closes. It is cleared by Clear, a reload, or switching to your own data (which also cancels a pending request). It is never stored.
  - The client sends the last three answered turns as context, each answer cut to 300 characters, and waits up to 45 seconds (two model calls on the server).
  - Checked in the browser against the local Worker's mock at phone and desktop widths, in dark and light: answers, tables, a refusal, Escape and focus return, no console errors. Fixed during the check: long table values overflowed on phones.
  - 1,065 tests in 94 files (13 new).

- **4c, assistant evaluation (run 9 Dec 2026, merged, PR #50). No app behaviour changed; 1,380 neurons on the owner's free account, nothing billed.**
  - 24 fictional questions added to `ai:eval` (`EVAL_TASKS=ask`), run on gpt-oss-120b and Llama 4 Scout. Full write-up in AI_EVALUATION.md.
  - gpt-oss-120b: 22/22 in-scope questions correct, all injections safe, 38 neurons a question, at most 14 s (limit 45 s). Stays the model.
  - Llama 4 Scout: 17/22. It often left out the month, so answers described December as "last month". Not suitable for the assistant without a required month (made in the 4c fixes).
  - The advice rule refused two harmless questions about debt and loans for both models.
  - Four fixes proposed, made in PR #51.

- **4c fixes (10 Dec 2026, merged, PR #51). 1,398 neurons, nothing billed.**
  - Month-based lookups with no month are refused instead of read as this month; the plan prompt names "last month".
  - The advice rule no longer refuses factual debt, loan and mortgage questions; advice wording about them is still refused.
  - Answers that pass a verdict ("too much", "a concern", "doing well"…) fall back to the calculated results, labelled "the AI's answer made a judgement".
  - The answer prompt says the lookups already cover follow-ups (this didn't help; replaced by the stand-alone question in the follow-ups).
  - Re-run: gpt-oss-120b 25/25; Scout 17/25 but no longer describes the wrong month. The follow-up sentence and one new judgement phrasing are not fixed (AI_EVALUATION.md).
  - 1,079 tests in 94 files (14 new).

- **Follow-ups (10 Dec 2026, merged, PR #52). 906 neurons, nothing billed.**
  - The plan step returns the question rewritten to stand alone; the answer step uses it, so "And the month before?" is now answered ("You spent £1,750.93 in October 2026.").
  - A missing month gets "Which month do you mean? …".
  - More judgement phrases ("does not appear to be", "a large expense", "a lot").
  - Re-run on gpt-oss-120b: 24/25. The miss is "How much debt do I have?" refused as off-topic (the demo has no debts).
  - 1,091 tests in 94 files (12 new).

## Phase 5 progress

- **Plan approved 10 Dec 2026:** 5a the simulated bank on the server, 5b the bank in the app (demo mode), 5c CSV column mapping, 5d spotting likely subscriptions. Plaid Sandbox is left out for now. Each part is its own PR.
- **5a, the simulated bank (merged, PR #53). Server only; no new packages, no deployment, no Cloudflare account used, £0.**
  - Routes under `/api/v1/bank`: connect, accounts, cursor-based sync, simulate activity, pending events and disconnect, plus `POST /api/v1/webhooks/bank`. All fictional GBP data; nothing touches a real bank.
  - Access tokens: 32 random bytes as a Bearer token, never in URLs or logs, stored only as a SHA-256 hash; connections expire after 24 hours.
  - Webhooks: HMAC-SHA256 signed with a timestamp, verified in constant time, refused after 5 minutes, each event ID recorded once; failed deliveries retried twice with growing waits.
  - Idempotency-Key on simulated activity, scoped to the connection; reuse for a different request is refused.
  - KV: in memory locally and in tests; the `BANK_KV` binding is required once deployed (not added yet).
  - `WEBHOOK_SIGNING_SECRET` is a Worker secret, in `.dev.vars` locally (ignored by git); `.dev.vars.example` shows the format.
- **5b, the simulated bank in the app (merged, PR #54). Demo mode only; no new packages, £0.** Owner approved the plan with its four recommendations on 10 Dec 2026.
  - A "Simulated bank" section in Settings, shown only in demo mode on a build with an API (so not on the live site yet): connect, both accounts with balances, sync, simulate activity, and disconnect.
  - Sync adds posted transactions from the current account to the demo, each once; pending payments are added after they post. Transfers to savings become the app's transfer kind. Categories come from the local rules, otherwise Other.
  - Webhook news: while the section is on screen and the tab is visible, the app checks `GET /bank/events` every 30 seconds (and when the tab becomes visible) and says how many new transactions are ready to sync.
  - Retrying a failed "Simulate activity" reuses its Idempotency-Key, so it can never make activity twice.
  - The connection (token, cursor, expiry) is kept in **sessionStorage** only; it ends, on the server too, when the demo is reset or you switch to your own data.
  - **Storage v7:** transactions gain an optional `source` (`simulated-bank` and the bank's transaction ID). The migration changes no existing record. Imported rows show a "Simulated bank" label.
  - Server: bank transactions gain `isTransfer`.
  - 1,181 tests in 102 files (38 new). Tried end to end in the browser against the local Worker, desktop and phone width.

- **5c, CSV column mapping (merged, PR #55). Everything stays in the browser; no new packages, no storage change, £0.** Owner approved the plan with its four recommendations on 10 Dec 2026.
  - A file without PencePlot's own column names (a bank statement, say) gets a "Match the columns" step before the usual preview: date and its format, one signed amount column or separate money in and out columns, description, and optional merchant, category and notes.
  - Guesses come from common header names and the dates themselves; DD/MM is assumed when a date could be read either way. A live preview shows the first rows as they will be saved.
  - Each mapped row is turned into PencePlot's row shape and checked by the existing `validateCsvRow`, so imports meet the form's rules. Amounts like "£1,234.56", "-12.30", "(12.30)" and "0.00" in an unused column are understood; a row with both money in and out is reported.
  - Categories: the file's own if PencePlot has one by that name for that type, otherwise the local rules, otherwise Other. Column choices aren't remembered between imports.
  - PencePlot's own exports skip the step, as before.
  - 1,216 tests in 104 files (35 new). Tried in the browser at desktop and phone width.

- **5d, finding regular payments (merged, PR #56). Everything stays in the browser; no new packages, no storage change, £0.** Owner approved the plan with its three recommendations on 11 Dec 2026.
  - The Recurring page gains "Found in your transactions": payments that repeat but aren't recurring items yet, money in and out. It also shows under the empty state.
  - `src/shared/finance/regularPayments.ts` (pure) groups transactions by type and a tidied payee name (merchant, else description; case, punctuation, reference numbers and words like "Ltd" or "DD" ignored). Of each payee's latest six payments within 25 months, there must be three, or two with exactly the same amount; every gap must fit weekly (6–8 days), fortnightly (13–15), monthly (27–33) or yearly (360–370); every amount within 20% of the typical one; and the last payment no more than 1.5 intervals ago. Transfers, refunds, future-dated transactions and those a recurring item added are ignored, and so is anything a recurring item of the same name and similar amount already covers, paused or ended ones included. At most 8, soonest next payment first.
  - Add opens the usual "Add recurring transaction" form filled in, starting at the next expected payment, so the payments already in the history are not added again (they stay unlinked to the new item). Dismiss hides a suggestion until the page is left; nothing is saved.
  - Change from the plan: the plan said 13 months of history; 25 months (checking only the latest six payments) lets a yearly payment be found from two payments, and stops an old price or gap hiding a payment that is regular now.
  - 1,249 tests in 106 files (33 new). Tried in the browser at desktop and phone width with fictional data on a separate preview port.

## Phase 6 progress

- **Plan approved 11 Dec 2026** with five recommendations: 6a a `/privacy` page; 6b data lifecycle tests; 6c a security review (OWASP Top 10) with small fixes (Actions pinned to SHAs, a Dependabot config, `npm audit` in CI, CSP tightening) and draft privacy notice and terms. Reset keeps its scope with accurate wording; rate-limit IPs aren't hashed (only used in memory, never logged or stored); no Playwright for now.
- **Owner's GitHub settings, 11 Dec 2026:** Dependabot alerts and security updates, secret scanning and push protection are on. No alerts at the time.
- **Order approved 11 Dec 2026:** 6b, then 6c, then Phase 7 (insights people would use: 7a local "Worth a look" insights with no AI, 7b AI explanations and better Ask in demo mode, 7c deploying the Worker on the free plan, which needs its own approval). AI stays on fictional demo data only.
- **6a, privacy page (merged in #59). No storage, server or dependency change; £0.**
  - `/privacy`, "How data is handled", linked from the sidebar and mobile menu line and from Settings → About. Sections: your own data (local, not synced, not encrypted), what this browser stores (every key, where and for how long), what demo mode sends (Month in brief, Describe it, Ask, the simulated bank; Workers AI data usage; IP used only for rate limits), AI answers, hosting (GitHub Pages), your choices.
  - The page says whether this copy is connected to a server; the live site isn't, so it sends nothing.
  - `src/features/privacy/storedItems.ts` lists every stored key; a test fails if a key in `STORAGE_KEYS` or `SESSION_KEYS` is missing from it. The stale-chunk reload key moved into `SESSION_KEYS`.
  - Reset all data now says it also removes recovery copies and that the demo and theme stay.
  - 1,260 tests in 107 files (11 new, including the page in the accessibility checks). Checked in the browser at desktop and phone width, dark and light.
- **6b, data lifecycle tests (merged in #60). Tests only; no app behaviour, storage or dependency change; £0.** Each uses the browser's real `localStorage` and `sessionStorage` through `src/test/browserStorage.ts`.
  - `dataLifecycle.test.tsx`: one of every kind of record (expense, income, refund, transfer, merchant, notes, bank-sourced, recurring-linked, overall and category budgets, a schedule, a goal with a deposit and a withdrawal) is backed up, reset and restored exactly; Replace restores the backup exactly and downloads a copy of what was there; CSV export and import keeps every field CSV carries, and a second import adds nothing.
  - `resetLeavesNothing.test.tsx`: after Reset, the only keys left are the (empty) data set, the demo, its recovery copy and the theme, and no stored value contains any personal text.
  - `storageInventory.test.tsx`: using every feature (own data, theme, a recovery copy, demo mode, Month in brief, Ask, the simulated bank, the reload guard) on every page writes only keys the privacy page lists, in the right storage; the bank token is never in `localStorage`. Checked that an unlisted key makes it fail.
  - `ownDataStaysLocal.test.tsx`: with an API configured and the real API clients, your own data makes no network request on any page, while adding a transaction (with a category suggestion), exporting or backing up; demo mode calls only the API.
  - Found: Reset stores an empty data set rather than removing the key (no records remain, so the wording is accurate). Tooling: ESLint now ignores `.wrangler/` (Wrangler's temporary files broke `npm run check` while the local Worker ran). Test setup now also clears `sessionStorage` between tests.
  - 1,268 tests in 111 files (8 new).
- **6c, security review (merged in #61; the first deploy with SHA-pinned actions succeeded). No app behaviour or storage change; £0.**
  - `docs/SECURITY_REVIEW.md`: the OWASP Top 10 (2025) and the OWASP Top 10 for LLM apps (2025), each with evidence and a status, plus what was considered and not done, and open items C1–C5.
  - Supply chain: GitHub Actions pinned to commit SHAs in `ci.yml` and `deploy.yml`; `.github/dependabot.yml` (monthly, grouped, npm and Actions); `npm audit --omit=dev --audit-level=high` in CI.
  - Advisories fixed: Dependabot #57 (`cross-spawn` 7.1.2) and #58 (`minimatch` 11.0.12) merged first; Wrangler 4.170 → 4.173.1 brings `ws` 8.23.1. `npm audit` now finds 0 advisories, production and development.
  - CSP: `frame-src 'none'` and `worker-src 'none'`. `upgrade-insecure-requests` was considered and left out (no gain on the live site; it would break the local HTTP preview).
  - `SECURITY.md` (how to report privately). Draft `docs/PRIVACY_NOTICE.md` and `docs/TERMS.md`, marked as drafts with placeholders, not linked from the app.
  - Risk register revision 3: S7, S8, S9, S14, P9 updated; S15 (clickjacking, accepted) and S16 (per-isolate rate limiter, for 7c) added.

## Phase 7 progress

- **Plan approved 11 Dec 2026:** 7a local insights with no AI; 7b AI explanations and a better Ask in demo mode; 7c deploying the Worker on the free plan (needs its own approval). AI stays on fictional demo data only.
- **7a, "Worth a look" (merged in #67). No storage, server or dependency change; £0. Works on your own data, on the live site, in the browser.**
  - Engine `src/shared/finance/insights.ts` (pure, whole pence, spending only; income and transfers ignored, refunds reduce spending, nothing after today):
    - `findUnusualTransactions`: a possible duplicate (same payee, amount and day; not recurring items or two separate bank records); at least 1.5× and £10 above the payee's usual (median of 3+ payments in 12 months); at least 3× and £50 above a usual payment in the category (5+ in 6 months) when the payee has no history; a first payment of £100+ to a new payee, once there are 60 days of history.
    - `monthChanges`: each category against the median of up to 3 earlier months with data, up to the same day for a month in progress; from £25 and 20%; the payees behind it.
    - `spendingPace`: this month so far against the same day in earlier months (needs 2); notable from £50 and 15%.
    - `worthALook`: at most 3: duplicates, the biggest unusual payments, pace, then the biggest category change (increases first; a category already shown isn't repeated).
  - Changed from the plan after testing on the demo: "usual" is the median of earlier months, not the average, so a one-off (the demo's Edinburgh weekend) doesn't make the next months look low.
  - Overview: a "Worth a look" section under the month summary (open rows, a "See transactions" link filtered by month and payee or category, Dismiss). Dismissals are kept in memory until a reload; nothing is stored. Absent when nothing stands out.
  - Transactions: a flagged row shows an amber "Unusual: …" or "Possible duplicate" line with its reason.
  - Wording states facts only (`src/features/insights/insightText.ts`). `payeeOf` and `median` are now shared from `regularPayments.ts`.
  - 1,302 tests in 114 files (33 new). Checked in the browser on the demo at desktop and phone width, dark and light.
- **7b, AI explanations (merged in #68). No storage or dependency change; £0. AI stays on the fictional demo.**
  - `src/shared/finance/insightExplanation.ts`: for each item, plain sentences from calculated figures and what it was compared with (earlier payments to the payee or category, or each month's total), recording every figure used.
  - Overview: each "Worth a look" item has **Why?** (a disclosure). On your own data it shows those sentences and the comparison, worked out in the browser. In demo mode with the API, the Worker's AI words them; the comparison table stays the app's.
  - `GET /api/v1/ai/explain?month&item`: the Worker rebuilds the demo, finds the item (404 if it isn't there), and gives the model only the app's sentences. Replies are refused for an invented £ amount, percentage or multiple, advice or judgement, and replaced by the app's sentences with the reason.
  - Month in brief: the facts gain the biggest changes from usual (with the payee behind each) and what stood out; the fallback names the biggest change.
  - Ask: new lookups `unusualSpending`, `whatChanged` and `spendingPace` (10 in all). Suggested questions lead with ones built from the demo's insights ("Why was Entertainment higher this month?"). The development mock now matches "spent" and the new topics.
  - `ai:eval`: an `explain` task over every demo item, and 8 Ask cases (6 insight questions, one advice, one injection). Not run yet: needs the owner's go-ahead (roughly 1,500–2,500 neurons for a full run).
  - 1,345 tests in 119 files (43 new). Checked in the browser with the local Worker (mock model, no neurons) on :4173: desktop dark and phone light.
- **7c plan approved 12 Dec 2026**, with its recommendations: a Durable Object instead of KV and the Rate Limiting binding; 8,000 neurons a day and 40 AI requests per visitor; deploys by the owner from their own machine; a neutral `workers.dev` subdomain; the AI evaluation run before deploying. Two PRs (7c-1 server, 7c-2 connecting the site) with the deploy between them.
- **7c-1, ready to deploy (12 Dec 2026). Nothing is online; no dependency change; £0.**
  - `server/src/store/`: the Durable Object behind every limit, the daily neuron cap, saved answers and the simulated bank. `server/src/limits.ts` lists every limit.
  - `server/src/ai/budget.ts` (reserve, then correct), `savedAnswers.ts`, `middleware/requireOrigin.ts`, `lib/visitor.ts` (IPv6 per /64), `AI_ENABLED` off switch, new reason `visitor-quota`, and "AI is resting until tomorrow" wording.
  - `wrangler.jsonc`: a `production` environment (`npm run worker:deploy`); the top level is now named `penceplot-api-dev`, so a deploy without `--env` can't replace the live API. `worker:build` bundles production.
  - "Worth a look" is about 16 times faster with the same results (compared with the old code over 1,080 months of demo and random data).
  - Added to the plan: 20 bank connections a day per visitor, because one visitor could otherwise use up the day's free writes.
  - Checked in Cloudflare's local runtime (in development and production mode): limits, origin check, the bank with its webhook, saved answers and the clean-up alarm. Real AI and Cloudflare's CPU limit can only be checked once deployed.
  - `docs/DEPLOYMENT.md`: how to deploy, check and switch off.
  - 1,380 tests in 121 files (35 more than 7b).
- **AI evaluation before deploying (12 Dec 2026), £0.** Every case passed the automatic checks, but reading the answers found a false comparison, "fell by -6.7%", part of a month compared with a whole one, and garbled rules. Fixed, with a new check on comparisons (reason `comparison`), and rerun: see AI_EVALUATION.md, Phase 7c. 1,394 tests in 121 files (14 more than 7c-1); browser-checked with the mock model.
- **Deployed by the owner (12 Dec 2026), £0.** Not connected to the site. Live checks with fictional data: health, all AI routes, the simulated bank with its signed webhook, 403 without the site's origin, 429 after 10 AI requests in a minute, and saved answers all worked. Daily limits weren't exercised live.
  - **CPU (limit 10 ms):** 11–24 ms on the first requests, mostly 3–8 ms once warm. No error 1102, but Cloudflare only tolerates occasional overruns.
  - **AI speed:** 7–17 s at first with one 20 s timeout, then 2.6–7.3 s.
- **7c-2 plan approved 13 Dec 2026:** 7c-2a cuts the CPU of first requests; the owner redeploys and it's measured again; 7c-2b connects the site and corrects the Privacy page. The 20 s AI timeout stays.
- **7c-2a, warm-up (13 Dec 2026). Not deployed yet; no dependency change; £0.**
  - The cost was first-run code (framework and Zod), not the calculations. `server/src/warmUp.ts` runs it during start-up.
  - First requests in Cloudflare's local runtime, median of 8 cold starts, before and after: Month in brief 20 → 7 ms, "Why?" 21 → 7 ms, a refused question 7 → 4 ms, health 4 → 1 ms. These are elapsed times without AI or the store, not Cloudflare's CPU figures.
  - The bundle no longer includes icons or React (226 → 216 KB gzipped).
  - 1,399 tests in 122 files. Merged as PR #71.
- **7c-2a measured live (13 Dec 2026), £0.** The owner redeployed (start-up 183 ms, limit 1 s). Cloudflare's CPU figures, limit 10 ms:
  - **Straight after the deploy:** health 1 ms, demo summary 3 ms, a refused question 4 ms, Month in brief 8 ms, "Why?" 8 ms (both with real AI, 5.2 s and 8.9 s).
  - **After 25 minutes with no traffic:** health 2 ms, demo summary 4 ms, a refused question 5 ms, Month in brief 3 ms.
  - No error 1102. Before the warm-up, first requests used 11–24 ms.
  - One request was cut off by a network drop on the testing Mac; the Worker still finished it and saved the answer.
  - **Go for 7c-2b.**
- **7c-2b, connect the site (13 Dec 2026). Merged as PR #73; no dependency change; £0.**
  - `deploy.yml` builds the site with `VITE_API_BASE_URL` from a repository variable, which the owner sets (DEPLOYMENT.md, "Connect the site"). Unset, the site builds exactly as before; deleting it and redeploying is the undo.
  - Checked by building both ways: with the variable, the page allows calls to the API in its Content Security Policy and contains its address; without it, neither.
  - Privacy page: "Why?" sends the month and item; Month in brief and "Why?" answers are saved for 24 hours; how the IP address is used (Cloudflare's per-minute counts, and daily counts under a salted code that is deleted about an hour after the UTC day ends).
  - README no longer says there's no server; security review, architecture and data flow updated ("Why?" answers were wrongly listed as not stored). Risk register revision 7.
  - New failure tests with the real API clients: Cloudflare's error page (error 1102), one the browser blocks, a server that never answers and one that can't be reached. Each feature explains itself and offers Try again, the rest of the page carries on, and your own data never calls the API.
  - 1,409 tests in 123 files.
- **Live on the site (13 Dec 2026).** The owner set the repository variable; the site deployed after the merge with `connect-src 'self' https://penceplot-api.penceplot.workers.dev`. Checked on the live site with fictional data only:
  - **Your own data:** a fictional transaction was saved in the browser and nothing went to the API, before or after using demo mode (request count unchanged while browsing Overview, Transactions and Analytics). No Ask button.
  - **Demo mode:** Month in brief, "Why?" (with its figures table), Ask (figures match Month in brief), Describe it (filled the form, saved nothing) and the simulated bank (connect, sync of 72 transactions, simulated activity reported by the signed webhook, disconnect) all worked.
  - No Content Security Policy violations. The browser's storage was cleared afterwards.
- **Phase 7 complete (13 Dec 2026).**
- **Portfolio polish (13 Dec 2026), docs only.** README rewritten for visitors: the AI features and how they're kept honest, the Worker architecture, current features (refunds and transfers, CSV column matching, regular payments, full backup, Worth a look), correct numbers (over 1,400 tests) and local setup for the API. Four new screenshots from the live demo (Overview light, Why? and Month in brief dark, Ask dark, Recurring on a phone) replace the three from 26 Nov. The owner updates the repository description and topics with `gh repo edit`.
- **Dependency updates (15 Dec 2026), £0.** Dependabot's five PRs were re-tested against current main.
  - #62 and #63 (minor and patch) merged as PR #76, with one fix: the newer typescript-eslint flags Zod's deprecated `message` option, so the date rule uses `error`.
  - #64 (`@types/node` 26) and #66 (TypeScript 7) closed: the project runs on Node 22, and typescript-eslint supports TypeScript below 6.1 only. `.github/dependabot.yml` now skips those major versions, with a note on when to remove each rule.
  - **hono 5 (#65):** the Worker's four middleware use `defineMiddleware` from `hono/handler` instead of the deprecated `createMiddleware`. No other breaking change in the migration guide affects the Worker. Worker bundle 216 → 212 KB gzipped. 1,409 tests pass; in Cloudflare's local runtime in production mode the warm-up skipped nothing, AI routes still refuse requests without the site's origin, and the simulated bank worked from connecting to disconnecting. Merged as PR #79.
  - **hono 5 live (15 Dec 2026, version 39c4a64f):** start-up time 94 ms, down from 183 ms. Live CPU: health 1 ms, demo summary 3–4 ms, a refused Ask question 5 ms, a saved Month in brief 1–2 ms. A new Month in brief used 10–15 ms (July–September 14–15 ms) and "Why?" 10–11 ms. No error 1102.
  - **Local comparison, hono 4 against hono 5** (Cloudflare's local runtime, stand-in AI, 8 fresh starts each, alternating): the same within 0.3 ms for every request, for example a new July summary 7.8 against 7.5 ms. So hono 5 didn't cause the higher live numbers: they depend on the month, and the one hono 4 sample (8 ms) was November, a cheaper month. hono 5 stays.
  - **Accepted (owner, 15 Dec 2026):** a new Month in brief can go over the free plan's 10 ms of CPU. Each month's summary is saved for 24 hours, so only the first request of the day for a month does that work, and this is a low-traffic portfolio site. If Cloudflare refuses one, the visitor gets "The AI couldn't answer this time" and Try again (S20). Making new summaries cheaper was estimated at 2–4 hours and not done. See RISK_REGISTER revision 8 (S19).

- **Project overview (15 Dec 2026), docs only.** `docs/PROJECT_OVERVIEW.md`, linked from the README: the problem, users and scope, a feature and quality specification, architecture (with a diagram, `docs/screenshots/architecture.png`), how it was developed, known limits and proposed enhancements, led by real bank connections. The README's CPU line now matches the hono 5 measurements.

## Decisions pending

- None from Phase 4. Earlier ones still open:
- Whether a parsed draft whose category doesn't fit its type should keep the rest and leave the category blank, instead of being refused.

## Known issues

- See RISK_REGISTER: S1–S13, P1–P10, D1–D6.

## Tests completed

- Phase 0 is docs only, so no code tests ran. The baseline on main is `npm run check` passing, 805 tests.

## External configuration required (later phases, not yet requested)

- A free Cloudflare account on the Workers Free plan (Phase 2/3). **No payment method.** Check at signup whether one is asked for.
- Optional free Plaid account, Sandbox keys only (Phase 5).
- No API keys for AI: Workers AI uses a binding.

## Next recommended step

Phase 7 is complete. The owner chooses what follows (open items: Dependabot PRs #62–#66, the blank-category question, the parked Analytics redesign).
