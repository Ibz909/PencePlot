# PencePlot privacy notice (DRAFT)

> **Draft, not in force and not legal advice.** Written in Phase 6c as a starting point. It isn't linked from the app. Before it's used, the owner should fill in the placeholders in square brackets, check it against the app as it is then, and consider taking advice. It describes the app as of 11 Dec 2026. It doesn't claim compliance with UK GDPR or any other law.

_Last updated: [DATE]_

## Who this is from

PencePlot is a personal portfolio project by [OWNER NAME] ("I"). Contact: [CONTACT METHOD].

## The short version

- **Your own financial records stay in your browser.** They're never sent to me or anyone else, and I can't see them.
- **There are no accounts, no tracking, no analytics and no cookies.**
- **Demo mode uses only fictional data.** If the site is connected to its server, what you type in demo mode is sent to that server and to Cloudflare to produce an answer.

## Your own data

When you use PencePlot with your own data, everything you enter is stored in your browser's local storage on your device: transactions, budgets, recurring items and savings goals. It isn't uploaded, synced or backed up anywhere unless you download a backup or export file yourself.

Because I never receive this data, I'm not processing it. You control it completely: you can export it, delete it with "Reset all data", or clear the site's data in your browser settings. It isn't encrypted, so anyone with access to your browser profile can read it.

The app's "How data is handled" page lists every item it stores and how long each is kept.

## Hosting

The site is served by GitHub Pages. Like any web host, GitHub receives your IP address and browser details when you load the site, and handles them under its own privacy statement: https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement. I don't receive these logs.

## Demo mode, when the site is connected to its server

[Keep this section only once the API Worker is deployed. The live site doesn't use a server as of the date above.]

Demo mode shows fictional data. If the site is connected to its server, these features send information to it:

| Feature        | What is sent                                | Why                                   |
| -------------- | ------------------------------------------- | ------------------------------------- |
| Month in brief | Which demo month to summarise               | To write a summary of fictional data  |
| Describe it    | The sentence you type                       | To fill in the form; nothing is saved |
| Ask            | Your question and up to three earlier turns | To answer about the fictional data    |
| Simulated bank | Requests to the fictional test bank         | To show how bank syncing works        |

- **Where it goes:** the server runs on Cloudflare Workers, and the text is processed by Cloudflare Workers AI. Cloudflare's statement on how it handles Workers AI data is at https://developers.cloudflare.com/workers-ai/platform/data-usage/.
- **Logs:** the server keeps no record of what you type. Its logs hold only technical details (the address requested, the result, timing) and never your text or IP address.
- **IP addresses:** your IP address is used briefly to limit how many requests one visitor can make. It's counted, not stored or logged.
- **Simulated bank:** its data is fictional and deleted automatically within 24 hours.

**Please don't type real personal or financial details into demo mode.**

[Lawful basis: for the IP address used for rate limiting and the demo text sent for processing, likely legitimate interests (running a safe public demo). The owner should confirm this, and record a short legitimate interests assessment.]

## Your rights

Under UK data protection law you have rights over personal data about you, including access, correction, deletion and objection. Because your own records never leave your device, you exercise most of these yourself, in the app or your browser. For anything else, contact me at [CONTACT METHOD].

You can complain to the Information Commissioner's Office: https://ico.org.uk/make-a-complaint/.

## Children

PencePlot isn't aimed at children.

## Changes

If this notice changes, the "Last updated" date will change. Any change to what is sent anywhere will be made here and on the app's "How data is handled" page at the same time.
