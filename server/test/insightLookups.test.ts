import { describe, expect, it } from 'vitest';
import type { AskAnswer } from '../../src/shared/api/contracts';
import { generateDemoData } from '../../src/shared/demo/demoData';
import {
  findUnusualTransactions,
  monthChanges,
  spendingPace,
} from '../../src/shared/finance/insights';
import { formatPence } from '../../src/utils/money';
import type { LookupCall } from '../src/ai/assistant/lookups';
import { checkCall, lookupContext, runLookup } from '../src/ai/assistant/lookups';
import { createMockProvider } from '../src/ai/mockProvider';
import { NOW, setup } from './helpers';

const data = generateDemoData(NOW);
const context = lookupContext(data, NOW);

function run(call: LookupCall) {
  const checked = checkCall(call, context);
  if (!checked.ok) throw new Error(checked.reason);
  return runLookup(checked.call, context);
}

const value = (rows: { label: string; value: string }[], label: string) =>
  rows.find((r) => r.label === label)?.value;

describe('insight lookups', () => {
  it('need a month for unusualSpending and whatChanged, but not spendingPace', () => {
    for (const tool of ['unusualSpending', 'whatChanged'] as const) {
      expect(checkCall({ tool }, context)).toMatchObject({ ok: false });
      expect(checkCall({ tool, month: '2020-01' }, context)).toMatchObject({ ok: false });
    }
    expect(checkCall({ tool: 'spendingPace' }, context)).toMatchObject({ ok: true });
  });

  it('unusualSpending lists the month’s flagged payments with their reasons', () => {
    const unusual = findUnusualTransactions(data.transactions, context.today);
    for (const month of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
      const expected = data.transactions.filter(
        (t) => unusual.has(t.id) && t.date.startsWith(month),
      );
      const result = run({ tool: 'unusualSpending', month });
      expect(value(result.rows, 'Unusual payments')).toBe(
        expected.length > 0 ? String(expected.length) : 'None',
      );
    }
    const september = run({ tool: 'unusualSpending', month: '2026-09' });
    expect(september.rows.some((r) => r.value.endsWith('First payment here'))).toBe(true);
  });

  it('whatChanged gives each category against its usual, and the payee behind it', () => {
    const changes = monthChanges(data.transactions, '2026-10', context.today);
    const result = run({ tool: 'whatChanged', month: '2026-10' });
    expect(result.title).toBe('What changed, October 2026');
    expect(value(result.rows, 'Usual is the middle of')).toBe(
      'September 2026, August 2026 and July 2026',
    );
    const [first] = changes?.categories ?? [];
    if (first) {
      expect(result.rows[1]?.value).toContain(`against a usual ${formatPence(first.usualPence)}`);
    } else {
      expect(value(result.rows, 'Changes from usual')).toBe('None big enough to mention');
    }
  });

  it('whatChanged says when there is nothing earlier to compare with', () => {
    const result = run({ tool: 'whatChanged', month: context.earliest });
    expect(result.rows).toEqual([{ label: 'Compared with', value: 'No earlier months' }]);
  });

  it('spendingPace compares this month so far with the same day before', () => {
    const pace = spendingPace(data.transactions, context.today);
    const result = run({ tool: 'spendingPace' });
    expect(pace).not.toBeNull();
    expect(value(result.rows, 'Spent by the 15th')).toBe(formatPence(pace?.spentPence ?? 0));
    expect(value(result.rows, 'Usual by the 15th')).toBe(formatPence(pace?.typicalByNowPence ?? 0));
    expect(value(result.rows, 'A usual whole month')).toBe(
      formatPence(pace?.typicalMonthPence ?? 0),
    );
  });
});

describe('the mock provider’s Ask plans', () => {
  async function toolFor(question: string): Promise<string | undefined> {
    const response = await setup({ aiProvider: createMockProvider() }).call('/api/v1/ai/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    return (await response.json<AskAnswer>()).lookups[0]?.tool;
  }

  it.each([
    ['How much have I spent?', 'monthSummary'],
    ['Was anything unusual this month?', 'unusualSpending'],
    ['Am I spending faster than usual?', 'spendingPace'],
    ['Why was Shopping higher last month?', 'whatChanged'],
  ])('“%s” uses %s', async (question, tool) => {
    expect(await toolFor(question)).toBe(tool);
  });
});
