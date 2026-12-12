import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import { AI_INSIGHTS, fakeAiClient } from '../../test/fakeAiClient';
import { renderRoute } from '../../test/renderRoute';

const brief = () => within(screen.getByRole('region', { name: 'November 2026 in brief' }));

describe('Month in brief (Overview, demo mode)', () => {
  it('writes a summary only when asked, labelled as AI from fictional data', async () => {
    const aiClient = fakeAiClient();
    const { user } = renderRoute('/', { mode: 'demo', aiClient });

    expect(aiClient.insights).not.toHaveBeenCalled();
    await user.click(brief().getByRole('button', { name: 'Write a summary' }));

    expect(aiClient.insights).toHaveBeenCalledWith('2026-11', expect.any(AbortSignal));
    expect(await brief().findByText(AI_INSIGHTS.sentences.join(' '))).toBeVisible();
    expect(
      brief().getByText(
        /AI-generated from fictional data\. Not financial advice\. Based on the original demo data/,
      ),
    ).toBeVisible();
    expect(brief().queryByRole('button')).not.toBeInTheDocument();
  });

  it('remembers the answer for the month, so revisiting costs nothing', async () => {
    const aiClient = fakeAiClient();
    const { user, router } = renderRoute('/', { mode: 'demo', aiClient });
    await user.click(brief().getByRole('button', { name: 'Write a summary' }));
    await brief().findByText(/Rent was largest/);

    await router.navigate('/budgets');
    await router.navigate('/');
    expect(await brief().findByText(/Rent was largest/)).toBeVisible();
    expect(aiClient.insights).toHaveBeenCalledTimes(1);
  });

  it('says why AI wasn’t used when the server fell back', async () => {
    const aiClient = fakeAiClient({
      insights: vi.fn<AiClient['insights']>(() =>
        Promise.resolve({
          ...AI_INSIGHTS,
          source: 'fallback',
          model: null,
          notice: 'Calculated from fictional data. Not financial advice.',
          fallbackReason: 'advice',
        }),
      ),
    });
    const { user } = renderRoute('/', { mode: 'demo', aiClient });
    await user.click(brief().getByRole('button', { name: 'Write a summary' }));

    expect(
      await brief().findByText(
        /Calculated from fictional data.*AI wasn’t used because the AI’s answer read as advice\./,
      ),
    ).toBeVisible();
  });

  it('explains a failure and offers to try again', async () => {
    const insights = vi
      .fn<AiClient['insights']>()
      .mockRejectedValueOnce(new AiRequestError('quota'))
      .mockResolvedValueOnce(AI_INSIGHTS);
    const { user } = renderRoute('/', { mode: 'demo', aiClient: fakeAiClient({ insights }) });

    await user.click(brief().getByRole('button', { name: 'Write a summary' }));
    expect(
      await brief().findByText(
        'The demo’s AI is resting until tomorrow: today’s free allowance has been used.',
      ),
    ).toBeVisible();
    await user.click(brief().getByRole('button', { name: 'Try again' }));
    expect(await brief().findByText(/Rent was largest/)).toBeVisible();
  });

  it('never appears with your own data, or without an API', () => {
    renderRoute('/', { mode: 'personal', aiClient: fakeAiClient() });
    expect(screen.queryByRole('region', { name: /in brief/ })).not.toBeInTheDocument();
  });

  it('is hidden when no API is configured, even in demo mode', () => {
    renderRoute('/', { mode: 'demo', aiClient: null });
    expect(screen.queryByRole('region', { name: /in brief/ })).not.toBeInTheDocument();
  });

  it('is hidden for months outside the demo', async () => {
    // The reporting month is shared: choosing it on Transactions carries to Overview.
    const { router } = renderRoute('/transactions?month=2025-01', {
      mode: 'demo',
      aiClient: fakeAiClient(),
    });
    await router.navigate('/');
    expect(await screen.findByRole('heading', { name: /January 2025/ })).toBeVisible();
    expect(screen.queryByRole('region', { name: /in brief/ })).not.toBeInTheDocument();
  });
});
