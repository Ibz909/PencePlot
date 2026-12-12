import { describe, expect, it } from 'vitest';
import { DemoExplanationSchema } from '../../src/shared/api/contracts';
import { generateDemoData } from '../../src/shared/demo/demoData';
import { explainInsight } from '../../src/shared/finance/insightExplanation';
import { worthALook } from '../../src/shared/finance/insights';
import { createMockProvider } from '../src/ai/mockProvider';
import { multiplesGrounded } from '../src/ai/guards';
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
      expect(parsed.sentences).toEqual(facts.sentences.slice(0, 3));
      expect(parsed.notice).toBe('AI-generated from fictional data. Not financial advice.');
      expect(logs[0]?.ai).toMatchObject({ task: 'explain', outcome: 'ok' });

      // The model sees the app's sentences and comparison only, as quoted data after the rules.
      const [request] = mock.requests;
      expect(request?.messages.map((m) => m.role)).toEqual(['system', 'user']);
      expect(request?.input).toEqual({
        item: facts.sentences[0],
        facts: facts.sentences,
        comparedWith: facts.comparedWith,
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
