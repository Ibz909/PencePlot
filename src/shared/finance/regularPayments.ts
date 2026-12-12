import { differenceInCalendarDays, subMonths } from 'date-fns';
import type { Frequency, RecurringSchedule } from '../../models/recurring';
import type { Transaction } from '../../models/transaction';
import type { IsoDate } from '../../utils/dates';
import { parseIsoDate, toIsoDate } from '../../utils/dates';
import { getCategoryDefinition } from '../categories';
import { dayAfter, firstOccurrenceOnOrAfter } from './schedule';

/**
 * A payment that repeats in the history but has no recurring item yet:
 * the same name, a similar amount, at a steady interval. Only a
 * suggestion; nothing is saved until the user adds it in the form.
 */
export interface RegularPaymentSuggestion {
  /** Stable while the history stays the same: type plus the tidied name. */
  key: string;
  type: 'income' | 'expense';
  /** The latest payment's merchant, or its description if it has none. */
  name: string;
  /** The latest payment's category, or '' if it doesn't suit the type. */
  categoryId: string;
  /** The latest amount, so a price rise is already included. */
  amountPence: number;
  frequency: Frequency;
  /** How many payments were found. */
  count: number;
  lastDate: IsoDate;
  /** The next expected payment after today. */
  nextDate: IsoDate;
}

/** How far back to look. A little over two years, so a yearly payment can appear twice. */
export const LOOKBACK_MONTHS = 25;
/**
 * Only the latest few payments are checked for a steady interval and
 * amount, so an old gap or an old price doesn't hide a payment that is
 * regular now.
 */
export const RECENT_PAYMENTS = 6;
/** The most suggestions shown at once. */
export const MAX_SUGGESTIONS = 8;
/** Each amount may differ from the typical one by this much (a fraction). */
export const AMOUNT_TOLERANCE = 0.2;

/** The gaps, in days, that count as each frequency, and its usual length. */
const INTERVALS: readonly { frequency: Frequency; min: number; max: number; days: number }[] = [
  { frequency: 'weekly', min: 6, max: 8, days: 7 },
  { frequency: 'fortnightly', min: 13, max: 15, days: 14 },
  { frequency: 'monthly', min: 27, max: 33, days: 31 },
  { frequency: 'yearly', min: 360, max: 370, days: 366 },
];

/** After this many usual intervals with no payment, it has probably stopped. */
const STOPPED_AFTER_INTERVALS = 1.5;

/** Words that say how a payment was made, not who it went to. */
const LEADING_WORDS = [
  'card payment to',
  'direct debit',
  'standing order',
  'faster payment',
  'payment to',
  'dd',
  'so',
  'pos',
];
/** Words that differ between statements of the same company. */
const NOISE_WORDS = new Set(['com', 'co', 'uk', 'ltd', 'limited', 'plc', 'www', 'gb', 'ref']);

/**
 * A name reduced so the same payee matches across statements:
 * "NETFLIX.COM 4471" and "Netflix" both become "netflix". Words holding
 * digits (references, card numbers, dates) are dropped. Returns '' when
 * nothing recognisable is left.
 */
export function tidyPayeeName(name: string): string {
  let words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((word) => word !== '' && !/\d/.test(word));
  let text = words.join(' ');
  for (const lead of LEADING_WORDS) {
    if (text === lead) return '';
    if (text.startsWith(`${lead} `)) {
      text = text.slice(lead.length + 1);
      break;
    }
  }
  words = text.split(' ').filter((word) => word !== '' && !NOISE_WORDS.has(word));
  return words.join(' ');
}

/** Who a payment was to: its merchant, or its description if it has none. */
export function payeeOf(t: Pick<Transaction, 'merchant' | 'description'>): string {
  return t.merchant ?? t.description;
}

/** The middle value (the mean of the middle two for an even count); 0 when empty. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? 0) + upper) / 2;
}

function isSimilarAmount(amount: number, typical: number): boolean {
  return Math.abs(amount - typical) <= typical * AMOUNT_TOLERANCE;
}

/** The frequency every gap fits, or null if the gaps aren't steady. */
function frequencyOf(dates: readonly IsoDate[]): (typeof INTERVALS)[number] | null {
  const gaps: number[] = [];
  for (let i = 1; i < dates.length; i++) {
    const previous = dates[i - 1];
    const current = dates[i];
    if (previous === undefined || current === undefined) return null;
    gaps.push(differenceInCalendarDays(parseIsoDate(current), parseIsoDate(previous)));
  }
  return INTERVALS.find(({ min, max }) => gaps.every((gap) => gap >= min && gap <= max)) ?? null;
}

/** Whether a recurring item (in any state) already covers this payment. */
function isTracked(
  schedules: readonly RecurringSchedule[],
  type: 'income' | 'expense',
  names: ReadonlySet<string>,
  amountPence: number,
): boolean {
  return schedules.some(
    (s) =>
      s.type === type &&
      names.has(tidyPayeeName(s.description)) &&
      isSimilarAmount(amountPence, s.amountPence),
  );
}

/**
 * Finds payments that repeat in `transactions` and are not yet recurring
 * items. Of each payee's latest RECENT_PAYMENTS payments, there must be
 * at least three, or two with exactly the same amount; every gap must fit
 * one frequency; every amount must be
 * within AMOUNT_TOLERANCE of the typical one; and the latest must be
 * recent enough that it hasn't stopped. Soonest next payment first.
 *
 * Transfers, refunds, future-dated transactions and transactions a
 * recurring item already added are ignored. Pure: `today` is passed in.
 */
export function findRegularPayments(
  transactions: readonly Transaction[],
  schedules: readonly RecurringSchedule[],
  today: IsoDate,
  limit: number = MAX_SUGGESTIONS,
): RegularPaymentSuggestion[] {
  const from = toIsoDate(subMonths(parseIsoDate(today), LOOKBACK_MONTHS));

  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.recurringScheduleId !== undefined || t.kind !== undefined) continue;
    if (t.date < from || t.date > today) continue;
    const tidy = tidyPayeeName(payeeOf(t));
    if (tidy === '') continue;
    const key = `${t.type}:${tidy}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }

  const suggestions: RegularPaymentSuggestion[] = [];
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date)).slice(-RECENT_PAYMENTS);
    const amounts = sorted.map((t) => t.amountPence);
    const allSame = amounts.every((a) => a === amounts[0]);
    if (sorted.length < 3 && !allSame) continue;

    const typical = median(amounts);
    if (!amounts.every((a) => isSimilarAmount(a, typical))) continue;

    const interval = frequencyOf(sorted.map((t) => t.date));
    if (interval === null) continue;

    const latest = sorted[sorted.length - 1];
    if (latest === undefined) continue;
    const sinceLast = differenceInCalendarDays(parseIsoDate(today), parseIsoDate(latest.date));
    if (sinceLast > interval.days * STOPPED_AFTER_INTERVALS) continue;

    // A recurring item may be named after the merchant or the description.
    const names = new Set(
      sorted.flatMap((t) => [tidyPayeeName(payeeOf(t)), tidyPayeeName(t.description)]),
    );
    if (isTracked(schedules, latest.type, names, latest.amountPence)) continue;

    const nextDate = firstOccurrenceOnOrAfter(latest.date, interval.frequency, dayAfter(today));
    if (nextDate === null) continue;

    const category = getCategoryDefinition(latest.categoryId);
    suggestions.push({
      key,
      type: latest.type,
      name: payeeOf(latest),
      categoryId: category?.type === latest.type ? latest.categoryId : '',
      amountPence: latest.amountPence,
      frequency: interval.frequency,
      count: group.length,
      lastDate: latest.date,
      nextDate,
    });
  }

  return suggestions
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.name.localeCompare(b.name))
    .slice(0, limit);
}
