# PencePlot: risk register (Phase 0)

Likelihood (L) and impact (I) are rated 1 (low) to 3 (high). These are preliminary security and privacy assessments, not legal advice.

## Security

| #   | Risk                                                                          | L   | I   | Mitigation (phase)                                                                                                                                                  | Status                                                      |
| --- | ----------------------------------------------------------------------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| S1  | API key leaked through the frontend bundle or the repo                        | 2   | 3   | Keys only in server environment variables; nothing secret in `VITE_*`; `.env` git-ignored, `.env.example` placeholders; secret scanning (2, 6)                      | Open                                                        |
| S2  | Public AI endpoint abused, causing unbounded spend                            | 3   | 3   | Session tokens, per-token, per-IP and global quotas, token caps, monthly circuit breaker, mock fallback (2, 7)                                                      | Open                                                        |
| S3  | Prompt injection through transaction descriptions, CSV rows or merchant names | 3   | 2   | Read-only tools, allow-list, argument validation, data passed as quoted content not instructions, output schema checks, no actions without user confirmation (3, 4) | Open                                                        |
| S4  | Model output rendered as HTML or script (XSS)                                 | 1   | 3   | React text rendering only, no markdown-to-HTML without sanitising, meta CSP (3, 6)                                                                                  | Mitigated: text rendering only; meta CSP since 3b           |
| S5  | Forged or replayed banking webhooks                                           | 2   | 2   | Provider signature verification (Plaid: ES256 JWT and body SHA-256, token age ≤ 5 min), event-id dedupe, idempotent sync (5)                                        | Open                                                        |
| S6  | Malicious script reads localStorage (compromised dependency, extension, XSS)  | 1   | 3   | Few dependencies, lockfile, audit, CSP; disclose that data isn't encrypted; optional encrypted backup (6)                                                           | Partly: meta CSP since 3b (script-src 'self' plus one hash) |
| S7  | Supply chain through GitHub Actions tags or npm packages                      | 1   | 3   | Pin actions to commit SHAs, Dependabot, `npm audit` in CI (1, 6)                                                                                                    | Open                                                        |
| S8  | `cross-spawn` advisory (dev-only, Windows)                                    | 1   | 1   | Update ESLint (1)                                                                                                                                                   | Open                                                        |
| S9  | CORS treated as access control                                                | 2   | 2   | Treat CORS as a browser policy only; real auth on every route (2)                                                                                                   | Open                                                        |
| S10 | Errors leaking stack traces or financial data in logs                         | 2   | 2   | Error envelope, redacting logger, metadata-only usage logs (2, 7)                                                                                                   | Open                                                        |

## Privacy and legal

| #   | Risk                                                                                      | L   | I   | Mitigation                                                                                                                   | Status             |
| --- | ----------------------------------------------------------------------------------------- | --- | --- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| P1  | The "data never leaves this browser" claim becomes untrue once AI or banking exists       | 3   | 2   | AI off by default; explicit opt-in; update the README, Settings and privacy text in the same change that sends data anywhere | Open               |
| P2  | More data sent to the LLM than needed                                                     | 2   | 2   | Minimisation layer, preview of what is sent, notes excluded, aggregates preferred                                            | Open               |
| P3  | Third-party retention (LLM up to 30 days, longer in flagged cases)                        | 3   | 1   | Disclose it; use synthetic data during development; consider zero data retention later                                       | Open               |
| P4  | Becoming a data controller for others' data once the backend processes it                 | 2   | 2   | Keep the backend stateless; get legal advice before any real-user processing; DPIA screening (6)                             | Unresolved         |
| P5  | Unclear whether the ICO data protection fee is due                                        | 2   | 1   | ICO self-assessment before any public processing of others' data                                                             | Unresolved         |
| P6  | Drifting into regulated activity: account information services (AIS), or financial advice | 1   | 3   | Sandbox only; no production bank access; informational analysis only; no product or investment recommendations               | Mitigated by scope |
| P7  | The demo shows real people's data                                                         | 1   | 3   | Public demo uses fictional data only; live AI on demo data only                                                              | Mitigated          |

## Delivery

| #   | Risk                                 | L   | I   | Mitigation                                                                                        |
| --- | ------------------------------------ | --- | --- | ------------------------------------------------------------------------------------------------- |
| D1  | Scope creep across nine phases       | 3   | 2   | One phase and one branch at a time, with approval gates                                           |
| D2  | Breaking existing features           | 2   | 3   | 805 existing tests, plus Playwright smoke tests, run on every phase                               |
| D3  | Model output quality too low (Haiku) | 2   | 2   | Evaluation set in Phase 8; Sonnet escalation; deterministic fallbacks                             |
| D4  | Free hosting limits or cold starts   | 2   | 1   | Workers (no sleep) or accept Render cold starts; the mock demo still works if the backend is down |

## Legal and regulatory notes (preliminary)

These notes were verified on 2 Dec 2026. They are not legal advice, and PencePlot is **not** claimed to be compliant. Phase 6 turns them into fuller draft documents.

**Confirmed from official sources**

- UK GDPR and the Data Protection Act 2018 apply as amended by the **Data (Use and Access) Act 2025**. The ICO says all of its data protection provisions are now in force.
  - The main changes: "recognised legitimate interests", easier compatible re-use, "reasonable and proportionate" subject access searches, and a duty to offer a complaints route.
  - Sources: [ICO DUAA overview](https://ico.org.uk/about-the-ico/what-we-do/legislation-we-cover/data-use-and-access-act-2025/the-data-use-and-access-act-2025-what-does-it-mean-for-organisations/), [GOV.UK commencement](https://www.gov.uk/guidance/data-use-and-access-act-2025-plans-for-commencement).
- Data protection by design and by default is a legal duty for controllers. Minimisation, opt-in AI and local-first storage are examples of it. Source: [ICO guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/guide-to-accountability-and-governance/data-protection-by-design-and-by-default/).
- The ICO data protection fee applies to controllers unless an exemption applies. Exemptions include personal or household affairs. Fees range from £52 to £3,763, and non-payment can be fined up to £4,000. Sources: [exemptions](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee/exemptions/), [guide](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee/).
- Providing account information services is regulated: it needs FCA registration as an AISP under the Payment Services Regulations 2017, including professional indemnity insurance. Sources: [PSRs 2017, AISP registration](https://www.legislation.gov.uk/uksi/2017/752/part/2/crossheading/registration-as-an-account-information-service-provider/made), [FCA approach document](http://www.fca.org.uk/publication/finalised-guidance/fca-approach-payment-services-electronic-money-2017.pdf). The FCA document is older; check the current Handbook.
- LLM provider terms:
  - Anthropic: API data isn't used for training by default and is deleted within 30 days, with exceptions.
  - OpenAI: no training unless you opt in, and abuse logs are kept up to 30 days.
  - Sources: section 4 of DATA_FLOW.md.
- Storage and access technologies (localStorage counts) fall under PECR. The ICO published final guidance on 29 Apr 2026. Storage that is strictly necessary for a service the user requested is generally exempt from consent. Source: [ICO guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/).

**Recommendations (not legal requirements)**

- Keep live banking out of scope. Use the sandbox only.
- Keep AI output informational: no product, investment or debt recommendations, with a clear disclaimer. The disclaimer is in addition to these restrictions, not a substitute for them.
- Run a DPIA screening before any real-user data reaches the backend.
- Record each provider's terms version and date when going live.

**Unresolved: would need professional advice before any public launch with real users**

1. Who is the controller when a visitor's data is sent through your backend to an LLM: you as the developer, with the provider as processor? Is the household exemption ever relevant?
2. Whether the ICO fee applies to a non-commercial portfolio demo that processes others' data. The ICO self-assessment is the starting point.
3. International transfer mechanism for US-based LLM providers (UK adequacy regulations, the UK extension to the EU–US framework, or IDTA). Not yet verified.
4. Where the line falls between financial information and regulated advice. FCA perimeter guidance (PERG) has not yet been reviewed.
5. Whether Plaid Sandbox supports Transactions sync for UK institutions. The docs confirm UK sandbox institutions (Royal Bank of Plaid) and the webhook verification method, but not UK transactions sync. Sources: [Plaid sandbox institutions](https://plaid.com/docs/sandbox/institutions/), [webhook verification](https://plaid.com/docs/api/webhooks/webhook-verification/).

## Revision 2 (2 Dec 2026): zero-cost architecture

The tables above are kept as originally assessed. These entries supersede or extend them.

| #            | Change                                                                                                                                    | L   | I   | Mitigation                                                                                                                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S2 (revised) | Abuse uses up the free AI allowance, so recruiters find AI unavailable. **No money at risk:** Workers AI on Free fails rather than bills. | 3   | 2   | Per-IP and per-session limits, input and output caps, ≤ 3 tool rounds, a daily neuron guard at about 9,000 of 10,000, clear "resets 00:00 UTC" message, deterministic summaries labelled as such                                                              |
| S11 (new)    | A service is accidentally upgraded, or a payment method is added and starts billing                                                       | 1   | 3   | Never add a card; stay on Free plans; document the plan level of each service; no paid features in `wrangler.toml`                                                                                                                                            |
| S12 (new)    | KV write limit (1,000 a day) exhausted by counters, breaking rate limiting                                                                | 2   | 1   | 1–2 writes per AI request; the Rate Limiting binding if available on Free; fail closed (refuse AI) rather than open                                                                                                                                           |
| S13 (new)    | Forged or replayed webhooks from the simulated bank or Plaid                                                                              | 2   | 2   | HMAC-SHA256 signature with a timestamp (simulator) or Plaid's ES256 JWT with a body hash and ≤ 5 min age; event-id dedupe in KV; idempotent apply. **Built for the simulator in 5a** (tests cover missing, wrong, altered and expired signatures and replays) |
| S14 (new)    | The simulated bank's access token is read by a script in the tab (extension, XSS)                                                         | 1   | 1   | Token only in `sessionStorage` (never localStorage or backups), demo mode only, fictional data, 24 h expiry, ended on demo reset or mode switch; meta CSP. **Built in 5b**                                                                                    |
| P1 (revised) | Data-leaves-device claim                                                                                                                  | 1   | 2   | Personal data never leaves the browser. Only demo-mode text is sent. Wording updated to: "Your records stay in this browser. The portfolio demo sends your demo questions to Cloudflare Workers AI."                                                          |
| P3 (revised) | Provider retention                                                                                                                        | 1   | 1   | Workers AI documents zero data retention for standard inference and no training on customer content ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/), checked 2 Dec 2026). Operational metadata is retained by Cloudflare.    |
| P8 (new)     | Visitors type real personal details into demo free text                                                                                   | 2   | 2   | 300-character limit; visible warning; no storage on the Worker; zero-retention inference                                                                                                                                                                      |
| P9 (new)     | IP addresses processed for rate limiting count as personal data                                                                           | 3   | 1   | Hash IPs with a salt, keep with a 24 h TTL only, and disclose it in the privacy notice                                                                                                                                                                        |
| P10 (new)    | Model licences (Llama 4 Community Licence; gpt-oss and Mistral licences not stated on the Cloudflare pages)                               | 2   | 1   | Record the licence of the chosen model from its official source before release; credit it in the README                                                                                                                                                       |
| D4 (revised) | Free-tier policy changes                                                                                                                  | 2   | 2   | Frontend independent of the backend; AI degrades gracefully; banking falls back to the simulator; re-verify limits each phase                                                                                                                                 |
| D5 (new)     | Free model quality too low for tool calling or exact figures                                                                              | 2   | 2   | Evaluate 3–4 candidates; figures always rendered from tool results; deterministic fallback                                                                                                                                                                    |
| D6 (new)     | A candidate model is deprecated (two were removed in Nov 2026)                                                                            | 2   | 1   | Model id in configuration; evaluation repeatable; keep a fallback                                                                                                                                                                                             |

**Legal notes, revised:**

- **Workers AI:** no training on customer content; zero retention for standard inference; exceptions when KV, R2 or AI Gateway logging are used. Confirmed from the [data usage page](https://developers.cloudflare.com/workers-ai/platform/data-usage/).
- **International transfers:** Cloudflare's network is global and the inference location isn't fixed. The transfer mechanism and Cloudflare's DPA haven't been reviewed yet. This is unresolved, replacing item 3 above for the new provider.
- **Controller and processor:** with demo-only AI, the personal data processed is the free text visitors type and their IP addresses. You would likely be the controller and Cloudflare the processor. This is unresolved and needs advice before any non-demo use.
- **Plaid:** Sandbox is free with unlimited test Items. The developer policy on public sandbox demos hasn't been reviewed (unresolved). UK Transactions support in Sandbox is still unconfirmed.
- **Still not legal advice:** no compliance is claimed.

## Revision 3 (11 Dec 2026): security review (Phase 6c)

See `docs/SECURITY_REVIEW.md` for the full review. These entries update the ones above.

| #             | Change                                                                                        | L   | I   | Status and mitigation                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------- | --- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S7 (updated)  | Supply chain through GitHub Actions tags or npm packages                                      | 1   | 3   | **Mitigated in 6c:** every action pinned to a commit SHA; Dependabot alerts, security updates and monthly grouped version updates; `npm audit --omit=dev --audit-level=high` in CI. 0 advisories on 11 Dec 2026. |
| S8 (updated)  | `cross-spawn` advisory (dev-only, Windows)                                                    | 1   | 1   | **Closed:** `cross-spawn` 7.1.2 (#57). `minimatch` 11.0.12 (#58) and `ws` 8.23.1 (via Wrangler 4.173.1) also fixed.                                                                                              |
| S9 (updated)  | CORS treated as access control                                                                | 2   | 2   | **Mitigated:** CORS is a browser policy only; bank routes need a bearer token; other routes serve only fictional data.                                                                                           |
| S14 (updated) | The simulated bank's access token is read by a script in the tab                              | 1   | 1   | **Tested in 6b:** the token never reaches `localStorage`. CSP also refuses frames and workers (6c).                                                                                                              |
| S15 (new)     | Clickjacking: the site can be framed, because GitHub Pages can't send `frame-ancestors`       | 1   | 1   | **Accepted:** no logins or one-click actions, and data is only in the visitor's browser. A host with header support would fix it.                                                                                |
| S16 (new)     | Once deployed, the in-memory rate limiter is per isolate, so limits are weaker than they look | 2   | 2   | **Open for 7c:** Cloudflare's Rate Limiting binding if confirmed free, plus a daily AI cap below the allowance.                                                                                                  |
| P9 (updated)  | IP addresses processed for rate limiting count as personal data                               | 3   | 1   | **Decided 11 Dec 2026:** not hashed. They're only counted in memory or by Cloudflare's binding, and never logged or stored. Disclosed on the privacy page and in the draft notice.                               |

**Legal drafts:** `docs/PRIVACY_NOTICE.md` and `docs/TERMS.md` are drafts, not in force and not linked from the app. They have placeholders for the owner's name, contact details, lawful basis and governing law. Still not legal advice, and no compliance is claimed.

## Revision 4 (12 Dec 2026): AI explanations (Phase 7b)

| #         | Change                                                                            | L   | I   | Status and mitigation                                                                                                                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S17 (new) | An AI explanation states a figure, multiple or judgement the app didn't calculate | 2   | 2   | **Mitigated in 7b:** the model gets only the app's own sentences; every £ amount, percentage and multiple (like 1.9×) must be one of them, and advice or judgement wording is refused. Any failure shows the app's own sentences, labelled "Calculated", with the reason. |
| P11 (new) | "Why?" could send someone's own data if wired to the AI by mistake                | 1   | 3   | **Mitigated in 7b:** only demo mode gets an AI client; the request carries a month and an item ID, never transactions, and the server works the item out from its own demo. A test opens "Why?" on your own data and checks that no request is made.                      |

## Revision 5 (12 Dec 2026): ready to deploy (Phase 7c-1)

| ID            | Risk                                                            | L   | I   | Mitigation and status                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S12 (updated) | KV write limit exhausted                                        | 1   | 1   | **Closed:** KV isn't used. The Durable Object allows 100,000 rows written a day, and bank connections are limited per visitor.                                                                               |
| S16 (updated) | Limits weaker than they look, because each isolate counts alone | 1   | 2   | **Mitigated:** one Durable Object counts for everyone, and production won't start without it.                                                                                                                |
| S18 (new)     | Someone with many addresses uses up the day's AI allowance      | 2   | 1   | **Accepted:** the result is "AI is resting until tomorrow", never a bill. 40 requests a day per visitor, IPv6 counted per /64, saved answers, and an off switch.                                             |
| S19 (new)     | Requests go over the free plan's 10 ms of CPU and fail          | 2   | 2   | **Open until deployed:** typical AI requests are now 1–4 ms on a laptop, but the first after a cold start is slower. Measured after deploying; the site isn't connected if it fails.                         |
| P12 (new)     | The Worker handles visitors' IP addresses                       | 2   | 2   | Per-minute counts in memory only; daily counts under a hash with a salt replaced each day, deleted after it; Cloudflare's automatic request logs off. The Privacy page must say so before the site connects. |

## Revision 6 (13 Dec 2026): deployed, not yet connected (Phase 7c-2a)

| ID            | Risk                                                   | L   | I   | Mitigation and status                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------ | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S19 (updated) | Requests go over the free plan's 10 ms of CPU and fail | 2   | 2   | **Mitigated:** before the warm-up, live first requests used 11–24 ms. With it (deployed 13 Dec 2026), first requests used 1–8 ms, including after 25 minutes with no traffic, with no error 1102. Recheck after big changes to the Worker. |
