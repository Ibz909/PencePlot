import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AI_INSIGHTS, ASK_ANSWER } from '../../test/fakeAiClient';
import { renderRoute } from '../../test/renderRoute';
import { createAiClient } from './aiClient';
import { createBankClient } from './bankClient';

/**
 * What the live site does when the API Worker fails in the ways Cloudflare
 * can make it fail. These use the real API clients; only `fetch` is fake.
 * In each case the feature says what happened, offers to try again, and
 * the rest of the page carries on.
 */

const BASE_URL = 'https://api.test';

/** Cloudflare's own error page, e.g. error 1102 (CPU limit): HTML, not JSON. */
const cloudflareErrorPage = (status: number) =>
  Promise.resolve(
    new Response(
      '<!DOCTYPE html><html><title>Worker exceeded resource limits | Cloudflare</title><body>Error 1102</body></html>',
      { status, headers: { 'Content-Type': 'text/html' } },
    ),
  );
/**
 * The same page as a browser sees it from another origin: it carries no
 * CORS headers, so fetch fails without the app ever seeing the status.
 */
const blockedByBrowser = () => Promise.reject(new TypeError('Failed to fetch'));
const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));
/** A server that never answers, like a model call that hangs. */
const neverAnswers = (_url: RequestInfo | URL, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    });
  });
const json = (body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

function aiClientWith(fetch: typeof globalThis.fetch) {
  return createAiClient({ baseUrl: BASE_URL, fetch, timeoutMs: 50, askTimeoutMs: 50 });
}

const brief = () => within(screen.getByRole('region', { name: 'November 2026 in brief' }));

describe('when the live API fails', () => {
  it.each([
    ['error 1102 as a 503 page', () => cloudflareErrorPage(503), 'The AI couldn’t answer'],
    ['a 500 error page', () => cloudflareErrorPage(500), 'The AI couldn’t answer'],
    ['an error page the browser blocks', blockedByBrowser, 'isn’t reachable right now'],
    ['a server that never answers', neverAnswers, 'The AI took too long to answer'],
    ['an unreachable server', unreachable, 'isn’t reachable right now'],
  ])('Month in brief explains %s, and Try again recovers', async (_case, failure, message) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(failure)
      .mockImplementation(() => json(AI_INSIGHTS));
    const { user } = renderRoute('/', { mode: 'demo', aiClient: aiClientWith(fetch) });

    await user.click(brief().getByRole('button', { name: 'Write a summary' }));
    expect(await brief().findByText(new RegExp(message))).toBeVisible();
    // The rest of the Overview is worked out in the browser and carries on.
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Recent activity' })).toBeVisible();

    await user.click(brief().getByRole('button', { name: 'Try again' }));
    expect(await brief().findByText(AI_INSIGHTS.sentences.join(' '))).toBeVisible();
  });

  it('Ask explains slow AI and keeps the question box usable', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementationOnce(neverAnswers)
      .mockImplementation(() => json(ASK_ANSWER));
    const { user } = renderRoute('/', { mode: 'demo', aiClient: aiClientWith(fetch) });
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const panel = within(screen.getByRole('dialog', { name: 'Ask about the demo' }));

    await user.type(panel.getByLabelText('Your question'), 'How much did I spend?{Enter}');
    expect(await panel.findByText(/The AI took too long to answer/)).toBeVisible();
    expect(panel.getByLabelText('Your question')).toBeEnabled();

    await user.click(panel.getByRole('button', { name: 'Try again' }));
    expect(await panel.findByText(ASK_ANSWER.sentences[0] ?? '')).toBeVisible();
  });

  it('Describe it explains an error page and leaves the form for typing in', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => cloudflareErrorPage(503));
    const { user } = renderRoute('/transactions', {
      mode: 'demo',
      aiClient: aiClientWith(fetch),
    });
    await user.click(screen.getByRole('button', { name: 'Add transaction' }));
    const form = within(screen.getByRole('dialog', { name: 'Add transaction' }));

    await user.type(form.getByLabelText(/Describe it/), 'coffee £3.40 yesterday');
    await user.click(form.getByRole('button', { name: 'Fill in' }));
    expect(await form.findByText(/The AI couldn’t answer/)).toBeVisible();

    await user.type(form.getByLabelText('Amount'), '3.40');
    expect(form.getByLabelText('Amount')).toHaveValue('3.40');
  });

  it('the simulated bank explains an unreachable server and stays unconnected', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(unreachable);
    const bankClient = createBankClient({ baseUrl: BASE_URL, fetch, timeoutMs: 50 });
    const { user } = renderRoute('/settings', { mode: 'demo', bankClient });
    const bank = within(screen.getByRole('region', { name: 'Simulated bank' }));

    await user.click(bank.getByRole('button', { name: 'Connect' }));
    expect(await bank.findByRole('alert')).toHaveTextContent(/isn’t reachable right now/);
    expect(bank.queryByText('PencePlot Test Bank (simulated)')).not.toBeInTheDocument();
  });

  it('your own data never calls the API, so nothing can fail', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(unreachable);
    const { user } = renderRoute('/', { mode: 'personal', aiClient: aiClientWith(fetch) });

    expect(screen.queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'November 2026 in brief' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Transactions' }));
    expect(fetch).not.toHaveBeenCalled();
  });
});
