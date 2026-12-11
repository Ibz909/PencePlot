# PencePlot: security review

_Phase 6c, 11 Dec 2026. Reviewed against the OWASP Top 10 (2025) and the OWASP Top 10 for LLM Applications (2025). This is a self-review by the project's developer, not an independent audit or penetration test._

## Scope and shape of the system

| Part           | Where                            | Holds personal data?                                |
| -------------- | -------------------------------- | --------------------------------------------------- |
| Web app        | GitHub Pages (static files)      | Yes, but only in the visitor's own browser storage  |
| API Worker     | `server/`, local only for now    | No: fictional demo data only                        |
| Simulated bank | Inside the Worker, KV with a TTL | No: generated, fictional accounts                   |
| Workers AI     | Cloudflare, called by the Worker | No: fictional demo data and the visitor's demo text |
| CI and deploy  | GitHub Actions                   | No                                                  |

The live site has no server, no accounts and no cookies. The Worker isn't deployed yet (Phase 7c), so today its attack surface is a developer's own machine. The review still covers it as if deployed, because that's the next step.

Evidence that the privacy claims hold is in tests: `src/features/privacy/*.test.tsx` (Phase 6b) checks the stored keys, what Reset leaves, backups and that your own data makes no network request.

## OWASP Top 10 (2025)

Status: **OK** (addressed), **Partly** (addressed with a known gap), **N/A** (doesn't apply), **Open** (still to do).

| #   | Risk                                   | Status | How it applies here                                                                                                                                                                                                                                                                                                                                    |
| --- | -------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A01 | Broken access control                  | OK     | No user accounts. Each simulated-bank connection is reached only with its own random bearer token (`server/src/routes/v1/bank.ts`), stored server-side only as a SHA-256 hash (`simulatedBankProvider.ts`), expiring after 24 hours. CORS is treated as a browser policy, never as access control (`server/src/app.ts`, risk S9).                      |
| A02 | Security misconfiguration              | Partly | Worker: `secureHeaders` with `default-src 'none'` and `frame-ancestors 'none'`, `no-store`, `no-referrer`, 405s for wrong methods, refusal to run with invalid config (`middleware/config.ts`). App: a meta CSP (`build/csp.ts`). **Gap:** GitHub Pages can't send response headers, so the site has no `frame-ancestors` or HSTS of its own (see C1). |
| A03 | Software supply chain failures         | OK     | Lockfile with `npm ci`; few runtime dependencies; Dependabot alerts and security updates; monthly grouped version updates (`.github/dependabot.yml`); `npm audit --omit=dev --audit-level=high` in CI; every GitHub Action pinned to a full commit SHA. Audit on 11 Dec 2026: 0 advisories, production and development.                                |
| A04 | Cryptographic failures                 | OK     | HTTPS everywhere (GitHub Pages, workers.dev). Webhooks signed with HMAC-SHA-256 and checked in constant time with `crypto.subtle.verify`, with a 5-minute timestamp window (`lib/hmac.ts`). Tokens from `crypto.getRandomValues`. Local data isn't encrypted; the privacy page says so plainly.                                                        |
| A05 | Injection                              | OK     | No SQL or shell. Every request body and query is validated with Zod (`@hono/zod-openapi`), with length limits and an 8 KB body cap. React renders text only (no `dangerouslySetInnerHTML` anywhere). CSV export neutralises formula injection (`protectFormula`). Prompt injection: see LLM01.                                                         |
| A06 | Insecure design                        | OK     | Privacy by design: personal data never leaves the browser (tested). AI and the bank work only on fictional data. The finance engine, not the model, calculates every figure.                                                                                                                                                                           |
| A07 | Authentication failures                | N/A    | No accounts or passwords. The bank's bearer tokens are covered under A01. Never collects real banking credentials.                                                                                                                                                                                                                                     |
| A08 | Software or data integrity failures    | OK     | Deploy runs only after CI passes on that exact commit (`deploy.yml`). Backups are validated and migrated before use; damaged stored data is copied aside, never overwritten. Webhooks are signed and deduplicated by event ID. Bank writes use idempotency keys.                                                                                       |
| A09 | Security logging and alerting failures | Partly | One structured line per request with a request ID, status and timing, and never bodies, headers, query values or IPs (`lib/logger.ts`). **Gap:** no alerting; acceptable for a portfolio project, to be looked at with 7c.                                                                                                                             |
| A10 | Mishandling of exceptional conditions  | OK     | One error envelope; unexpected errors return only a request ID, with no message or stack (`app.ts` `onError`). AI failures fall back to calculated rows. Storage failures are reported, never thrown. Rate-limit and size errors have their own codes.                                                                                                 |

## OWASP Top 10 for LLM applications (2025)

| #     | Risk                             | Status | How it applies here                                                                                                                                                                                                                                                                                       |
| ----- | -------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM01 | Prompt injection                 | OK     | Visitors can type demo text (Describe it, Ask). The model can only choose from 7 read-only lookups over fictional data, with checked arguments (`ai/assistant/lookups.ts`), and its output must match a JSON schema. The worst outcome is a wrong or unhelpful answer about fictional data.               |
| LLM02 | Sensitive information disclosure | OK     | The model never sees personal data: it's never sent (tested in `ownDataStaysLocal.test.tsx`). Prompts and replies are never logged.                                                                                                                                                                       |
| LLM03 | Supply chain                     | OK     | Models run on Cloudflare Workers AI, chosen by a recorded evaluation (`docs/AI_EVALUATION.md`). Licences noted in risk P10.                                                                                                                                                                               |
| LLM04 | Data and model poisoning         | N/A    | No training or fine-tuning; no retrieval store.                                                                                                                                                                                                                                                           |
| LLM05 | Improper output handling         | OK     | Output is schema-checked, rendered as plain text, checked for advice and judgement wording (`ai/guards.ts`), and every figure must match a calculated one (`isGrounded`), else calculated rows are shown instead. Describe it fills a form and never saves.                                               |
| LLM06 | Excessive agency                 | OK     | Read-only: no tool can change data, send anything or call out.                                                                                                                                                                                                                                            |
| LLM07 | System prompt leakage            | OK     | Prompts hold no secrets, so leaking one reveals nothing sensitive.                                                                                                                                                                                                                                        |
| LLM08 | Vector and embedding weaknesses  | N/A    | No embeddings or vector store.                                                                                                                                                                                                                                                                            |
| LLM09 | Misinformation                   | Partly | Grounding stops invented figures; wording may still be imperfect. Every answer carries "AI-generated from fictional data. Not financial advice."                                                                                                                                                          |
| LLM10 | Unbounded consumption            | Partly | Requests per IP per minute (60, and 10 for AI), input length limits, an 8 KB body cap and timeouts. On the free plan, calls past the daily allowance fail, and nothing is billed. **Gap:** the fallback limiter is per isolate once deployed, and there's no daily cap yet. Both are part of 7c (see C3). |

## Changes made in 6c

- **GitHub Actions pinned to commit SHAs** in `ci.yml` and `deploy.yml`, each with its version as a comment. Dependabot keeps the pins up to date.
- **`.github/dependabot.yml`:** monthly, grouped version updates for npm (development and production separately) and GitHub Actions. Security updates still arrive immediately.
- **CI audit step:** `npm audit --omit=dev --audit-level=high`. It fails on a high or critical advisory in anything that ships to visitors. Development-only advisories are left to Dependabot.
- **Advisories fixed:** `cross-spawn` 7.1.2 (#57), `minimatch` 11.0.12 (#58), and Wrangler 4.173.1, which brings `ws` 8.23.1. This settles the earlier open decision about overriding `ws`.
- **CSP:** `frame-src 'none'` and `worker-src 'none'` added (`build/csp.ts`, with tests).
- **`SECURITY.md`:** how to report a vulnerability privately, and what's in scope.

## Considered and not done

- **`upgrade-insecure-requests` in the CSP.** It would add nothing: the live site already loads everything from itself over HTTPS, and the build refuses a plain-HTTP API address. It would also break the local `npm run preview` on `http://localhost`.
- **Trusted Types (`require-trusted-types-for 'script'`).** The app never writes HTML from strings, so the gain is small, and charting libraries may not support it. Worth revisiting if HTML ever comes from data.
- **Hashing IPs for rate limits.** They're only counted in memory or by Cloudflare's binding, and never logged or stored (risk P9).

## Open items

| ID  | Item                                                                                                                                                                                                                                                                              | When               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| C1  | GitHub Pages can't send headers, so there's no `frame-ancestors` (clickjacking) or site-specific HSTS. The impact is low: no logins, no one-click actions, and data is only in the visitor's own browser. A host with header support (for example Cloudflare Pages) would fix it. | If hosting changes |
| C2  | Private vulnerability reporting is off in the repository settings. `SECURITY.md` gives a fallback until the owner turns it on.                                                                                                                                                    | Owner              |
| C3  | Once deployed, the in-memory rate limiter is per isolate. Use Cloudflare's Rate Limiting binding if it's confirmed free, and add a daily AI cap below the free allowance.                                                                                                         | 7c                 |
| C4  | No alerting on errors or abuse.                                                                                                                                                                                                                                                   | 7c                 |
| C5  | The 93 older commits still carry the owner's university email address. Rewriting history needs a force-push or a fresh repository.                                                                                                                                                | Owner decision     |
