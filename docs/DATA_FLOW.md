# PencePlot: financial data flow

_Revision 2 (2 Dec 2026): zero-cost architecture. Revision 1 assumed the Anthropic API and tools running in the browser on personal data. Both are superseded._

## 1. Today (unchanged)

```mermaid
flowchart LR
  User -->|forms, CSV import| App[React app]
  App -->|validated records| LS[(localStorage<br/>finance-tracker:data)]
  LS -->|load + decode + migrate| App
  App -->|CSV download| File[User's device]
```

Nothing leaves the browser.

## 2. Two modes

|                          | Personal mode (default)                                                 | Portfolio demo mode                                                        |
| ------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Data                     | The user's own records, in `finance-tracker:data`                       | A fictional dataset in a separate key (for example `finance-tracker:demo`) |
| Cloud AI                 | **Off.** Personal-data AI is deferred and would need separate approval. | **On**, against the server's synthetic copy of the same dataset            |
| Banking simulation       | Off                                                                     | On (simulated bank, optional Plaid Sandbox)                                |
| Can overwrite the other? | No                                                                      | No: switching mode never writes the other key                              |

## 3. What leaves the device, and where it goes

| Data                                                                            | Leaves the browser?                                      | Goes to                                                                                     | Kept?                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Personal records                                                                | **No**                                                   | n/a                                                                                         | n/a                                                                                                                                                                                                     |
| Demo question text (≤ 300 characters) and recent demo turns (≤ 6)               | Yes, demo mode only                                      | Worker, then Workers AI                                                                     | Worker: not stored. Workers AI: zero retention for standard inference, not used for training ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/))                          |
| Natural-language entry sentence (≤ 300 characters)                              | Yes, demo mode only                                      | Worker, then Workers AI                                                                     | As above. The field says: "Sent to the demo AI server. Don’t type real personal details." Built in 3b                                                                                                   |
| Transaction to categorise (type, description, merchant)                         | Yes, demo mode only, and only when no local rule matches | Worker, then Workers AI                                                                     | As above                                                                                                                                                                                                |
| "Why?" on a demo item (month and item ID, e.g. `unusual:demo-2026-11-shopping`) | Yes, demo mode only, when "Why?" is opened               | Worker, then Workers AI (only the app's own sentences about the item)                       | The answer, which is about fictional data, is saved for 24 hours and given to anyone who asks the same that day. On your own data, "Why?" is worked out in the browser and nothing is sent. Built in 7b |
| Tool inputs and outputs                                                         | Stay on the server                                       | Synthetic dataset only                                                                      | Not stored                                                                                                                                                                                              |
| IP address, timestamps, request size, neuron counts                             | Necessarily, with any HTTP request                       | Cloudflare (as host)                                                                        | Per-minute counts: memory only. Daily counts: a hash of the IP with a salt replaced each day, deleted after it. Never in the app's logs; Cloudflare's automatic request logs are off                    |
| Simulated bank events                                                           | Generated on the server                                  | Durable Object, 24 h at most, keyed by connection (stored under a hash of its access token) | Deleted once fetched, or when the TTL expires                                                                                                                                                           |
| Simulated bank access token, cursor and expiry                                  | Sent only to the Worker, in the `Authorization` header   | Worker (compared with a stored SHA-256 hash)                                                | Browser: `sessionStorage` until the tab closes, the demo is reset or you switch to your own data. Server: 24 h at most                                                                                  |
| Simulated bank transactions                                                     | No: they come from the server                            | The demo dataset (`finance-tracker:demo`)                                                   | Until the demo is reset. Fictional; never in personal data                                                                                                                                              |

**Never collected:** real bank credentials, account numbers, names or emails.

## 4. Demo AI request

```mermaid
sequenceDiagram
  participant R as Recruiter (browser, demo mode)
  participant W as Worker /api/v1/ai/chat
  participant T as Tools (synthetic dataset)
  participant M as Workers AI model
  R->>W: question + demo session id
  W->>W: size, rate and daily-budget checks
  W->>M: system prompt + tool schemas + question
  M-->>W: tool call getSpendingByCategory{period}
  W->>W: validate the name and arguments against the allow-list
  W->>T: run (read-only)
  T-->>W: structured result
  W->>M: tool result (max 3 rounds)
  M-->>W: answer
  W->>W: validate the output schema; attach the tool results
  W-->>R: answer text + figures from the tool results
```

The browser shows the same fictional dataset. The server and browser stay in step because both use the shared generator with the same date.

## 5. Changes from revision 1

- Personal data no longer reaches any server. Revision 1 allowed minimised summaries to be sent once the user opted in.
- The provider changes from Anthropic (up to 30-day retention) to Workers AI (zero retention for standard inference, as documented).
- Pending bank events live in the Worker's Durable Object for at most 24 hours.
