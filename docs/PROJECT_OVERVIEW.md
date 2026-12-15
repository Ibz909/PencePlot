# PencePlot: project overview and specification

Last updated 15 December 2026

PencePlot is a free, private personal finance tracker for UK users. It is live, built and tested to production standards, and costs nothing to run.

You record income and spending in pounds, set budgets, save towards goals and see what stands out in your spending. Your own records never leave your browser: there is no account, no tracking and no server holding your data. A separate demo mode, on fictional data, shows the parts that need a server: AI that explains the figures and answers questions about them, and a simulated bank connection.

| What         | Where                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Live site    | [ibz909.github.io/PencePlot](https://ibz909.github.io/PencePlot/)                                                             |
| Source code  | [github.com/Ibz909/PencePlot](https://github.com/Ibz909/PencePlot)                                                            |
| Demo API     | [penceplot-api.penceplot.workers.dev](https://penceplot-api.penceplot.workers.dev/api/v1/openapi.json) (OpenAPI 3.1 document) |
| Built with   | React 19, TypeScript, Tailwind CSS v4, Vite 8; Hono on Cloudflare Workers with Workers AI                                     |
| Scale        | Over 1,400 automated tests; 80 pull requests, each checked by CI before merging                                               |
| Running cost | £0 a month, by design                                                                                                         |

To try it, open the live site and turn on **Demo mode** in the top bar.

## Contents

- [The problem](#the-problem)
- [Goals, users and scope](#goals-users-and-scope)
- [Specification: features](#specification-features)
- [Specification: quality requirements](#specification-quality-requirements)
- [Architecture and technology](#architecture-and-technology)
- [How it was developed](#how-it-was-developed)
- [Known limits and accepted risks](#known-limits-and-accepted-risks)
- [Proposed enhancements](#proposed-enhancements)

## The problem

People want a quick, trustworthy answer to "how am I doing this month?" without handing their bank data to another company. Most tools make them choose between convenience and privacy, and many add a layer of jargon on top.

- **Privacy costs convenience.** Budgeting apps that connect to your bank hold your full transaction history on their servers, behind an account. Spreadsheets keep data private but leave all the work, and all the formula mistakes, to you.
- **Totals drift and can't be trusted.** Hand-kept balances fall out of step with the records behind them. Floating-point arithmetic, used by most software, can't represent most amounts in pence exactly.
- **Dates are harder than they look.** A payment on 31 January has no 31 February. UK clock changes and time zones shift dates by a day if they are handled carelessly.
- **Figures without context.** A list of transactions doesn't say what is unusual. Saying so takes a comparison against your normal month, which most people never work out.
- **AI that guesses.** Language models write fluent explanations but get arithmetic wrong and can drift into financial advice. Using one on money calls for strict checks.
- **Jargon and access.** Finance tools often assume financial knowledge and rely on colour alone for status, which excludes people who use screen readers or can't tell certain colours apart.

PencePlot answers these by keeping data in the browser, doing exact maths in whole pence, explaining figures in plain British English, and using AI only where every figure it states is checked against the app's own.

## Goals, users and scope

PencePlot is built for everyday UK users first; it also serves as a portfolio project, and it never trades the first for the second.

### Users

| User                        | Need                                                                                                | Success looks like                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Everyday user in the UK     | Track income, spending, bills and savings in pounds, often in a short check-in on a laptop or phone | A quick answer about the month they trust, with no financial knowledge needed |
| Recruiter or hiring manager | See what the developer can do, usually in a few minutes                                             | A finished, careful product visible within a minute, through demo mode        |

### Goals

1. Give a correct, plain-language picture of each month: income, spending, net cash flow, budgets and goals.
2. Keep personal financial data private: no account, no server copy, no tracking.
3. Meet WCAG 2.2 AA, so the app works by keyboard, with screen readers and at 320 px wide.
4. Show modern server and AI engineering without putting real data or money at risk.
5. Cost nothing to run, with no payment method on any account.

### Out of scope, by decision

- **Real bank connections.** The bank in demo mode is simulated; no real banking credentials are ever collected.
- **Financial advice, payments or investment recommendations.** These are regulated activities. The AI refuses advice and is checked for it.
- **AI on users' own data.** It would need a separate privacy decision; AI runs on fictional demo data only.
- **Accounts and sync between devices.** Data lives in one browser on one device; export and backup cover moving it.
- **Currencies other than GBP.**
- **Paid services of any kind.** Zero running cost takes priority over features.

## Specification: features

All features below are built, tested and live. Those marked "Demo" run on fictional data through the server; everything else runs in the browser on the user's own data.

| Area       | Feature                   | What it does                                                                                                                              | Runs on |
| ---------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Tracking   | Transactions              | Income, expenses, refunds and transfers with an optional merchant; search, filter and sort, with filters kept in the URL                  | Browser |
| Tracking   | Overview                  | Net cash flow, income, expenses and savings rate for any month; budget left, recent activity, goals                                       | Browser |
| Tracking   | Budgets                   | One overall monthly limit with days left and a daily allowance, plus a limit per category; statuses On track, Nearing limit, Over budget  | Browser |
| Tracking   | Recurring payments        | Weekly to yearly schedules shown on a calendar; payments added on their due date, including any missed while the app was closed           | Browser |
| Tracking   | Savings goals             | Deposits and withdrawals towards a target, and the monthly amount needed to reach it by a date                                            | Browser |
| Tracking   | Analytics                 | Income against expenses, spending trend and category breakdown, each with a written summary and a data table                              | Browser |
| Insight    | Worth a look              | Flags unusual transactions, categories that changed against the usual month (a median) and spending pace; Why? shows the comparison       | Browser |
| Insight    | Regular payments found    | Spots repeated payments in the history and offers them as recurring items                                                                 | Browser |
| Data       | CSV import and export     | Row-by-row checks and a preview before saving; duplicates skipped; other banks' columns matched; export guarded against formula injection | Browser |
| Data       | Backup, restore and reset | Full JSON backup; restore by replacing (after an automatic backup) or merging; reset after typing a confirmation word                     | Browser |
| Demo       | Month in brief and Why?   | A few AI-written sentences about the month or an insight, from figures the app calculated                                                 | Server  |
| Demo       | Ask                       | Questions in plain English answered from up to three read-only lookups, with the figures shown as a table                                 | Server  |
| Demo       | Describe it               | "coffee at Blue Cup yesterday £3.50" fills in the Add transaction form; nothing is saved until confirmed                                  | Server  |
| Demo       | Simulated bank            | Connect a fictional bank, sync transactions and simulate new activity, announced by a signed webhook                                      | Server  |
| Everywhere | Themes and access         | Light, dark or follow the device; WCAG 2.2 AA; full keyboard use; works from 320 px wide                                                  | Browser |

### Rules every calculation follows

- Money is stored as whole pence (£12.50 is 1250) and parsed from typed digits, never as a floating-point number.
- Totals, balances, budget progress and savings are always calculated from the records, never stored.
- Refunds reduce spending in the month they arrive; transfers between your own accounts are neither income nor spending; saving is not spending.
- Recurring dates are counted from the start date, so 31 January is followed by 28 February and then 31 March.
- Dates are calendar strings read in local time, so UK clock changes never move a payment to another day.

## Specification: quality requirements

Each requirement below is enforced by code, tests or configuration, not by intention alone.

| Requirement                                                | How it is met                                                                                                                                                                                               | How it is checked                                                                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Privacy:** own data never leaves the browser             | Stored only in `localStorage`; only demo mode has an API client                                                                                                                                             | Tests check that own-data actions make no network request and what each action writes to storage |
| **Privacy:** the server keeps as little as possible        | No IP addresses or visitor text logged; daily limits counted under a salted hash, the salt replaced daily and deleted; AI answers kept 24 hours                                                             | Code review against the in-app Privacy page; server tests                                        |
| **Security**                                               | OWASP Top 10 review; Content Security Policy; origin check on AI and bank routes; bank tokens stored as SHA-256 hashes; HMAC-signed webhooks; CI actions pinned to commit SHAs; `npm audit` in CI           | Security review document; route and signing tests                                                |
| **AI accuracy**                                            | The app calculates every figure; the model only describes them; every number, comparison and multiple in an answer must match the app's own, or the app's wording is shown instead                          | Guard tests; `npm run ai:eval` against live models                                               |
| **No financial advice**                                    | Advice questions refused by a rule before any model call; answers that read as advice replaced                                                                                                              | Guard tests and evaluation cases                                                                 |
| **Accessibility:** WCAG 2.2 AA                             | Status written in words; every chart has a summary and a table; dialogs manage focus; reflow at 320 px; reduced motion respected                                                                            | axe-core on every page and main dialog; contrast tests in both themes                            |
| **Cost:** £0 a month                                       | GitHub Pages and Cloudflare Workers Free, no payment method; 60 requests and 10 AI requests a minute per visitor; 40 AI requests a day per visitor; daily AI cap of 8,000 neurons, below the free allowance | Limits tested; going over a limit fails instead of billing                                       |
| **Performance:** 10 ms of CPU per request on the free plan | Worker warms its main paths at start-up; AI answers saved for 24 hours                                                                                                                                      | Live measurements after each deploy (see [Known limits](#known-limits-and-accepted-risks))       |
| **Resilience**                                             | Each demo feature shows a plain message and Try again if the API fails; the rest of the page keeps working                                                                                                  | Tests with Cloudflare error pages, a server that never answers and one that can't be reached     |
| **Data safety**                                            | Stored data versioned with tested migrations; records validated one by one on load; unreadable data backed up before replacing                                                                              | Migration and storage tests                                                                      |

## Architecture and technology

The app is a static site that does all its work in the browser; a small API on Cloudflare runs only for demo mode.

![Architecture diagram. The browser, served by GitHub Pages, holds the React app, the finance engine, your own data in localStorage (never sent anywhere) and demo data under its own key. Only demo data is sent over HTTPS to Cloudflare Workers Free, which runs the Hono API, AI guards, Workers AI, the simulated bank and a Durable Object. GitHub Actions checks every pull request and deploys the site; I deploy the Worker by hand from my computer.](screenshots/architecture.png)

The finance engine is shared by both sides, so the AI describes exactly the figures the app shows. Zod schemas define every request and response once; the Worker publishes them as OpenAPI, and the app rejects any reply that doesn't match.

| Area                 | Choice                                                                    | Why                                                                                               |
| -------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Interface            | React 19, TypeScript (strict), Tailwind CSS v4                            | Strict types catch mistakes early; design tokens let light and dark themes swap one set of values |
| Build and routing    | Vite 8, React Router 8                                                    | Fast builds; each page's code loads the first time it is visited                                  |
| Forms and validation | React Hook Form, Zod 4                                                    | One schema validates forms, stored data, CSV imports and API replies                              |
| Charts, dates, icons | Recharts, date-fns, Lucide                                                | Themed SVG charts loaded only when shown; calendar maths in local time                            |
| Demo API             | Hono 5 on Cloudflare Workers, Workers AI, Durable Objects                 | Free plan with hard limits; state stored in SQLite that expires itself                            |
| Quality              | Vitest, React Testing Library, axe-core, ESLint, Prettier, GitHub Actions | Every pull request is type-checked, linted, tested and built                                      |

More detail: [architecture](ARCHITECTURE.md), [data flow](DATA_FLOW.md), [security review](SECURITY_REVIEW.md) and [deployment](DEPLOYMENT.md).

## How it was developed

PencePlot was built in about three weeks, from 23 November to 15 December 2026, in 80 small pull requests. Each stage was planned, approved and checked before the next began.

### Stages, newest first

| Dates (2026) | Pull requests | Stage                       | What it delivered                                                                                                                                 |
| ------------ | ------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15 Dec       | #75–#80       | Portfolio polish and upkeep | README rewritten for visitors with new screenshots; dependency updates, including the move to hono 5                                              |
| 12–13 Dec    | #67–#74       | Insights and going live     | Worth a look and Why?; the API deployed to Cloudflare, warmed up to fit the CPU limit, and connected to the site                                  |
| 11 Dec       | #59–#61       | Privacy and security        | The Privacy page, data lifecycle tests against real browser storage, and an OWASP Top 10 review with fixes                                        |
| 10–11 Dec    | #53–#56       | Simulated bank              | A fictional bank with cursor-based sync and signed webhooks; CSV column matching; regular payments found automatically                            |
| 3–10 Dec     | #44–#52       | Demo API and AI             | Hono API on Workers with OpenAPI; Describe it; Ask with read-only lookups; four models evaluated before choosing gpt-oss-120b                     |
| 2–3 Dec      | #39–#43       | Foundations for AI          | A risk register and zero-cost plan; one shared finance engine; refunds, transfers and merchants; backup and restore; a separate demo mode         |
| 26–30 Nov    | #27–#38       | Design and rebrand          | A design direction, the PencePlot name, and every main page redesigned                                                                            |
| 23–25 Nov    | #1–#26        | Core tracker                | Transactions, Overview, budgets, analytics, recurring payments, savings goals, CSV, reset, an accessibility review and deployment to GitHub Pages |

### Way of working

1. Every piece of work starts on its own branch with a written plan, approved before building.
2. `npm run check` runs types, lint, formatting, all tests and both builds; then the change is checked in a browser with fictional data.
3. Each change is reviewed as a pull request and merged only after CI passes. Nothing is committed straight to the main branch.
4. Merging to main deploys the site automatically; I deploy the API by hand from my own machine, so no Cloudflare key sits in GitHub.
5. Decisions, measurements and risks are written down as they happen, in a [progress log](PROJECT_PROGRESS.md), a [risk register](RISK_REGISTER.md) (8 revisions) and design documents.

### Testing

Over 1,400 automated tests cover the maths (money, dates, leap years, UK clock changes, budgets, goals, schedules, insights), user journeys through real routes, every API route and guard, what the app does when the API fails, what is written to browser storage, and accessibility. Tests fix "today" and run in UK time, so results never depend on when or where they run.

### Tools

I set the product direction and scope, made every privacy and cost decision, and reviewed each change. Most of the code was written with Claude Code, an AI coding assistant, through a plan, approve and test process for every pull request.

## Known limits and accepted risks

None of these affects users' own data or can create a cost; each is recorded in the project's [risk register](RISK_REGISTER.md).

| Limit                                                                | Effect                                                                                   | Why it is accepted                                                                                                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A new AI summary can use 10–15 ms of CPU, over the free plan's 10 ms | Cloudflare may refuse an occasional first request of the day; the visitor sees Try again | Answers are saved for 24 hours, so only the first request per month each day does the work; traffic is low. Making it cheaper was estimated at 2–4 hours |
| Data lives in one browser on one device                              | Clearing site data removes it; no sync between devices                                   | Privacy by design; backup and CSV export cover moving data                                                                                               |
| AI runs on fictional demo data only                                  | Users can't ask questions about their own spending                                       | Sending real financial data to a model needs its own privacy decision                                                                                    |
| AI answers can still be wrong in wording                             | An explanation might read awkwardly                                                      | Every figure is checked against the app's own; answers are labelled as AI and as not financial advice                                                    |
| The API address is public                                            | Anyone can call it outside the site                                                      | Per-visitor limits, the daily AI cap and the free plan's hard limits keep the cost at £0; the origin check is not relied on as access control            |
| The AI model may be retired by Cloudflare                            | AI features would show their "couldn't answer" message until the model is changed        | Switching models is a small change, and the rest of the app is unaffected                                                                                |
| GBP only                                                             | No other currencies                                                                      | The app is built for UK users                                                                                                                            |

## Proposed enhancements

Connecting real bank accounts is the biggest next step: it would end manual entry, but it changes where data lives, so it needs careful design. The other enhancements build on what already exists, and most keep data in the browser.

### Bring data in automatically

- **Connect real bank accounts.** Transactions arrive by themselves through UK Open Banking. The simulated bank already models the same flow: connecting, syncing, signed webhooks and secure token handling. Needs a regulated Open Banking provider, the user's consent for each bank, a server to hold access securely, and a cost and privacy review, since data would no longer stay only in the browser.
- **Several accounts.** Current, savings and credit card accounts, each with its own balance, so transfers between them are clear. Needs a storage migration, and pairs naturally with bank connections.
- **Rules for categorising transactions.** Users teach the app that a merchant belongs to a category, and it applies the rule to new and imported transactions. Builds on the built-in rules the app already uses before asking the AI.

### Look ahead, not just back

- **Cash-flow forecast.** Answers "will I make it to payday?" by projecting the balance to the month's end from recurring payments and usual spending. The finance engine already calculates a forecast; this would show it.
- **Bill reminders.** A notice a few days before a recurring payment is due, plus a summary of the subscriptions found. Needs browser notifications and the user's permission.

### Use it anywhere

- **Install as an app and work offline.** Opens from the home screen like a phone app and works without a connection, since the data is already in the browser. Needs a web app manifest and a service worker; no server.
- **Encrypted sync between devices.** The same data on a phone and a laptop, encrypted on the device so the server can't read it. Needs accounts and a server, which reverses the current "no backend" decision.

### Smarter help

- **AI on your own data, by choice.** Ask and Why? on real spending, only after the user opts in, with nothing kept on the server. Needs a privacy review and clear consent; the same checks on every figure would apply.

Smaller improvements: redesigning the Analytics page to match the rest of the app, and making new AI summaries cheaper so every request stays under the free plan's CPU limit.
