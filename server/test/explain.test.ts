import { describe, expect, it } from 'vitest';
import { DemoExplanationSchema } from '../../src/shared/api/contracts';
import { generateDemoData } from '../../src/shared/demo/demoData';
import { explainInsight } from '../../src/shared/finance/insightExplanation';
import { worthALook } from '../../src/shared/finance/insights';
import { createMockProvider } from '../src/ai/mockProvider';
import {
  comparesCounts,
  comparisonsGrounded,
  directionsClaimed,
  multiplesGrounded,
} from '../src/ai/guards';
import { generateExplanation } from '../src/ai/tasks/explain';
import { fallbackSentences, insightFacts } from '../src/ai/tasks/insights';
import type { AppOptions } from '../src/env';
import type { ErrorJson } from './helpers';
import { NOW, setup } from './helpers';

const TODAY = '2026-11-15';
const demo = generateDemoData(NOW).transactions;
const items = worthALook(demo, '2026-11', TODAY);

async function explain(options: AppOptions, query: string) {
  const { call, logs } = setup(options);
  const response = await call(`/api/v1/ai/explain${query}`);
  return { response, body: await response.json<unknown>(), logs };
}

describe('GET /api/v1/ai/explain', () => {
  it('has items to explain in the demo', () => {
    expect(items.length).toBeGreaterThan(0);
  });

  it('explains each of the month’s items from the app’s own facts, labelled as AI', async () => {
    for (const item of items) {
      const mock = createMockProvider();
      const { response, body, logs } = await explain(
        { aiProvider: mock },
        `?month=2026-11&item=${encodeURIComponent(item.id)}`,
      );
      const parsed = DemoExplanationSchema.parse(body);
      const facts = explainInsight(demo, item, TODAY);

      expect(response.status).toBe(200);
      expect(parsed).toMatchObject({ item: item.id, source: 'ai', model: 'mock' });
      expect(parsed.sentences).toEqual([
        ...facts.sentences.filter((s) => !facts.method.includes(s)).slice(0, 2),
        ...facts.method,
      ]);
      expect(parsed.notice).toBe('AI-generated from fictional data. Not financial advice.');
      expect(logs[0]?.ai).toMatchObject({ task: 'explain', outcome: 'ok' });

      // The model sees what happened, as quoted data after the rules; not the app's rule or the earlier amounts.
      const [request] = mock.requests;
      expect(request?.messages.map((m) => m.role)).toEqual(['system', 'user']);
      expect(request?.input).toEqual({
        facts: facts.sentences.filter((s) => !facts.method.includes(s)),
      });
    }
  });

  it.each([
    ['an invented amount', 'It was £999.99 more than usual.', 'ungrounded'],
    ['an invented multiple', 'It was 4.2× the usual amount.', 'ungrounded'],
    ['advice', 'You should cut back on this.', 'advice'],
    ['a judgement', 'This is too much for one payment.', 'judgement'],
  ])('falls back to the app’s sentences on %s', async (_, sentence, reason) => {
    const item = items[0];
    if (!item) throw new Error('no item');
    const { body, logs } = await explain(
      { aiProvider: createMockProvider(() => JSON.stringify({ sentences: [sentence] })) },
      `?month=2026-11&item=${encodeURIComponent(item.id)}`,
    );
    const parsed = DemoExplanationSchema.parse(body);

    expect(parsed).toMatchObject({ source: 'fallback', model: null, fallbackReason: reason });
    expect(parsed.sentences).toEqual(explainInsight(demo, item, TODAY).sentences);
    expect(parsed.notice).toBe('Calculated from fictional data. Not financial advice.');
    expect(logs[0]?.ai).toMatchObject({ task: 'explain', outcome: 'fallback', reason });
  });

  it('still explains, from the app’s sentences, with no AI configured', async () => {
    const item = items[0];
    if (!item) throw new Error('no item');
    const { body } = await explain(
      { aiProvider: null },
      `?month=2026-11&item=${encodeURIComponent(item.id)}`,
    );
    expect(DemoExplanationSchema.parse(body)).toMatchObject({
      source: 'fallback',
      fallbackReason: 'not-configured',
    });
  });

  it('answers 404 for an item that isn’t in that month of the demo', async () => {
    const { response, body } = await explain(
      { aiProvider: createMockProvider() },
      '?month=2026-11&item=unusual:my-own-transaction',
    );
    expect(response.status).toBe(404);
    expect((body as ErrorJson).error.code).toBe('NOT_FOUND');
  });

  it.each([
    ['no item', '?month=2026-11'],
    ['a malformed item', '?month=2026-11&item=%3Cscript%3E'],
    ['an unknown kind', '?month=2026-11&item=salary:2026-11'],
    ['a month outside the demo', '?month=2025-01&item=pace:2025-01'],
  ])('refuses %s', async (_, query) => {
    const mock = createMockProvider();
    const { response } = await explain({ aiProvider: mock }, query);
    expect(response.status).toBe(400);
    expect(mock.requests).toHaveLength(0);
  });
});

describe('explanations from the 12 Dec 2026 evaluation', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const transactions = generateDemoData(now).transactions;
  const shopping = (month: string) => {
    const item = worthALook(transactions, month, '2026-12-03').find(
      (i) => i.id === `change:${month}:shopping`,
    );
    if (!item) throw new Error('no shopping change');
    return explainInsight(transactions, item, '2026-12-03');
  };
  const reply = (...sentences: string[]) => createMockProvider(() => JSON.stringify({ sentences }));

  it('rejects the false comparison with a month the model is no longer given', async () => {
    const result = await generateExplanation(
      reply('October’s £45.00 is also lower than August’s £36.00.'),
      shopping('2026-10'),
    );
    expect(result).toMatchObject({ source: 'fallback', fallbackReason: 'ungrounded' });
  });

  it('rejects real figures compared the wrong way round', async () => {
    const result = await generateExplanation(
      reply('Shopping rose to £45.00 from a usual £89.00.'),
      shopping('2026-10'),
    );
    expect(result).toMatchObject({ source: 'fallback', fallbackReason: 'comparison' });
  });

  it('adds how the app decides in the app’s own words', async () => {
    const explanation = shopping('2026-10');
    const words = 'Shopping was £44.00 less than usual, mostly Clothes shopping.';
    const result = await generateExplanation(reply(words), explanation);
    expect(result.source).toBe('ai');
    expect(result.sentences).toEqual([words, ...explanation.method]);
    expect(explanation.method.join(' ')).toContain('A change is marked from £25.00');
  });

  it('gives the model a fall in words, never as a negative number', () => {
    const { facts } = insightFacts(transactions, '2026-10', '2026-12-03');
    expect(facts.spendingAgainstPreviousMonth).toBe('20.7% less than in September 2026');
    expect(JSON.stringify(facts)).not.toMatch(/[-−]\d/);
  });

  it('doesn’t compare a month in progress with a whole one', () => {
    const { facts, figures } = insightFacts(transactions, '2026-12', '2026-12-03');
    expect(facts.month).toBe('December 2026 so far');
    expect(facts.spendingAgainstPreviousMonth).toBeNull();
    expect(figures.percents).not.toContain(42.2);
    expect(fallbackSentences(facts).join(' ')).not.toContain('November 2026');
  });
});

describe('comparison checks', () => {
  it.each([
    ['Spending rose by 12%.', ['more']],
    ['Spending was down 12% on last month.', ['less']],
    ['Spending was up £5.00.', ['more']],
    ['Rent made up 51.3% of spending.', []],
    ['This was mostly down to clothes.', []],
    ['The reason behind it was a course.', []],
    ['This month is £40.00 behind.', ['less']],
  ])('reads the direction of "%s"', (text, expected) => {
    expect(directionsClaimed(text)).toEqual(expected);
  });

  it('catches claims about how many payments there were', () => {
    expect(comparesCounts('£44.00 less, mainly due to fewer clothes purchases.')).toBe(true);
    expect(comparesCounts('This came from more takeaway orders.')).toBe(true);
    expect(comparesCounts('Spending was 12% more than in October 2026.')).toBe(false);
  });

  it('needs each comparison to match one the app worked out', () => {
    const known = [
      { direction: 'less' as const, mentions: ['20.7%', 'September 2026'] },
      { direction: 'more' as const, mentions: ['£949.07'] },
    ];
    expect(comparisonsGrounded(['Spending fell 20.7%.'], known)).toBe(true);
    expect(comparisonsGrounded(['Spending rose 20.7%.'], known)).toBe(false);
    expect(comparisonsGrounded(['A net increase of £949.07.'], known)).toBe(true);
    expect(comparisonsGrounded(['Food was lower than Rent.'], known)).toBe(false);
    expect(comparisonsGrounded(['Rent was £950.00.'], known)).toBe(true);
  });
});

describe('multiplesGrounded', () => {
  it('accepts only multiples it was given, written as × or times', () => {
    expect(multiplesGrounded('1.9× your usual', [1.9])).toBe(true);
    expect(multiplesGrounded('1.9 times your usual', [1.9])).toBe(true);
    expect(multiplesGrounded('2 times as much', [1.9])).toBe(false);
    expect(multiplesGrounded('No multiples here, just £5.00.', [])).toBe(true);
  });
});

describe('GET /api/v1/ai/insights with what changed', () => {
  it('gives the model the month’s changes from usual and what stood out', async () => {
    const mock = createMockProvider();
    await setup({ aiProvider: mock }).call('/api/v1/ai/insights?month=2026-11');
    const input = mock.requests[0]?.input as {
      changesFromUsual: unknown[];
      standsOut: string[];
    };
    expect(Array.isArray(input.changesFromUsual)).toBe(true);
    expect(Array.isArray(input.standsOut)).toBe(true);
    expect(input.changesFromUsual.length + input.standsOut.length).toBeGreaterThan(0);
  });

  it('accepts a summary that mentions a change from usual, and rejects an invented multiple', async () => {
    const { call } = setup({
      aiProvider: createMockProvider((request) => {
        const facts = request.input as {
          changesFromUsual: { category: string; difference: string }[];
        };
        const first = facts.changesFromUsual[0];
        return JSON.stringify({
          sentences: [
            `${first?.category ?? 'Nothing'} was ${first?.difference ?? ''} more than usual.`,
          ],
        });
      }),
    });
    const ok = DemoExplanationSchema.omit({ item: true }).parse(
      await (await call('/api/v1/ai/insights?month=2026-11')).json(),
    );
    expect(ok.source).toBe('ai');

    const { call: callBad } = setup({
      aiProvider: createMockProvider(() =>
        JSON.stringify({ sentences: ['Spending was 7.5× the usual amount.'] }),
      ),
    });
    const bad = DemoExplanationSchema.omit({ item: true }).parse(
      await (await callBad('/api/v1/ai/insights?month=2026-11')).json(),
    );
    expect(bad).toMatchObject({ source: 'fallback', fallbackReason: 'ungrounded' });
  });
});
