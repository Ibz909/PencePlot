import { describe, expect, it, vi } from 'vitest';
import {
  isGrounded,
  moneyMentioned,
  percentagesMentioned,
  readsAsAdvice,
  readsAsJudgement,
} from '../src/ai/guards';
import type { AiRequest } from '../src/ai/provider';
import { AiUnavailableError } from '../src/ai/provider';
import type { AiBinding } from '../src/ai/workersAiProvider';
import { createWorkersAiProvider, readReply } from '../src/ai/workersAiProvider';

const request: AiRequest = {
  task: 'parse-transaction',
  messages: [
    { role: 'system', content: 'rules' },
    { role: 'user', content: 'data' },
  ],
  jsonSchema: { type: 'object' },
  maxOutputTokens: 300,
  input: {},
};

/** A fake binding, with the mock function kept apart so tests can inspect calls. */
function binding(run: AiBinding['run']) {
  const fn = vi.fn(run);
  return { ai: { run: fn } satisfies AiBinding, run: fn };
}

async function reasonFor(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof AiUnavailableError ? error.reason : 'not an AiUnavailableError';
  }
}

describe('Workers AI provider', () => {
  it('sends gpt-oss models Chat Completions inputs with a JSON schema', async () => {
    const { ai, run } = binding(() =>
      Promise.resolve({ choices: [{ message: { content: '{}' } }] }),
    );
    await createWorkersAiProvider(ai, '@cf/openai/gpt-oss-20b').generate(request);

    expect(run).toHaveBeenCalledWith('@cf/openai/gpt-oss-20b', {
      messages: request.messages,
      max_completion_tokens: 300,
      reasoning_effort: 'low',
      response_format: { type: 'json_schema', json_schema: { type: 'object' } },
    });
  });

  it('sends other models the Workers AI JSON mode inputs', async () => {
    const { ai, run } = binding(() => Promise.resolve({ response: '{}' }));
    await createWorkersAiProvider(ai, '@cf/mistralai/mistral-small-3.1-24b-instruct').generate(
      request,
    );
    expect(run.mock.calls[0]?.[1]).toEqual({
      messages: request.messages,
      max_tokens: 300,
      response_format: { type: 'json_schema', json_schema: { type: 'object' } },
    });
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const { ai } = binding(() => new Promise(() => undefined));
      const pending = createWorkersAiProvider(ai, '@cf/openai/gpt-oss-20b', {
        timeoutMs: 1000,
      }).generate(request);
      const reason = reasonFor(pending);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await reason).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [
      'the daily allowance',
      '4006: you have used up your daily free allocation of 10,000 neurons',
      'quota',
    ],
    ['anything else', 'Internal server error', 'error'],
  ])('reports %s', async (_case, message, reason) => {
    const { ai } = binding(() => Promise.reject(new Error(message)));
    expect(
      await reasonFor(createWorkersAiProvider(ai, '@cf/openai/gpt-oss-20b').generate(request)),
    ).toBe(reason);
  });
});

describe('readReply', () => {
  it('reads Chat Completions replies and token usage', () => {
    expect(
      readReply(
        {
          choices: [{ message: { content: '{"a":1}' } }],
          usage: { prompt_tokens: 120, completion_tokens: 40 },
        },
        'm',
      ),
    ).toEqual({ text: '{"a":1}', model: 'm', usage: { inputTokens: 120, outputTokens: 40 } });
  });

  it('reads Workers AI replies, including already-parsed JSON', () => {
    expect(readReply({ response: 'hi' }, 'm')).toEqual({ text: 'hi', model: 'm' });
    expect(readReply({ response: { a: 1 } }, 'm').text).toBe('{"a":1}');
  });

  it.each([null, 'text', {}, { response: '  ' }, { choices: [] }, { choices: [{ message: {} }] }])(
    'treats %j as invalid output',
    (raw) => {
      expect(() => readReply(raw, 'm')).toThrow(AiUnavailableError);
    },
  );
});

describe('guards', () => {
  it.each([
    'You should cut back on takeaways.',
    'We recommend a budget for dining.',
    'Consider investing the surplus.',
    'An ISA could help.',
    'Paying into a pension is wise.',
  ])('flags advice: %s', (text) => {
    expect(readsAsAdvice(text)).toBe(true);
  });

  it.each([
    'Spending on Restaurants was £120.00, up from £80.00.',
    'Rent was the largest category at 41% of spending.',
  ])('allows a plain description: %s', (text) => {
    expect(readsAsAdvice(text)).toBe(false);
  });

  it.each([
    'It does not appear to be a concern.',
    'You are spending too much on takeaways.',
    'Your savings are doing well.',
    'That is a healthy amount left over.',
    'Well done on staying under budget.',
    'This overspending is worrying.',
    'It does not appear to be a large expense right now.',
    'Spending seems high this month.',
    'That is a reasonable amount for groceries.',
    'Rent is a big expense.',
    'You spent a lot on takeaways.',
  ])('flags a judgement: %s', (text) => {
    expect(readsAsJudgement(text)).toBe(true);
  });

  it.each([
    'Groceries were £120.00 of £100.00 (120%, over).',
    'Spending rose by £209.45, the biggest change being Shopping.',
    'Health & Fitness was £35.00.',
    'The largest category was Rent & Housing at £950.00 (54.3%).',
    'All categories are well within their limits.',
    'The total amount spent was £1,750.93.',
  ])('allows a description, including the budget status "over": %s', (text) => {
    expect(readsAsJudgement(text)).toBe(false);
  });

  it('reads £ amounts in pence and percentages', () => {
    expect(moneyMentioned('£1,517.40, £5 and £3.5')).toEqual([151740, 500, 350]);
    expect(percentagesMentioned('41% and 12.5 %')).toEqual([41, 12.5]);
  });

  it('accepts only figures the model was given, with percentages rounded at most', () => {
    const facts = { pence: [151740, -2500], percents: [41.3] };
    expect(isGrounded('Left over: £1,517.40. Rent: 41%.', facts)).toBe(true);
    expect(isGrounded('Refunds of £25.00.', facts)).toBe(true);
    expect(isGrounded('Left over: £1,517.41.', facts)).toBe(false);
    expect(isGrounded('Rent: 45%.', facts)).toBe(false);
    expect(isGrounded('No figures at all.', facts)).toBe(true);
  });
});
