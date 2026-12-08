import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import type { AskAnswer } from '../../shared/api/contracts';
import { ASK_ANSWER, fakeAiClient } from '../../test/fakeAiClient';
import { renderRoute } from '../../test/renderRoute';
import { historyFrom, SUGGESTED_QUESTIONS } from './conversation';

const askButton = () => screen.getByRole('button', { name: 'Ask' });
const panel = () => within(screen.getByRole('dialog', { name: 'Ask about the demo' }));

async function openPanel(aiClient = fakeAiClient(), path = '/') {
  const result = renderRoute(path, { mode: 'demo', aiClient });
  await result.user.click(askButton());
  return { ...result, aiClient };
}

function answer(overrides: Partial<AskAnswer>): AskAnswer {
  return { ...ASK_ANSWER, ...overrides };
}

describe('Ask panel', () => {
  it('is offered only in demo mode with an API', () => {
    const personal = renderRoute('/', { mode: 'personal', aiClient: fakeAiClient() });
    expect(screen.queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument();
    personal.unmount();

    const noApi = renderRoute('/', { mode: 'demo', aiClient: null });
    expect(screen.queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument();
    noApi.unmount();

    renderRoute('/budgets', { mode: 'demo', aiClient: fakeAiClient() });
    expect(askButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens with the question box focused, explaining what answers use', async () => {
    await openPanel();
    expect(askButton()).toHaveAttribute('aria-expanded', 'true');
    expect(panel().getByLabelText('Your question')).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Answers use the original fictional demo data, not changes you’ve made. Not financial advice.',
    );
    expect(panel().getByLabelText('Your question')).toHaveAccessibleDescription(
      /Don’t type real personal details/,
    );
    expect(panel().getByLabelText('Your question')).toHaveAttribute('maxLength', '300');
  });

  it('asks a suggested question and shows the answer, its figures and its label', async () => {
    const { user, aiClient } = await openPanel();
    expect(panel().getAllByRole('button', { name: /\?|month$/ })).toHaveLength(
      SUGGESTED_QUESTIONS.length,
    );
    await user.click(panel().getByRole('button', { name: 'How much did I spend this month?' }));

    expect(aiClient.ask).toHaveBeenCalledWith(
      'How much did I spend this month?',
      [],
      expect.any(AbortSignal),
    );
    expect(await panel().findByText('You spent £1,133.00 in November 2026.')).toBeVisible();
    const table = panel().getByRole('table', { name: 'November 2026 summary' });
    expect(within(table).getByRole('rowheader', { name: 'Spending' })).toBeVisible();
    expect(within(table).getByRole('cell', { name: '£1,133.00' })).toBeVisible();
    expect(
      panel().getByText('AI-generated from fictional data. Not financial advice.'),
    ).toBeVisible();
  });

  it('sends on Enter, adds a line on Shift+Enter, and asks for text first', async () => {
    const { user, aiClient } = await openPanel();
    const box = panel().getByLabelText('Your question');

    await user.type(box, '{Enter}');
    expect(panel().getByText('Type a question first.')).toBeVisible();
    expect(aiClient.ask).not.toHaveBeenCalled();

    await user.type(box, 'Budgets{Shift>}{Enter}{/Shift}in October?');
    expect(box).toHaveValue('Budgets\nin October?');
    await user.type(box, '{Enter}');

    expect(aiClient.ask).toHaveBeenCalledWith('Budgets\nin October?', [], expect.any(AbortSignal));
    expect(box).toHaveValue('');
  });

  it('sends the last three answered turns as context', async () => {
    const ask = vi.fn<AiClient['ask']>(() => Promise.resolve(ASK_ANSWER));
    const { user } = await openPanel(fakeAiClient({ ask }));
    const box = panel().getByLabelText('Your question');
    for (const q of ['One?', 'Two?', 'Three?', 'Four?']) {
      await user.type(box, `${q}{Enter}`);
      await panel().findAllByText('You spent £1,133.00 in November 2026.');
    }
    await user.type(box, 'Five?{Enter}');

    const history = ask.mock.calls.at(-1)?.[1];
    expect(history?.map((t) => t.question)).toEqual(['Two?', 'Three?', 'Four?']);
  });

  it('shows refusals plainly, and says why AI wasn’t used for a calculated answer', async () => {
    const ask = vi
      .fn<AiClient['ask']>()
      .mockResolvedValueOnce(
        answer({
          kind: 'refusal',
          source: 'rule',
          model: null,
          sentences: ['I can’t give financial advice or recommendations.'],
          lookups: [],
          notice: 'Not financial advice.',
        }),
      )
      .mockResolvedValueOnce(
        answer({
          source: 'fallback',
          model: null,
          sentences: ['Here are the figures the app calculated for your question.'],
          notice: 'Calculated from fictional data. Not financial advice.',
          fallbackReason: 'ungrounded',
        }),
      );
    const { user } = await openPanel(fakeAiClient({ ask }));
    const box = panel().getByLabelText('Your question');

    await user.type(box, 'Should I invest?{Enter}');
    expect(
      await panel().findByText('I can’t give financial advice or recommendations.'),
    ).toBeVisible();
    expect(panel().queryByText('Not financial advice.')).not.toBeInTheDocument();
    expect(panel().queryByRole('table')).not.toBeInTheDocument();

    await user.type(box, 'October?{Enter}');
    expect(
      await panel().findByText(
        'Calculated from fictional data. Not financial advice. AI wasn’t used because the AI’s answer used figures it wasn’t given.',
      ),
    ).toBeVisible();
    expect(panel().getByRole('table', { name: 'November 2026 summary' })).toBeVisible();
  });

  it('explains a failure and asks again on request', async () => {
    const ask = vi
      .fn<AiClient['ask']>()
      .mockRejectedValueOnce(new AiRequestError('quota'))
      .mockResolvedValueOnce(ASK_ANSWER);
    const { user } = await openPanel(fakeAiClient({ ask }));
    await user.type(panel().getByLabelText('Your question'), 'Spending?{Enter}');

    expect(await panel().findByText(/free demo AI allowance has been used/)).toBeVisible();
    await user.click(panel().getByRole('button', { name: 'Try again' }));

    expect(await panel().findByText('You spent £1,133.00 in November 2026.')).toBeVisible();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(panel().getAllByText('Spending?')).toHaveLength(1);
  });

  it('keeps the conversation when closed and reopened, and clears it on request', async () => {
    const { user } = await openPanel();
    await user.type(panel().getByLabelText('Your question'), 'Spending?{Enter}');
    await panel().findByText('You spent £1,133.00 in November 2026.');

    await user.keyboard('{Escape}');
    // Focus going back to the Ask button is the browser's own <dialog> behaviour, checked in a real browser.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(askButton());
    expect(panel().getByText('You spent £1,133.00 in November 2026.')).toBeVisible();
    await user.click(panel().getByRole('button', { name: 'Clear' }));
    expect(panel().queryByText('Spending?')).not.toBeInTheDocument();
    expect(panel().getByRole('button', { name: 'How are my budgets doing?' })).toBeVisible();
  });

  it('is gone, with its conversation, when you switch to your own data', async () => {
    const { user } = await openPanel();
    await user.type(panel().getByLabelText('Your question'), 'Spending?{Enter}');
    await panel().findByText('You spent £1,133.00 in November 2026.');
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('switch', { name: 'Demo mode' }));
    expect(screen.queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'Demo mode' }));
    await user.click(askButton());
    expect(panel().queryByText('Spending?')).not.toBeInTheDocument();
  });
});

describe('historyFrom', () => {
  it('keeps answered turns only, cutting long answers to what the server accepts', () => {
    const long = 'x'.repeat(400);
    const history = historyFrom([
      { id: 1, question: 'Failed?', status: 'failed', message: 'No.' },
      { id: 2, question: 'Long?', status: 'done', answer: answer({ sentences: [long] }) },
      { id: 3, question: 'Waiting?', status: 'pending' },
    ]);
    expect(history).toEqual([{ question: 'Long?', answer: `${'x'.repeat(299)}…` }]);
    expect(history[0]?.answer).toHaveLength(300);
  });
});
