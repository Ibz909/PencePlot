# Security policy

PencePlot is a personal portfolio project. It's maintained by one person in their spare time, with no service-level promise, but security reports are welcome and taken seriously.

## Reporting a vulnerability

Please report privately: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. Don't put details in a public issue, pull request or discussion.

If that option isn't shown, open an issue titled "Security contact" with no details, and you'll be given a private way to share them.

A useful report says what is affected, how to reproduce it and what an attacker could do. You should hear back within 14 days.

## What's in scope

- The web app in this repository, including the live site at https://ibz909.github.io/PencePlot/.
- The API Worker in `server/`, including the simulated bank.
- The GitHub Actions workflows.

## Out of scope

- Findings that need a compromised device, browser or extension. All personal data lives in the visitor's own browser (see the app's "How data is handled" page).
- Reports from automated scanners without a demonstrated impact.
- Denial of service by sending large volumes of traffic.
- The simulated bank's data, which is fictional by design.

## Please don't

- Test against anyone else's data or device.
- Use real bank details, real personal information or real credentials anywhere in the app.

## Supported versions

Only the latest version on `main`, which is what the live site serves.
