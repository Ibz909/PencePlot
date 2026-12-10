import { describe, expect, it } from 'vitest';
import { generateDemoData } from '../../src/shared/demo/demoData';
import { getMonthBudgets } from '../../src/shared/finance/budgets';
import { spendingByCategory } from '../../src/shared/finance/spending';
import { cashFlow, transactionsInMonth } from '../../src/shared/finance/totals';
import { formatPence } from '../../src/utils/money';
import type { LookupCall } from '../src/ai/assistant/lookups';
import { checkCall, lookupContext, runLookup } from '../src/ai/assistant/lookups';
import { NOW } from './helpers';

const data = generateDemoData(NOW);
const context = lookupContext(data, NOW);

function run(call: LookupCall) {
  const checked = checkCall(call, context);
  if (!checked.ok) throw new Error(checked.reason);
  return runLookup(checked.call, context);
}

const value = (rows: { label: string; value: string }[], label: string) =>
  rows.find((r) => r.label === label)?.value;

describe('assistant lookups', () => {
  it('cover the demo’s six months, ending this month', () => {
    expect(context).toMatchObject({ today: '2026-11-15', earliest: '2026-06', latest: '2026-11' });
  });

  it('monthSummary uses the finance engine’s figures', () => {
    const flow = cashFlow(transactionsInMonth(data.transactions, '2026-10'));
    const result = run({ tool: 'monthSummary', month: '2026-10' });

    expect(result.title).toBe('October 2026 summary');
    expect(value(result.rows, 'Income')).toBe(formatPence(flow.incomePence));
    expect(value(result.rows, 'Spending')).toBe(formatPence(flow.expensesPence));
  });

  it('refuses a month-based lookup with no month, rather than assuming this month', () => {
    for (const tool of [
      'monthSummary',
      'spendingByCategory',
      'budgetStatus',
      'compareMonths',
    ] as const) {
      expect(checkCall({ tool }, context)).toEqual({
        ok: false,
        reason: 'Which month do you mean? The demo covers June 2026 to November 2026.',
      });
      expect(checkCall({ tool, month: null }, context).ok).toBe(false);
    }
    // findTransactions searches every month when none is given.
    expect(checkCall({ tool: 'findTransactions', text: 'rent' }, context).ok).toBe(true);
  });

  it('spendingByCategory lists categories with their share, and the total', () => {
    const { totalPence, categories } = spendingByCategory(data.transactions, ['2026-10']);
    const result = run({ tool: 'spendingByCategory', month: '2026-10' });
    const [largest] = categories;

    expect(result.rows[0]?.value).toBe(
      `${formatPence(largest?.totalPence ?? 0)} (${String(largest?.sharePercent)}%)`,
    );
    expect(value(result.rows, 'Total')).toBe(formatPence(totalPence));
    expect(result.rows.length).toBeLessThanOrEqual(9);
  });

  it('compareMonths defaults to the month before, and refuses comparing a month with itself', () => {
    const result = run({ tool: 'compareMonths', month: '2026-10' });
    expect(result.title).toBe('October 2026 compared with September 2026');
    expect(value(result.rows, 'Change in spending')).toMatch(/^(£[\d,.]+ (more|less)|No change)/);

    expect(
      checkCall({ tool: 'compareMonths', month: '2026-10', otherMonth: '2026-10' }, context),
    ).toMatchObject({ ok: false });
  });

  it('budgetStatus shows each budget as the Budgets page does', () => {
    const { categories } = getMonthBudgets(data.budgets, data.transactions, '2026-11');
    const result = run({ tool: 'budgetStatus', month: '2026-11' });
    const [first] = categories;

    expect(result.rows.length).toBe(
      categories.length + (data.budgets.some((b) => b.scope === 'overall') ? 1 : 0),
    );
    expect(result.rows.map((r) => r.value).join('\n')).toContain(
      `${formatPence(first?.spentPence ?? 0)} of ${formatPence(first?.budget.limitPence ?? 0)}`,
    );
  });

  it('recurringPayments and savingsGoals need no arguments', () => {
    expect(run({ tool: 'recurringPayments' }).rows.length).toBeGreaterThan(2);
    const goals = run({ tool: 'savingsGoals' });
    expect(goals.rows.map((r) => r.label).sort()).toEqual(
      data.savingsGoals.map((g) => g.name).sort(),
    );
    expect(goals.rows[0]?.value).toMatch(/^£[\d,.]+ of £[\d,.]+ \(\d+%/);
  });

  it('findTransactions filters by category label or ID and month, showing at most 10', () => {
    const byLabel = run({
      tool: 'findTransactions',
      category: 'Food & Groceries',
      month: '2026-10',
    });
    const byId = run({ tool: 'findTransactions', category: 'food_groceries', month: '2026-10' });
    const count = data.transactions.filter(
      (t) => t.categoryId === 'food_groceries' && t.date.startsWith('2026-10'),
    ).length;

    expect(byLabel).toEqual(byId);
    expect(value(byLabel.rows, 'Matching transactions')).toBe(String(count));
    expect(byLabel.rows.length).toBeLessThanOrEqual(13);
  });

  it('refuses months outside the demo and unknown categories, with reasons the app wrote', () => {
    expect(checkCall({ tool: 'monthSummary', month: '2025-01' }, context)).toEqual({
      ok: false,
      reason: 'The demo covers June 2026 to November 2026.',
    });
    expect(checkCall({ tool: 'monthSummary', month: 'next month' }, context)).toMatchObject({
      ok: false,
    });
    expect(checkCall({ tool: 'findTransactions', category: 'Casino' }, context)).toEqual({
      ok: false,
      reason: 'There is no category with that name.',
    });
  });

  it('is deterministic', () => {
    expect(run({ tool: 'recurringPayments' })).toEqual(run({ tool: 'recurringPayments' }));
  });
});
