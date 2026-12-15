# <img src="public/favicon.svg" alt="" width="32" height="32"> PencePlot

**Your money, in focus.**

[![CI](https://github.com/Ibz909/PencePlot/actions/workflows/ci.yml/badge.svg)](https://github.com/Ibz909/PencePlot/actions/workflows/ci.yml)
[![Deploy](https://github.com/Ibz909/PencePlot/actions/workflows/deploy.yml/badge.svg)](https://github.com/Ibz909/PencePlot/actions/workflows/deploy.yml)

PencePlot is a personal finance tracker for recording income and spending in GBP, setting budgets, saving towards goals and seeing what stands out in your spending. Built with React, TypeScript and Tailwind CSS, with an AI demo running on Cloudflare Workers.

**Your own data stays in your browser:** there's no account and no tracking, and nothing you record is sent anywhere. Only demo mode uses a server, for its AI and simulated-bank features on fictional data.

### [Try it live →](https://ibz909.github.io/PencePlot/)

Turn on **Demo mode** in the top bar to explore six months of fictional data, ask the AI about it and connect a simulated bank. Turn it off to start with your own records.

**[Project overview and specification](docs/PROJECT_OVERVIEW.md):** the problem PencePlot solves, its features and requirements, how it was built and what could come next.

![PencePlot's Overview in the light theme: net cash flow for November 2026, income, expenses and savings rate, and a "Worth a look" list flagging a clothes purchase at 1.9 times the usual amount and new spending on education](docs/screenshots/overview-light.jpg)

<p>
  <img src="docs/screenshots/insights-dark.jpg" alt="Worth a look in the dark theme, with Why? opened on a £129 clothes purchase: an AI explanation that the usual amount is £67, the middle of four earlier payments, above a table of those payments, and the Month in brief summary below" width="49%">
  <img src="docs/screenshots/ask-dark.jpg" alt="The Ask panel in the dark theme, answering how spending by category changed between October and November 2026, with a table of each month's spending by category" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/recurring-mobile.jpg" alt="The Recurring page on a phone: a December 2026 calendar marking money in and out, with 1 December selected showing the monthly salary and rent as paid" width="30%">
</p>

<sub>Screenshots are from the live site's demo, which uses fictional data. AI answers are labelled as AI and aren't financial advice.</sub>

## Features

**Tracking**

- **Transactions:** income, expenses, refunds and transfers, with an optional merchant. Search, filter by type, category and date, and sort; filters are kept in the URL, so a view can be bookmarked.
- **Overview:** net cash flow for any month, with income, expenses and savings rate, what's left of the monthly budget, recent activity and savings goals.
- **Budgets:** one overall monthly limit, led by what's left to spend, the days remaining and a daily allowance, plus one limit per category. Each is shown as _On track_, _Nearing limit_ or _Over budget_.
- **Recurring payments:** set up salary, rent or subscriptions once, then see them on a calendar. Each payment is added on its due date, including any that fell due while the app was closed.
- **Savings goals:** deposits and withdrawals towards a target, and how much to save each month to reach it by a date. Saving isn't counted as spending.
- **Analytics:** income vs expenses, a spending trend and a category breakdown, each with a written summary and a table of the exact figures.

**Insight, worked out in your browser**

- **Worth a look:** unusual transactions, categories that changed against your usual month (the median of earlier months, so one odd month doesn't skew it), and spending pace. Each item has a **Why?** that shows the comparison behind it.
- **Regular payments found for you:** repeated payments in your history are offered as recurring items.

**Your data**

- **CSV import and export:** imports are checked row by row and previewed before anything is saved, with duplicates skipped. Other banks' layouts can be matched column by column. Exports guard against spreadsheet formula injection.
- **Full backup and restore:** a JSON backup of everything, restored by replacing your data (after an automatic backup) or merging.
- **Safe reset:** delete everything after typing a confirmation word, with an option to export first.

**Demo mode** (fictional data only)

- **Month in brief** and **Why?** explanations written by AI from figures the app calculated.
- **Ask:** questions about the demo in plain English, answered with a table of the figures behind the answer.
- **Describe it:** type "coffee at Blue Cup yesterday £3.50" and the form fills itself in. Nothing is saved until you add it.
- **Simulated bank:** connect a fictional bank, sync its transactions and simulate new activity, announced by a signed webhook.

**Everywhere**

- **Accessible and responsive:** designed to meet WCAG 2.2 AA, with full keyboard support, from 320px wide.
- **Themes:** light, dark or follow your device, with no flash of the wrong theme on load.

## How the AI is kept honest

The model never sees your own data, and it's never trusted with arithmetic.

- **The app does the maths.** Figures are calculated by a pure, tested finance engine. The model is given those figures and asked to describe them, never to work them out.
- **Every figure is checked.** Numbers in the model's answer must match figures the app gave it. Comparisons must point the right way and compare like with like, such as a month so far against the same days of earlier months. Anything else is replaced by the app's own wording, with the reason shown.
- **Ask can only read.** The model picks up to three of 10 read-only lookups (such as `compareMonths` or `unusualSpending`) as structured JSON, the server runs them, and the model answers from the rows it gets back. Tables under each answer come straight from those rows.
- **No advice.** Questions asking for financial advice are answered by a rule before any model call, and answers that read as advice or judgement are replaced.
- **Evaluated, not assumed.** `npm run ai:eval` runs fictional cases through the real code against live models. Four models were compared before choosing `gpt-oss-120b`; reading the answers, not just the pass rates, found problems the checks missed, which were then fixed. Results are in [`docs/AI_EVALUATION.md`](docs/AI_EVALUATION.md).

## Architecture

```text
Browser (GitHub Pages)                          Cloudflare Workers (free plan), demo mode only
┌─────────────────────────────────┐            ┌──────────────────────────────────────────────┐
│ React app                       │            │ Hono API, OpenAPI 3.1 (/api/v1/openapi.json) │
│ Your own data ─► localStorage   │   HTTPS    │  ├─ AI routes ─► guards ─► Workers AI        │
│ Demo data ─────► separate key ──┼───────────►│  ├─ Simulated bank ─► signed webhooks        │
│ Finance engine (pure functions) │            │  └─ Durable Object: limits, saved answers,   │
└─────────────────────────────────┘            │     bank state (SQLite, expires itself)      │
                                               └──────────────────────────────────────────────┘
```

- **One finance engine, two places.** `src/shared/finance` is pure TypeScript with no React, used by the app and the Worker alike, so the demo's AI is grounded in exactly the figures the app shows.
- **Contracts on both sides.** Zod schemas in `src/shared/api` describe every request and response; the Worker publishes them as OpenAPI, and the app rejects any reply that doesn't match.
- **£0 to run, by design.** The Worker runs on the Workers Free plan with no payment method, so going past a limit fails rather than bills. Per-visitor limits (10 AI requests a minute, 40 a day) and a daily AI cap below the free allowance keep it there.
- **Privacy in the plumbing.** The Worker never logs IP addresses or what visitors send. Daily limits count visitors under a salted hash whose salt changes each day and is deleted afterwards. Nothing a visitor types is stored.
- **Fast on a tight budget.** The free plan allows 10 ms of CPU per request. First requests measured 11–24 ms, so the Worker now warms up its main paths while it starts. Most live requests now use 1–5 ms; a new AI summary can take 10–15 ms, an accepted limit explained in the [project overview](docs/PROJECT_OVERVIEW.md#known-limits-and-accepted-risks).
- **Simulated bank like a real one.** Access tokens are stored only as SHA-256 hashes, syncs use cursors, retried requests are safe through idempotency keys, and webhooks are HMAC-signed and retried.

More detail: [project overview](docs/PROJECT_OVERVIEW.md), [architecture](docs/ARCHITECTURE.md), [data flow](docs/DATA_FLOW.md), [security review](docs/SECURITY_REVIEW.md), [risk register](docs/RISK_REGISTER.md) and [deployment](docs/DEPLOYMENT.md).

## Tech stack

| Area     | Choice                                        | Why                                                                                          |
| -------- | --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| UI       | React 19 + TypeScript (strict)                | Function components and hooks; strict types catch mistakes before they run.                  |
| Build    | Vite 8                                        | Fast dev server and builds; Vitest shares its configuration.                                 |
| Styling  | Tailwind CSS v4                               | Design tokens as CSS variables, so light and dark themes swap one set of values.             |
| Routing  | React Router 8                                | One layout route; each page's code loads the first time it's visited.                        |
| Forms    | React Hook Form + Zod 4                       | One schema validates forms, stored data and CSV imports, and generates the TypeScript types. |
| Charts   | Recharts                                      | Composable SVG charts, themed with the same tokens and loaded only when a chart is shown.    |
| Dates    | date-fns                                      | Calendar maths in local time, without timezone surprises.                                    |
| Icons    | Lucide React                                  | Consistent, tree-shakeable icons.                                                            |
| Demo API | Hono on Cloudflare Workers, Workers AI        | Demo mode only. Durable Objects for state; free plan, so it costs nothing.                   |
| Tests    | Vitest, React Testing Library, axe-core       | Tests use the app the way people do, plus automated accessibility checks.                    |
| Quality  | ESLint (type-aware), Prettier, GitHub Actions | Every pull request is type-checked, linted, tested and built; actions are pinned by SHA.     |

## Getting started

You'll need [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (the repo's `.nvmrc` uses 22) and npm.

```bash
git clone https://github.com/Ibz909/PencePlot.git
cd PencePlot
npm ci
npm run dev
```

Open http://localhost:5173. To explore without typing anything, turn on **Demo mode** in the top bar. For the demo's AI and bank features, run the API in a second terminal with `npm run worker:dev`; it uses a mock model, so no Cloudflare account is needed. The simulated bank also needs a local signing key: copy `.dev.vars.example` to `.dev.vars` and put any long random value in it.

### Scripts

| Command                           | What it does                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`                     | Starts the development server with hot reload.                                |
| `npm run worker:dev`              | Runs the API Worker locally, with a mock AI model.                            |
| `npm run build`                   | Type-checks, then builds a production bundle into `dist/`.                    |
| `npm run preview`                 | Serves the production build locally.                                          |
| `npm test` / `npm run test:watch` | Runs the tests once, or in watch mode.                                        |
| `npm run lint` / `npm run format` | Lints with ESLint, or formats with Prettier.                                  |
| `npm run check`                   | Runs everything CI runs: types, lint, formatting, tests and both builds.      |
| `npm run ai:eval`                 | Evaluates the AI against live models (needs a Cloudflare login; never in CI). |

## How the app is built

### Data flow

```text
Component ──► action hook (validates with Zod) ──► dispatch ──► pure reducer
    ▲                                                             │
    │  derived figures (useMemo)                                   ▼
AppData context ◄───────────────── new state ──────────────► DataRepository.save()
                                                               (localStorage today)
```

- **One source of truth.** All data lives in a single provider, and every change goes through a pure, tested reducer.
- **Totals are never stored.** Balances, budget progress and savings are calculated from the records, so they can't drift out of sync.
- **Storage is swappable.** Components never touch `localStorage` directly. They use a `DataRepository` interface, so a server-backed version could replace it without changing the pages.
- **Demo data is kept apart.** The demo lives under its own storage key, so switching modes never touches your records.

### Key decisions

- **Money is stored as integer pence** (£12.50 is `1250`). Floating point can't represent most decimals exactly, but whole numbers are always exact. Typed amounts are parsed from their digits, never with `parseFloat`.
- **Dates are calendar strings** (`YYYY-MM-DD`) read in local time. `new Date('2026-03-01')` means UTC midnight, which is a different day in some timezones, so the app never uses it.
- **Stored data is versioned.** Data is saved as `{ schemaVersion, data }`, and older data is upgraded by a chain of tested migrations. Records are validated one by one on load, so one damaged record never loses the rest, and anything unreadable is backed up before being replaced.
- **Recurring dates are counted from the start date,** never from the previous payment. That way a payment on 31 January falls on 28 February and then 31 March, instead of drifting to the 28th.
- **Refunds and transfers aren't spending.** A refund reduces spending in the month it arrives; a transfer between your own accounts doesn't count as either.
- **Code loads when it's needed.** Each page, and the charting library, is downloaded the first time it's used.
- **Deploys only after the tests pass.** Every merge to `main` runs CI, and only a passing commit is published to GitHub Pages. A Content Security Policy limits the page to its own files and the demo's API.

## Accessibility

The app is designed to meet **WCAG 2.2 AA**.

- **Keyboard:** everything works from the keyboard, with a visible focus outline. Dialogs keep focus inside and return it to the button that opened them, and the recurring calendar follows the WAI-ARIA grid pattern.
- **Status in words:** budget and goal statuses are written out, not shown by colour alone. Every chart has a text summary and a data table.
- **Clear errors:** form errors are linked to their fields. Changes such as "Transaction added" and filter result counts are announced.
- **Reflow:** layouts work at 320px wide and with enlarged text spacing, and the app respects "reduce motion".
- **Automated checks:** axe-core runs on every page and the main dialogs in the test suite. A separate test checks the theme's colours, in both themes, against the WCAG contrast minimums.

## Testing

```bash
npm test
```

There are over 1,400 tests:

- **Logic:** money parsing, date maths (month ends, leap years and UK clock changes), schemas, migrations, budgets, goals, recurring schedules, insights and CSV parsing.
- **User journeys:** each page is rendered through the real routes and providers, covering adding, editing and deleting records, imports, demo mode, the AI features and the simulated bank.
- **The API:** every route, the AI guards, limits, webhook signing and the Durable Object store, plus what the app does when the API fails (Cloudflare's error pages, a server that never answers, one that can't be reached).
- **Privacy:** tests that check what each action writes to browser storage, that reset leaves nothing behind, and that your own data never calls the API.
- **Accessibility:** axe-core checks and theme contrast tests.

Tests never depend on the real date: "today" is fixed. They run in UK time (`Europe/London`), and date-handling tests use summer dates, when UK time differs from UTC.

## Data and privacy

- Your own data is stored only in this browser's `localStorage`. None of it is sent anywhere, and there are no analytics.
- Demo mode's AI and simulated-bank features send requests to PencePlot's API on Cloudflare Workers. They work on fictional data only. The in-app **Privacy** page (**How data is handled** in the sidebar) lists what each feature sends and what the server keeps.
- Data isn't shared between browsers or devices. Clearing your browser's site data, or using a private window, removes it.

## Limitations

- **GBP only,** by design.
- **One browser on one device,** with no accounts or sync.
- **AI is demo-only.** It never sees your own records; using it on them would need a separate privacy decision.
- **AI answers can be wrong,** though every figure in them is checked against the app's own. They describe spending and aren't financial advice.
