import { z } from 'zod';
import type { LookupResult } from '../../../../src/shared/api/contracts';
import { CATEGORY_DEFINITIONS, getCategoryDefinition } from '../../../../src/shared/categories';
import { DEMO_MONTHS } from '../../../../src/shared/demo/demoData';
import { getMonthBudgets } from '../../../../src/shared/finance/budgets';
import { getAllGoalProgress } from '../../../../src/shared/finance/goals';
import {
  monthPayments,
  paymentTotals,
  upcomingPayments,
} from '../../../../src/shared/finance/recurringPayments';
import { compareMonths, spendingByCategory } from '../../../../src/shared/finance/spending';
import { cashFlow, flowOf, transactionsInMonth } from '../../../../src/shared/finance/totals';
import {
  listOf,
  ordinalDay,
  unusualReasonPhrase,
} from '../../../../src/shared/finance/insightExplanation';
import {
  findUnusualTransactions,
  monthChanges,
  spendingPace,
} from '../../../../src/shared/finance/insights';
import { payeeOf } from '../../../../src/shared/finance/regularPayments';
import type { AppData } from '../../../../src/models/appData';
import type { IsoDate, MonthKey } from '../../../../src/utils/dates';
import {
  currentMonthKey,
  formatDisplayDate,
  formatMonthLabel,
  shiftMonth,
  todayIsoDate,
} from '../../../../src/utils/dates';
import { formatPence, formatSignedPence } from '../../../../src/utils/money';

/**
 * The assistant's lookups: read-only, deterministic questions the finance
 * engine answers from the server's synthetic demo. The model may only
 * choose among these and fill in their arguments; it never sees the data
 * itself, only what a lookup returns.
 */
export const LOOKUP_NAMES = [
  'monthSummary',
  'spendingByCategory',
  'compareMonths',
  'budgetStatus',
  'recurringPayments',
  'savingsGoals',
  'findTransactions',
  'unusualSpending',
  'whatChanged',
  'spendingPace',
] as const;
export type LookupName = (typeof LOOKUP_NAMES)[number];

/** What each lookup does and which arguments it takes, for the prompt. */
export const LOOKUP_DESCRIPTIONS: Record<LookupName, string> = {
  monthSummary: 'Income, spending, net and number of transactions in one month. Args: month.',
  spendingByCategory: 'Spending per category in one month, largest first. Args: month.',
  compareMonths:
    'Income and spending in two months, and the categories that changed most. Args: month, otherMonth (the earlier month).',
  budgetStatus: 'Each budget’s limit, amount spent and status in one month. Args: month.',
  recurringPayments:
    'The next recurring payments from today, and this month’s recurring totals. No args.',
  savingsGoals: 'Each savings goal’s target, amount saved, status and target date. No args.',
  findTransactions:
    'Up to 10 matching transactions, newest first, with their count and totals. Args (all optional): month, category, text (a word in the description or merchant).',
  unusualSpending:
    'Payments in one month that stand out against the person’s own history (well above the usual for that payee or category, a large first payment somewhere new, or a possible duplicate), with the reason. Args: month.',
  whatChanged:
    'Categories that spent noticeably more or less than usual in one month, where usual is the middle of up to three earlier months, and the payees behind each change. Use for "why" and "what changed" questions. Args: month.',
  spendingPace:
    'This month’s spending so far against what earlier months had spent by the same day, and a usual whole month. No args.',
};

/** One requested lookup as the model writes it. Unused arguments may be left out or null. */
export const LookupCallSchema = z.object({
  tool: z.enum(LOOKUP_NAMES),
  month: z.string().max(7).nullish(),
  otherMonth: z.string().max(7).nullish(),
  category: z.string().max(40).nullish(),
  text: z.string().max(40).nullish(),
});
export type LookupCall = z.infer<typeof LookupCallSchema>;

/** The data a lookup reads, and the dates it is relative to. */
export interface LookupContext {
  data: AppData;
  today: IsoDate;
  /** The months the demo covers, oldest first. */
  earliest: MonthKey;
  latest: MonthKey;
}

export function lookupContext(data: AppData, now: Date): LookupContext {
  const latest = currentMonthKey(now);
  return {
    data,
    today: todayIsoDate(now),
    earliest: shiftMonth(latest, -(DEMO_MONTHS - 1)),
    latest,
  };
}

/** A lookup with its arguments checked, ready to run. */
type CheckedCall =
  | {
      tool:
        'monthSummary' | 'spendingByCategory' | 'budgetStatus' | 'unusualSpending' | 'whatChanged';
      month: MonthKey;
    }
  | { tool: 'compareMonths'; month: MonthKey; otherMonth: MonthKey }
  | { tool: 'recurringPayments' | 'savingsGoals' | 'spendingPace' }
  | {
      tool: 'findTransactions';
      month: MonthKey | null;
      categoryId: string | null;
      text: string | null;
    };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Checks a call's arguments against the demo: months must be ones it
 * covers, categories must exist. Returns a reason the user can read when
 * they don't, written by the app, never by the model.
 */
export function checkCall(
  call: LookupCall,
  context: LookupContext,
): { ok: true; call: CheckedCall } | { ok: false; reason: string } {
  const covers = `The demo covers ${formatMonthLabel(context.earliest)} to ${formatMonthLabel(context.latest)}.`;
  const whichMonth = `Which month do you mean? ${covers}`;
  const month = (value: string | null | undefined, fallback: MonthKey | null) => {
    if (value === null || value === undefined || value === '')
      return { ok: true as const, value: fallback };
    if (!MONTH.test(value) || value < context.earliest || value > context.latest) {
      return { ok: false as const };
    }
    return { ok: true as const, value };
  };

  switch (call.tool) {
    case 'monthSummary':
    case 'spendingByCategory':
    case 'budgetStatus':
    case 'unusualSpending':
    case 'whatChanged': {
      // No month is refused, not read as this month: a model that leaves it
      // out would otherwise describe the wrong month with real figures.
      const m = month(call.month, null);
      if (!m.ok) return { ok: false, reason: covers };
      if (m.value === null) return { ok: false, reason: whichMonth };
      return { ok: true, call: { tool: call.tool, month: m.value } };
    }
    case 'compareMonths': {
      const m = month(call.month, null);
      if (!m.ok) return { ok: false, reason: covers };
      if (m.value === null) return { ok: false, reason: whichMonth };
      const other = month(call.otherMonth, shiftMonth(m.value, -1));
      if (!other.ok || other.value === null || other.value === m.value) {
        return { ok: false, reason: covers };
      }
      return { ok: true, call: { tool: 'compareMonths', month: m.value, otherMonth: other.value } };
    }
    case 'recurringPayments':
    case 'savingsGoals':
    case 'spendingPace':
      return { ok: true, call: { tool: call.tool } };
    case 'findTransactions': {
      const m = month(call.month, null);
      if (!m.ok) return { ok: false, reason: covers };
      let categoryId: string | null = null;
      if (call.category) {
        const wanted = call.category.trim().toLowerCase();
        const found = CATEGORY_DEFINITIONS.find(
          (c) => c.id === wanted || c.label.toLowerCase() === wanted,
        );
        if (!found) return { ok: false, reason: 'There is no category with that name.' };
        categoryId = found.id;
      }
      const text = call.text?.trim() ? call.text.trim().toLowerCase() : null;
      return { ok: true, call: { tool: 'findTransactions', month: m.value, categoryId, text } };
    }
  }
}

const label = (categoryId: string) => getCategoryDefinition(categoryId)?.label ?? categoryId;
const row = (l: string, value: string) => ({ label: l, value });

/** Runs a checked lookup on the demo data. Pure: same data and call, same result. */
export function runLookup(call: CheckedCall, context: LookupContext): LookupResult {
  const { data } = context;
  switch (call.tool) {
    case 'monthSummary': {
      const inMonth = transactionsInMonth(data.transactions, call.month);
      const flow = cashFlow(inMonth);
      return {
        tool: call.tool,
        title: `${formatMonthLabel(call.month)} summary`,
        rows: [
          row('Income', formatPence(flow.incomePence)),
          row('Spending', formatPence(flow.expensesPence)),
          row(flow.netPence >= 0 ? 'Left over' : 'Shortfall', formatPence(Math.abs(flow.netPence))),
          row('Transactions', String(inMonth.length)),
        ],
      };
    }
    case 'spendingByCategory': {
      const { totalPence, categories } = spendingByCategory(data.transactions, [call.month]);
      return {
        tool: call.tool,
        title: `Spending by category, ${formatMonthLabel(call.month)}`,
        rows: [
          ...categories
            .slice(0, 8)
            .map((c) =>
              row(label(c.categoryId), `${formatPence(c.totalPence)} (${String(c.sharePercent)}%)`),
            ),
          row('Total', formatPence(totalPence)),
        ],
      };
    }
    case 'compareMonths': {
      const result = compareMonths(data.transactions, call.month, call.otherMonth);
      const a = formatMonthLabel(call.month);
      const b = formatMonthLabel(call.otherMonth);
      const change = result.current.expensesPence - result.previous.expensesPence;
      const percent =
        result.previous.expensesPence > 0
          ? Math.round((Math.abs(change) / result.previous.expensesPence) * 1000) / 10
          : null;
      const direction = change > 0 ? 'more' : 'less';
      return {
        tool: call.tool,
        title: `${a} compared with ${b}`,
        rows: [
          row(`Income, ${a}`, formatPence(result.current.incomePence)),
          row(`Income, ${b}`, formatPence(result.previous.incomePence)),
          row(`Spending, ${a}`, formatPence(result.current.expensesPence)),
          row(`Spending, ${b}`, formatPence(result.previous.expensesPence)),
          row(
            'Change in spending',
            change === 0
              ? 'No change'
              : `${formatPence(Math.abs(change))} ${direction}${percent === null ? '' : ` (${String(percent)}%)`}`,
          ),
          ...result.categories
            .filter((c) => c.changePence !== 0)
            .slice(0, 5)
            .map((c) =>
              row(
                label(c.categoryId),
                `${formatPence(c.currentPence)} against ${formatPence(c.previousPence)} (${formatPence(Math.abs(c.changePence))} ${c.changePence > 0 ? 'more' : 'less'})`,
              ),
            ),
        ],
      };
    }
    case 'budgetStatus': {
      const { overall, categories } = getMonthBudgets(data.budgets, data.transactions, call.month);
      const status = { normal: 'on track', warning: 'nearly used', exceeded: 'over' } as const;
      const rows = [...(overall ? [overall] : []), ...categories].map((p) =>
        row(
          p.budget.scope === 'overall' ? 'Overall' : label(p.budget.categoryId ?? ''),
          `${formatPence(p.spentPence)} of ${formatPence(p.budget.limitPence)} (${String(p.percentUsed)}%, ${status[p.status]})`,
        ),
      );
      return {
        tool: call.tool,
        title: `Budgets, ${formatMonthLabel(call.month)}`,
        rows: rows.length > 0 ? rows : [row('Budgets', 'None set')],
      };
    }
    case 'recurringPayments': {
      const upcoming = upcomingPayments(data.recurringSchedules, context.today, 8);
      const totals = paymentTotals(
        monthPayments(data.recurringSchedules, data.transactions, context.latest),
      );
      const month = formatMonthLabel(context.latest);
      return {
        tool: call.tool,
        title: 'Recurring payments',
        rows: [
          ...upcoming.map((p) =>
            row(
              `${formatDisplayDate(p.date)}, ${p.description}`,
              formatSignedPence(p.amountPence, p.type === 'income' ? 'in' : 'out'),
            ),
          ),
          row(`Recurring in, ${month}`, formatPence(totals.inPence)),
          row(`Recurring out, ${month}`, formatPence(totals.outPence)),
        ],
      };
    }
    case 'savingsGoals': {
      const goals = getAllGoalProgress(data.savingsGoals, data.goalContributions, context.today);
      const status = { reached: 'reached', overdue: 'past its date', 'in-progress': 'in progress' };
      return {
        tool: call.tool,
        title: 'Savings goals',
        rows:
          goals.length > 0
            ? goals.map((g) =>
                row(
                  g.goal.name,
                  [
                    `${formatPence(g.savedPence)} of ${formatPence(g.goal.targetPence)} (${String(g.percent)}%, ${status[g.status]})`,
                    g.goal.targetDate ? `by ${formatDisplayDate(g.goal.targetDate)}` : null,
                    g.monthlyNeededPence !== null && g.monthlyNeededPence > 0
                      ? `${formatPence(g.monthlyNeededPence)} a month to reach it`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(', '),
                ),
              )
            : [row('Savings goals', 'None set')],
      };
    }
    case 'unusualSpending': {
      const unusual = findUnusualTransactions(data.transactions, context.today);
      const flagged = data.transactions
        .filter((t) => unusual.has(t.id) && t.date.startsWith(call.month))
        .sort((x, y) => y.date.localeCompare(x.date) || x.id.localeCompare(y.id));
      return {
        tool: call.tool,
        title: `Unusual payments, ${formatMonthLabel(call.month)}`,
        rows:
          flagged.length > 0
            ? [
                ...flagged.slice(0, 10).map((t) => {
                  const reason = unusual.get(t.id);
                  return row(
                    `${formatDisplayDate(t.date)}, ${payeeOf(t)} (${label(t.categoryId)})`,
                    `${formatPence(t.amountPence)}${reason ? `: ${unusualReasonPhrase(reason)}` : ''}`,
                  );
                }),
                row('Unusual payments', String(flagged.length)),
              ]
            : [row('Unusual payments', 'None')],
      };
    }
    case 'whatChanged': {
      const changes = monthChanges(data.transactions, call.month, context.today);
      const title = `What changed, ${formatMonthLabel(call.month)}`;
      if (!changes) {
        return { tool: call.tool, title, rows: [row('Compared with', 'No earlier months')] };
      }
      const upTo =
        changes.throughDay === null ? '' : `, up to the ${ordinalDay(changes.throughDay)}`;
      return {
        tool: call.tool,
        title,
        rows: [
          row(
            'Usual is the middle of',
            `${listOf(changes.baselineMonths.map(formatMonthLabel))}${upTo}`,
          ),
          ...(changes.categories.length > 0
            ? changes.categories.slice(0, 6).map((c) => {
                const driver = c.drivers[0];
                return row(
                  label(c.categoryId),
                  `${
                    c.usualPence === 0
                      ? `${formatPence(c.currentPence)}, usually nothing`
                      : `${formatPence(c.currentPence)} against a usual ${formatPence(c.usualPence)} (${formatPence(Math.abs(c.changePence))} ${c.changePence > 0 ? 'more' : 'less'})`
                  }${driver ? `, mostly ${driver.payee}` : ''}`,
                );
              })
            : [row('Changes from usual', 'None big enough to mention')]),
        ],
      };
    }
    case 'spendingPace': {
      const pace = spendingPace(data.transactions, context.today);
      if (!pace) {
        return {
          tool: call.tool,
          title: 'Spending pace',
          rows: [row('Spending pace', 'Not enough earlier months to compare with')],
        };
      }
      const day = ordinalDay(pace.throughDay);
      return {
        tool: call.tool,
        title: `Spending pace, ${formatMonthLabel(pace.month)}`,
        rows: [
          row(`Spent by the ${day}`, formatPence(pace.spentPence)),
          row(`Usual by the ${day}`, formatPence(pace.typicalByNowPence)),
          row(
            'Difference',
            pace.differencePence === 0
              ? 'None'
              : `${formatPence(Math.abs(pace.differencePence))} ${pace.differencePence > 0 ? 'more' : 'less'} than usual`,
          ),
          row('A usual whole month', formatPence(pace.typicalMonthPence)),
          row('Usual is the middle of', listOf(pace.baselineMonths.map(formatMonthLabel))),
        ],
      };
    }
    case 'findTransactions': {
      const matches = data.transactions
        .filter(
          (t) =>
            (call.month === null || t.date.startsWith(call.month)) &&
            (call.categoryId === null || t.categoryId === call.categoryId) &&
            (call.text === null ||
              `${t.description} ${t.merchant ?? ''}`.toLowerCase().includes(call.text)),
        )
        .sort((x, y) => y.date.localeCompare(x.date) || x.id.localeCompare(y.id));
      const flow = cashFlow(matches);
      const scope = [
        call.categoryId ? label(call.categoryId) : null,
        call.text ? `“${call.text}”` : null,
        call.month ? formatMonthLabel(call.month) : null,
      ].filter(Boolean);
      return {
        tool: call.tool,
        title: `Transactions${scope.length > 0 ? `: ${scope.join(', ')}` : ''}`,
        rows: [
          ...matches.slice(0, 10).map((t) => {
            const flowType = flowOf(t);
            const direction = flowType === 'income' || flowType === 'refund' ? 'in' : 'out';
            return row(
              `${formatDisplayDate(t.date)}, ${t.merchant ?? t.description} (${label(t.categoryId)})`,
              flowType === 'transfer'
                ? formatPence(t.amountPence)
                : formatSignedPence(t.amountPence, direction),
            );
          }),
          row('Matching transactions', String(matches.length)),
          row('Money in across matches', formatPence(flow.incomePence)),
          row('Spending across matches', formatPence(flow.expensesPence)),
        ],
      };
    }
  }
}
