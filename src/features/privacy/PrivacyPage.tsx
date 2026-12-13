import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAiConfigured } from '../../hooks/useAiClient';
import { STORED_ITEMS } from './storedItems';

const WORKERS_AI_DATA_USAGE = 'https://developers.cloudflare.com/workers-ai/platform/data-usage/';

const LINK_CLASS =
  'font-medium text-accent underline decoration-1 underline-offset-2 hover:decoration-2';

/**
 * How PencePlot handles data, in plain words: what stays in the browser,
 * what the demo sends and where, and how to remove it all. A description
 * of how the app works, not a legal notice.
 */
export function PrivacyPage() {
  // The demo's AI and bank features exist only when this build has a server.
  const connected = useAiConfigured();

  return (
    <div className="max-w-3xl space-y-10">
      <header className="space-y-2">
        <p className="max-w-prose text-base">
          PencePlot has no accounts, no tracking and no cookies. Your own records are kept in this
          browser and are never sent anywhere.
        </p>
        <p className="max-w-prose text-sm text-muted-foreground">
          This page explains how the app handles data. It isn’t a legal privacy notice.
        </p>
      </header>

      <Section id="your-data" title="Your own data">
        <p>
          Everything you add is saved in this browser’s local storage, on this device only. It isn’t
          synced, backed up for you or sent to a server, and nobody else can see it from elsewhere.
        </p>
        <p>
          It isn’t encrypted. Anyone who uses this browser profile, and browser extensions you have
          allowed to read pages, could read it. On a shared computer, reset your data before you
          leave.
        </p>
      </Section>

      <Section id="stored" title="What this browser stores">
        <ul className="divide-y divide-border border-y border-border">
          {STORED_ITEMS.map((item) => (
            <li key={item.key} className="py-3">
              <p className="font-medium text-foreground">{item.what}</p>
              <p className="mt-0.5">{item.kept}.</p>
              <p className="mt-1 text-xs break-all">
                {item.storage === 'local' ? 'Local storage' : 'Session storage'} ·{' '}
                <code className="font-mono">{item.key}</code>
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="demo" title="What demo mode sends">
        <p className="font-medium text-foreground">
          {connected
            ? 'This copy of PencePlot is connected to its server, so the demo’s AI and bank features are available.'
            : 'This copy of PencePlot isn’t connected to a server, so it sends nothing at all.'}
        </p>
        <p>
          When it is connected, demo mode offers a few features that use PencePlot’s server, which
          runs on Cloudflare Workers. They work on fictional data only, and none of them is
          available for your own data.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong className="font-medium text-foreground">Month in brief</strong> sends the month
            you picked. The server writes the summary from its own fictional data.
          </li>
          <li>
            <strong className="font-medium text-foreground">Why?</strong>, under Worth a look, sends
            the month and which item you asked about.
          </li>
          <li>
            <strong className="font-medium text-foreground">Describe it</strong>, in Add
            transaction, sends the sentence you type.
          </li>
          <li>
            <strong className="font-medium text-foreground">Ask</strong> sends your question and
            your last three questions and answers, so a follow-up makes sense.
          </li>
          <li>
            <strong className="font-medium text-foreground">The simulated bank</strong> sends a
            temporary access token with each request. Its fictional accounts are held on the server
            for up to 24 hours, then deleted.
          </li>
        </ul>
        <p>
          The AI features use Cloudflare Workers AI. Cloudflare states that it doesn’t keep what is
          sent to its models or use it for training (
          <a href={WORKERS_AI_DATA_USAGE} target="_blank" rel="noreferrer" className={LINK_CLASS}>
            Workers AI data usage
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          ). Like any host, Cloudflare keeps operational records of requests.
        </p>
        <p>
          Answers from Month in brief and “Why?” are about the fictional data, not about you, so the
          server saves them for 24 hours and gives the same answer to anyone who asks the same thing
          that day. Nothing you type is saved.
        </p>
        <p>
          The server uses your IP address to limit how many requests are made. Per-minute counts are
          kept by Cloudflare for about a minute. Daily limits are counted under a scrambled code
          made from your address and a random value that changes every day, so the code can’t be
          turned back into your address or linked to another day. The codes, their counts and the
          random value are deleted within about an hour after the day ends (UTC). PencePlot never
          logs your IP address or what you send.
        </p>
        <p>Please don’t type real personal or financial details into the demo.</p>
      </Section>

      <Section id="ai" title="About AI answers">
        <p>
          AI answers in the demo are written by a language model from fictional data. They can be
          wrong. Figures in their tables are worked out by PencePlot itself, not by the model.
        </p>
        <p>
          PencePlot describes spending; it doesn’t give financial advice or recommend products, and
          it can’t move money.
        </p>
      </Section>

      <Section id="hosting" title="Hosting">
        <p>
          The app is served by GitHub Pages. Like any web host, GitHub receives your IP address and
          browser details when the pages load. PencePlot has no access to those records. The app’s
          fonts and icons are part of the app, so loading it contacts no one else.
        </p>
      </Section>

      <Section id="choices" title="Your choices">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Download your transactions as CSV, or a full backup, from{' '}
            <Link to="/settings" className={LINK_CLASS}>
              Settings
            </Link>
            . A backup can be restored there later.
          </li>
          <li>
            Reset all data, also in Settings, deletes your own records and their copies from this
            browser. The demo and your theme choice stay.
          </li>
          <li>Switching the demo off ends its connection to the simulated bank.</li>
          <li>
            To remove everything PencePlot has stored, clear this site’s data in your browser’s
            settings.
          </li>
        </ul>
      </Section>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId}>
      <h2 id={headingId} className="text-lg font-semibold">
        {title}
      </h2>
      <div className="mt-2 max-w-prose space-y-3 text-sm text-muted-foreground">{children}</div>
    </section>
  );
}
