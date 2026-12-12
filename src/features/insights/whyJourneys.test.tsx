import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { createEmptyAppData } from '../../models/appData';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import { expectNoAccessibilityViolations } from '../../test/axe';
import { AI_EXPLANATION, fakeAiClient } from '../../test/fakeAiClient';
import { makeTransaction } from '../../test/fixtures';
import { renderRoute } from '../../test/renderRoute';

// renderRoute fixes "today" at 15 November 2026.

function spend(id: string, date: string, pounds: number, description = 'Trainline'): Transaction {
  return makeTransaction({
    id,
    date,
    amountPence: Math.round(pounds * 100),
    description,
    categoryId: 'transport',
  });
}

const OWN = [
  spend('old', '2026-06-01', 5, 'Corner shop'),
  spend('aug', '2026-08-15', 40),
  spend('sep', '2026-09-15', 38),
  spend('oct', '2026-10-15', 42),
  spend('big', '2026-11-10', 120),
];

const section = () => within(screen.getByRole('region', { name: 'Worth a look' }));

describe('“Why?” on your own data', () => {
  it('explains an item from figures worked out in the browser, and what it was compared with', async () => {
    const aiClient = fakeAiClient();
    const { user } = renderRoute('/', {
      repository: createMemoryRepository({ ...createEmptyAppData(), transactions: OWN }),
      aiClient,
    });
    const why = section().getByRole('button', { name: 'Why? £120.00 at Trainline' });
    expect(why).toHaveAttribute('aria-expanded', 'false');

    await user.click(why);

    expect(why).toHaveAttribute('aria-expanded', 'true');
    expect(
      section().getByText(
        /£120\.00 at Trainline on 10 Nov 2026 is 3\.0× what you usually pay there\. Usual here is £40\.00, the middle amount of your 3 payments there in the 12 months before\./,
      ),
    ).toBeVisible();
    const compared = section().getByRole('heading', { name: 'Earlier payments at Trainline' });
    expect(compared).toBeVisible();
    const rows = section()
      .getAllByRole('term')
      .map((term) => `${term.textContent} ${term.nextElementSibling?.textContent ?? ''}`);
    expect(rows).toEqual(['15 Oct 2026 £42.00', '15 Sep 2026 £38.00', '15 Aug 2026 £40.00']);
    // Your own data is never sent: no AI is asked.
    expect(aiClient.explain).not.toHaveBeenCalled();
    await expectNoAccessibilityViolations(screen.getByRole('region', { name: 'Worth a look' }));

    await user.click(why);
    expect(why).toHaveAttribute('aria-expanded', 'false');
    expect(section().queryByText(/what you usually pay there/)).not.toBeInTheDocument();
  });
});

describe('“Why?” in demo mode', () => {
  it('asks the demo AI with only the month and the item’s ID, once', async () => {
    const aiClient = fakeAiClient();
    const { user, router } = renderRoute('/', { mode: 'demo', aiClient });
    const [why] = section().getAllByRole('button', { name: /^Why\?/ });
    if (!why) throw new Error('no item');

    await user.click(why);

    expect(await section().findByText(AI_EXPLANATION.sentences.join(' '))).toBeVisible();
    expect(
      section().getByText(
        'AI-generated from fictional data. Not financial advice. Based on the original demo data.',
      ),
    ).toBeVisible();
    expect(aiClient.explain).toHaveBeenCalledWith(
      '2026-11',
      expect.stringMatching(/^(unusual|pace|change):/),
      expect.any(AbortSignal),
    );

    // Closing, reopening and coming back to the page use the answer already fetched.
    await user.click(why);
    await user.click(why);
    await act(() => router.navigate('/budgets'));
    await act(() => router.navigate('/'));
    const [again] = section().getAllByRole('button', { name: /^Why\?/ });
    if (!again) throw new Error('no item');
    await user.click(again);
    expect(section().getByText(AI_EXPLANATION.sentences.join(' '))).toBeVisible();
    expect(aiClient.explain).toHaveBeenCalledTimes(1);
  });

  it('says why AI wasn’t used when the server fell back', async () => {
    const aiClient = fakeAiClient({
      explain: vi.fn<AiClient['explain']>(() =>
        Promise.resolve({
          ...AI_EXPLANATION,
          source: 'fallback',
          model: null,
          notice: 'Calculated from fictional data. Not financial advice.',
          fallbackReason: 'ungrounded',
        }),
      ),
    });
    const { user } = renderRoute('/', { mode: 'demo', aiClient });
    const [why] = section().getAllByRole('button', { name: /^Why\?/ });
    if (!why) throw new Error('no item');
    await user.click(why);

    expect(
      await section().findByText(
        /Calculated from fictional data.*AI wasn’t used because the AI’s answer used figures it wasn’t given\./,
      ),
    ).toBeVisible();
  });

  it('falls back to the browser’s own explanation when the AI can’t be reached', async () => {
    const aiClient = fakeAiClient({
      explain: vi.fn<AiClient['explain']>(() => Promise.reject(new AiRequestError('offline'))),
    });
    const { user } = renderRoute('/', { mode: 'demo', aiClient });
    const [why] = section().getAllByRole('button', { name: /^Why\?/ });
    if (!why) throw new Error('no item');
    await user.click(why);

    expect(
      await section().findByText(
        /The demo AI server isn’t reachable right now\. Please try again later\. This explanation was worked out in the browser instead\./,
      ),
    ).toBeVisible();
    expect(section().getAllByRole('term').length).toBeGreaterThan(0);
  });
});
