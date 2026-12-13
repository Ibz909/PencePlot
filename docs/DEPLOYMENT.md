# Deploying the API Worker

The site itself deploys from GitHub Actions. The API Worker is deployed by hand, by the owner, so no Cloudflare key is stored in GitHub. Everything here is on the **Workers Free** plan with **no payment method**: past a free limit, requests fail until 00:00 UTC and nothing is billed.

## Before the first deploy

1. In the Cloudflare dashboard, confirm the plan is **Workers Free** and that no payment method is on file.
2. The account's `workers.dev` subdomain is `penceplot` (set 12 Dec 2026), so the API's address is `https://penceplot-api.penceplot.workers.dev`. It's public and built into the site, so changing it later means rebuilding the site.
3. Check `npm run check` and `npm run worker:build` pass on `main`.

## Deploy

```bash
npm run worker:deploy
```

Then, the first time only, set the key that signs the simulated bank's webhooks. Use a new value, not the one in `.dev.vars`. This makes one and sends it straight to Cloudflare without showing it:

```bash
openssl rand -hex 32 | npx wrangler secret put WEBHOOK_SIGNING_SECRET --env production
```

Until it's set, the simulated bank answers "not set up" and everything else works.

## Check it

- `GET /api/v1/health` answers `ok`.
- `GET /api/v1/ai/insights` without the site's `Origin` answers 403.
- In the dashboard, look at the Worker's CPU time and errors. **Error 1102 means a request went over the 10 ms CPU limit. If that happens, don't connect the site.**
- No `warmUpSkipped` warning in the Worker's logs. One means part of the start-up warm-up failed: everything still works, but the first requests use more CPU.

If a deploy changes how the AI words things, Month in brief and "Why?" answers already saved that day keep the old wording until midnight UTC.

## Connect the site

The site finds the API through the repository variable `VITE_API_BASE_URL`, which `deploy.yml` reads when it builds. It's a public address, not a secret: it ends up in the page and in its Content Security Policy. Set it with the GitHub CLI (or Settings → Secrets and variables → Actions → Variables):

```bash
gh variable set VITE_API_BASE_URL --repo Ibz909/PencePlot --body "https://penceplot-api.penceplot.workers.dev"
```

The next site deploy picks it up. To deploy straight away:

```bash
gh workflow run deploy.yml --repo Ibz909/PencePlot
```

Then, on the live site in demo mode, check that Month in brief, "Why?", Ask, Describe it and the simulated bank work, and that your own data sends nothing.

**Disconnect the site:** delete the variable and deploy again. The site goes back to having no demo AI or bank features; the Worker keeps running until you switch it off below.

```bash
gh variable delete VITE_API_BASE_URL --repo Ibz909/PencePlot
```

```bash
gh workflow run deploy.yml --repo Ibz909/PencePlot
```

## Switch off

- **AI only:** deploy with the off switch. Summaries and "Why?" use the app's own words; Ask says AI isn't available. A normal deploy switches it back on.

  ```bash
  npx wrangler deploy --env production --var AI_ENABLED:false
  ```

- **Everything:** in the dashboard, Worker → Settings → Domains & Routes → disable `workers.dev`. The app treats the API as unreachable. Set `"workers_dev": false` in `wrangler.jsonc` too, or the next deploy switches it back on.

## Limits

All in `server/src/limits.ts`: 60 requests and 10 AI requests a minute per visitor; 40 AI requests and 20 bank connections a day per visitor; 8,000 neurons a day in total (the free allowance is 10,000). `npm run ai:eval` uses the same allowance but isn't counted by the Worker, so avoid running it on a busy day.

## What is stored, and for how long

One Durable Object (`DemoStore`, SQLite) holds:

| What                                        | Kept                                               |
| ------------------------------------------- | -------------------------------------------------- |
| Per-minute counts, by IP address            | Memory only, never written                         |
| Daily counts, by salted hash of the IP      | Until the UTC day ends; a new random salt each day |
| Neurons used today                          | Until the UTC day ends                             |
| AI summaries and explanations of the demo   | 24 hours. Never anything a visitor typed           |
| Simulated bank connections, events and keys | Up to 24 hours, or until disconnected              |

An hourly clean-up deletes whatever has expired, so rows can outlast these times by about an hour.
