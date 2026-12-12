import type { Transaction } from '../../models/transaction';
import type { IsoDate, MonthKey } from '../../utils/dates';
import { formatDisplayDate, formatMonthLabel } from '../../utils/dates';
import { formatPence } from '../../utils/money';
import { getCategoryDefinition } from '../categories';
import type { CategoryShift, MonthChanges, SpendingPace, UnusualReason } from './insights';
import {
  CATEGORY_FACTOR,
  CATEGORY_LOOKBACK_MONTHS,
  CATEGORY_MIN_EXTRA_PENCE,
  CHANGE_MIN_PENCE,
  CHANGE_MIN_SHARE,
  comparedPayments,
  firstRecordDate,
  NEW_PAYEE_HISTORY_DAYS,
  NEW_PAYEE_MIN_PENCE,
  PACE_MIN_PENCE,
  PACE_MIN_SHARE,
  PAYEE_FACTOR,
  PAYEE_LOOKBACK_MONTHS,
  PAYEE_MIN_EXTRA_PENCE,
  spendingInMonth,
} from './insights';
import type { WorthALookItem } from './insights';
import { payeeOf } from './regularPayments';

/*
 * "Why is this flagged?": the facts behind a "Worth a look" item, in plain
 * sentences, and what it was compared with. Used as the explanation on
 * your own data (no AI), and as the only facts the AI may use in the demo.
 * Facts only: no advice and no judgement.
 */

export interface ExplanationRow {
  label: string;
  value: string;
}

export interface InsightExplanation {
  /** Plain sentences from calculated figures: the explanation without AI. */
  sentences: string[];
  /** Which of the sentences say how the app decides (its rule and what "usual" means), not what happened. */
  method: string[];
  /** Whether the item is about spending more or less than usual; null when neither. */
  direction: 'more' | 'less' | null;
  /** What the item was compared with. */
  comparedWith: { title: string; rows: ExplanationRow[] };
  /** Every amount (in pence), percentage and multiple mentioned, for checking AI wording. */
  figures: { pence: number[]; percents: number[]; multiples: number[] };
}

/** Earlier payments listed at most. */
export const MAX_COMPARED_ROWS = 6;

/** "15th", "22nd": the day a month in progress is compared up to. */
export function ordinalDay(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');
  return `${String(day)}${suffix}`;
}

export function categoryName(id: string): string {
  return getCategoryDefinition(id)?.label ?? 'Uncategorised';
}

/** "A", "A and B", "A, B and C". */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}

/** The short reason a payment stands out, as shown on its row. */
export function unusualReasonPhrase(reason: UnusualReason): string {
  switch (reason.kind) {
    case 'possible-duplicate':
      return 'Possible duplicate';
    case 'above-usual-payee':
      return `${reason.times.toFixed(1)}× your usual ${formatPence(reason.usualPence)} here`;
    case 'above-usual-category':
      return `${reason.times.toFixed(1)}× a usual ${categoryName(reason.categoryId)} payment`;
    case 'new-payee':
      return 'First payment here';
  }
}

function payments(count: number): string {
  if (count === 0) return 'no payments';
  return `${String(count)} payment${count === 1 ? '' : 's'}`;
}

function usualCount(count: number): string {
  if (count === 0) return 'none';
  return Number.isInteger(count) ? payments(count) : `about ${payments(Math.round(count))}`;
}

/** Formats figures and remembers them, so AI wording can be checked against them. */
function figureRecorder() {
  const pence: number[] = [];
  const percents: number[] = [];
  const multiples: number[] = [];
  return {
    money(value: number) {
      pence.push(Math.abs(value));
      return formatPence(Math.abs(value));
    },
    times(value: number) {
      multiples.push(value);
      return `${value.toFixed(1)}×`;
    },
    percent(share: number) {
      const value = Math.round(share * 100);
      percents.push(value);
      return `${String(value)}%`;
    },
    figures: () => ({ pence, percents, multiples }),
  };
}
type Figures = ReturnType<typeof figureRecorder>;

function paymentRows(list: readonly Transaction[], f: Figures): ExplanationRow[] {
  return list.slice(0, MAX_COMPARED_ROWS).map((p) => ({
    label: formatDisplayDate(p.date),
    value: f.money(p.amountPence),
  }));
}

function shownOf(count: number, noun: string): string {
  return count > MAX_COMPARED_ROWS
    ? `${noun} (latest ${String(MAX_COMPARED_ROWS)} of ${String(count)})`
    : noun;
}

function explainUnusual(
  transactions: readonly Transaction[],
  t: Transaction,
  reason: UnusualReason,
  today: IsoDate,
  f: Figures,
): Omit<InsightExplanation, 'figures'> {
  const when = formatDisplayDate(t.date);
  switch (reason.kind) {
    case 'possible-duplicate': {
      const other = transactions.find((p) => p.id === reason.otherTransactionId);
      const pair = [t, ...(other ? [other] : [])];
      const rule =
        'Payments with the same payee, amount and day are marked in case one was entered twice. Recurring payments and separate bank records aren’t marked.';
      return {
        sentences: [
          `There are two payments of ${f.money(t.amountPence)} to ${reason.payee} on ${when}.`,
          rule,
        ],
        method: [rule],
        direction: null,
        comparedWith: {
          title: 'The two payments',
          rows: pair.map((p) => ({ label: p.description, value: f.money(p.amountPence) })),
        },
      };
    }
    case 'above-usual-payee': {
      const earlier = comparedPayments(transactions, t, 'payee', today);
      const rule = `A payment is marked from ${f.times(PAYEE_FACTOR)} the usual amount and at least ${f.money(PAYEE_MIN_EXTRA_PENCE)} more.`;
      return {
        sentences: [
          `${f.money(t.amountPence)} at ${reason.payee} on ${when} is ${f.times(reason.times)} what you usually pay there.`,
          `Usual here is ${f.money(reason.usualPence)}, the middle amount of your ${payments(earlier.length)} there in the ${String(PAYEE_LOOKBACK_MONTHS)} months before.`,
          rule,
        ],
        method: [rule],
        direction: 'more',
        comparedWith: {
          title: shownOf(earlier.length, `Earlier payments at ${reason.payee}`),
          rows: paymentRows(earlier, f),
        },
      };
    }
    case 'above-usual-category': {
      const category = categoryName(reason.categoryId);
      const earlier = comparedPayments(transactions, t, 'category', today);
      const rule = `A payment is marked from ${f.times(CATEGORY_FACTOR)} the usual amount and at least ${f.money(CATEGORY_MIN_EXTRA_PENCE)} more.`;
      return {
        sentences: [
          `${f.money(t.amountPence)} at ${payeeOf(t)} on ${when} is ${f.times(reason.times)} a usual ${category} payment.`,
          `There aren’t enough earlier payments at ${payeeOf(t)} to compare with, so it’s compared with your ${payments(earlier.length)} in ${category} in the ${String(CATEGORY_LOOKBACK_MONTHS)} months before. Their middle amount is ${f.money(reason.usualPence)}.`,
          rule,
        ],
        method: [rule],
        direction: 'more',
        comparedWith: {
          title: shownOf(earlier.length, `Earlier ${category} payments`),
          rows: paymentRows(earlier, f),
        },
      };
    }
    case 'new-payee': {
      const start = firstRecordDate(transactions, today) ?? t.date;
      const rule = `A first payment is marked from ${f.money(NEW_PAYEE_MIN_PENCE)}, once there are ${String(NEW_PAYEE_HISTORY_DAYS)} days of records.`;
      return {
        sentences: [
          `${f.money(t.amountPence)} at ${reason.payee} on ${when} is the first payment there in your records, which start on ${formatDisplayDate(start)}.`,
          rule,
        ],
        method: [rule],
        direction: null,
        comparedWith: {
          title: 'This payment',
          rows: [
            { label: 'Amount', value: f.money(t.amountPence) },
            { label: `Earlier payments at ${reason.payee}`, value: 'None' },
            { label: 'Records start', value: formatDisplayDate(start) },
          ],
        },
      };
    }
  }
}

function monthsPhrase(months: readonly MonthKey[]): string {
  return listOf(months.map(formatMonthLabel));
}

function explainPace(
  transactions: readonly Transaction[],
  pace: SpendingPace,
  today: IsoDate,
  f: Figures,
): Omit<InsightExplanation, 'figures'> {
  const day = ordinalDay(pace.throughDay);
  const ahead = pace.differencePence > 0;
  const rule = `Pace is marked from ${f.money(PACE_MIN_PENCE)} and ${f.percent(PACE_MIN_SHARE)} either way.`;
  return {
    sentences: [
      `By the ${day} you had spent ${f.money(pace.spentPence)} this month.`,
      `In ${monthsPhrase(pace.baselineMonths)}, the middle amount by the same day was ${f.money(pace.typicalByNowPence)}, so this month is ${f.money(pace.differencePence)} ${ahead ? 'ahead' : 'behind'}. A whole month is usually ${f.money(pace.typicalMonthPence)}.`,
      rule,
    ],
    method: [rule],
    direction: ahead ? 'more' : 'less',
    comparedWith: {
      title: `Spending by the ${day}`,
      rows: [
        { label: `${formatMonthLabel(pace.month)} (so far)`, value: f.money(pace.spentPence) },
        ...pace.baselineMonths.map((m) => ({
          label: formatMonthLabel(m),
          value: f.money(spendingInMonth(transactions, m, pace.throughDay, today)),
        })),
      ],
    },
  };
}

function explainChange(
  transactions: readonly Transaction[],
  change: CategoryShift,
  changes: MonthChanges,
  today: IsoDate,
  f: Figures,
): Omit<InsightExplanation, 'figures'> {
  const category = categoryName(change.categoryId);
  const month = formatMonthLabel(changes.month);
  const byDay = changes.throughDay === null ? '' : ` by the ${ordinalDay(changes.throughDay)}`;
  const more = change.changePence > 0;
  const driver = change.drivers[0];
  const usual =
    changes.baselineMonths.length === 1
      ? `Usual is ${formatMonthLabel(changes.baselineMonths[0] ?? changes.month)}.`
      : `Usual is the middle of ${monthsPhrase(changes.baselineMonths)}.`;
  const rule = `A change is marked from ${f.money(CHANGE_MIN_PENCE)} and ${f.percent(CHANGE_MIN_SHARE)} of the usual amount.`;
  return {
    sentences: [
      change.usualPence === 0
        ? `${category} came to ${f.money(change.currentPence)} in ${month}${byDay}. Usually there’s no ${category} spending ${changes.throughDay === null ? 'in a month' : 'by then'}.`
        : `${category} came to ${f.money(change.currentPence)} in ${month}${byDay}, against a usual ${f.money(change.usualPence)}: ${f.money(change.changePence)} ${more ? 'more' : 'less'}.`,
      usual,
      ...(driver
        ? [
            driver.usualPence === 0
              ? `Most of the difference is ${driver.payee}: ${f.money(driver.currentPence)} from ${payments(driver.currentCount)}, where usually there are none.`
              : `Most of the difference is ${driver.payee}: ${f.money(driver.currentPence)} from ${payments(driver.currentCount)}, against a usual ${f.money(driver.usualPence)} from ${usualCount(driver.usualCount)}.`,
          ]
        : []),
      rule,
    ],
    method: [usual, rule],
    direction: more ? 'more' : 'less',
    comparedWith: {
      title: `${category}${byDay}, by month`,
      rows: [changes.month, ...changes.baselineMonths].map((m) => ({
        label:
          m === changes.month && changes.throughDay !== null
            ? `${month} (so far)`
            : formatMonthLabel(m),
        value: f.money(
          spendingInMonth(transactions, m, changes.throughDay, today, change.categoryId),
        ),
      })),
    },
  };
}

/**
 * Why a "Worth a look" item is there: plain sentences built only from
 * calculated figures, and what it was compared with. Pure.
 */
export function explainInsight(
  transactions: readonly Transaction[],
  item: WorthALookItem,
  today: IsoDate,
): InsightExplanation {
  const f = figureRecorder();
  const body =
    item.kind === 'unusual'
      ? explainUnusual(transactions, item.transaction, item.reason, today, f)
      : item.kind === 'pace'
        ? explainPace(transactions, item.pace, today, f)
        : explainChange(transactions, item.change, item.changes, today, f);
  return { ...body, figures: f.figures() };
}
