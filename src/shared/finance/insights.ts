import type { Transaction } from '../../models/transaction';
import type { IsoDate, MonthKey } from '../../utils/dates';
import { parseIsoDate, shiftMonth, toMonthKey } from '../../utils/dates';
import { median, payeeOf, tidyPayeeName } from './regularPayments';
import { flowOf, netSpending, spendingEffect } from './totals';

/*
 * "Worth a look": facts about spending that stand out against your own
 * history. Everything here is calculated, never guessed, and worded as a
 * fact ("higher than usual"), never as advice. Only spending counts:
 * income and transfers are ignored, refunds reduce spending, and nothing
 * dated after `today` is looked at.
 */

// ---------------------------------------------------------------------------
// Thresholds

/** Earlier payments to a payee needed before "higher than usual for them". */
export const PAYEE_HISTORY_MIN = 3;
export const PAYEE_LOOKBACK_MONTHS = 12;
/** At least this many times the payee's usual amount… */
export const PAYEE_FACTOR = 1.5;
/** …and at least this much more, so small amounts don't count. */
export const PAYEE_MIN_EXTRA_PENCE = 1000;

/** Earlier payments in a category needed before "higher than usual for the category". */
export const CATEGORY_HISTORY_MIN = 5;
export const CATEGORY_LOOKBACK_MONTHS = 6;
export const CATEGORY_FACTOR = 3;
export const CATEGORY_MIN_EXTRA_PENCE = 5000;

/** A first payment to a new payee is only worth a look from this amount… */
export const NEW_PAYEE_MIN_PENCE = 10000;
/** …and only once there's this much history, or everything would be new. */
export const NEW_PAYEE_HISTORY_DAYS = 60;

/** Months compared against: up to this many of the latest with any transactions. */
export const BASELINE_MONTHS = 3;
/** How far back to look for those months. */
export const BASELINE_SEARCH_MONTHS = 12;
/** A category's change counts from this much… */
export const CHANGE_MIN_PENCE = 2500;
/** …and this share of its usual spending. */
export const CHANGE_MIN_SHARE = 0.2;

/** Earlier months needed before spending pace is shown. */
export const PACE_BASELINE_MIN = 2;
/** Pace is notable from this much… */
export const PACE_MIN_PENCE = 5000;
/** …and this share of the typical amount by now. */
export const PACE_MIN_SHARE = 0.15;

/** The most "Worth a look" items shown at once. */
export const MAX_WORTH_A_LOOK = 3;

// ---------------------------------------------------------------------------
// Shared helpers

/** The key payments to the same payee share, e.g. "trainline". */
export function payeeKey(t: Pick<Transaction, 'merchant' | 'description'>): string {
  return tidyPayeeName(payeeOf(t)) || payeeOf(t).trim().toLowerCase();
}

/** `payeeKey`, worked out once per transaction: tidying a name is the slow part. */
function payeeKeys(): (t: Transaction) => string {
  const keys = new Map<Transaction, string>();
  return (t) => {
    let key = keys.get(t);
    if (key === undefined) {
      key = payeeKey(t);
      keys.set(t, key);
    }
    return key;
  };
}

function isSpending(t: Transaction, today: IsoDate): boolean {
  return flowOf(t) === 'expense' && t.date <= today;
}

function dayOfMonth(date: IsoDate): number {
  return Number(date.slice(8, 10));
}

/**
 * The same day `months` earlier, or that month's last day if it's shorter.
 * Plain arithmetic, because this runs for every payment and parsing dates
 * was most of the time taken.
 */
export function monthsBefore(date: IsoDate, months: number): IsoDate {
  const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 - months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(dayOfMonth(date), lastDay);
  return `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Times as many, to one decimal place: 2.14 → 2.1. */
function timesAsMuch(amount: number, usual: number): number {
  return Math.round((amount / usual) * 10) / 10;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Unusual transactions

export type UnusualReason =
  /** Same payee, amount and day as another payment. */
  | { kind: 'possible-duplicate'; payee: string; otherTransactionId: string }
  /** Well above what is usually paid to this payee. */
  | { kind: 'above-usual-payee'; payee: string; usualPence: number; times: number }
  /** Well above what is usually spent in one payment in this category. */
  | { kind: 'above-usual-category'; categoryId: string; usualPence: number; times: number }
  /** A sizeable first payment to someone new. */
  | { kind: 'new-payee'; payee: string };

/**
 * Spending that stands out, by transaction ID. Each gets one reason, in
 * this order: a possible duplicate, higher than usual for the payee,
 * higher than usual for the category, or a sizeable first payment to a
 * new payee. Pure: `today` is passed in.
 */
export function findUnusualTransactions(
  transactions: readonly Transaction[],
  today: IsoDate,
): Map<string, UnusualReason> {
  const spending = transactions
    .filter((t) => isSpending(t, today))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const firstDate = transactions.reduce<IsoDate | null>(
    (earliest, t) =>
      t.date <= today && (earliest === null || t.date < earliest) ? t.date : earliest,
    null,
  );
  const keyOf = payeeKeys();
  const byPayee = groupBy(spending, keyOf);
  const byCategory = groupBy(spending, (t) => t.categoryId);
  const reasons = new Map<string, UnusualReason>();

  // Possible duplicates: same payee, amount and day. A recurring item's
  // payments are expected, and two different bank records are two payments.
  for (const [, sameDay] of groupBy(
    spending,
    (t) => `${t.date}|${keyOf(t)}|${String(t.amountPence)}`,
  )) {
    const candidates = sameDay.filter((t) => t.recurringScheduleId === undefined);
    for (let i = 1; i < candidates.length; i++) {
      const first = candidates[0];
      const other = candidates[i];
      if (!first || !other) continue;
      const bothFromBank =
        first.source !== undefined &&
        other.source !== undefined &&
        first.source.transactionId !== other.source.transactionId;
      if (bothFromBank) continue;
      const payee = payeeOf(other);
      reasons.set(first.id, { kind: 'possible-duplicate', payee, otherTransactionId: other.id });
      reasons.set(other.id, { kind: 'possible-duplicate', payee, otherTransactionId: first.id });
    }
  }

  for (const t of spending) {
    if (reasons.has(t.id)) continue;
    const payee = payeeOf(t);

    const toPayee = byPayee.get(keyOf(t)) ?? [];
    const payeeFrom = monthsBefore(t.date, PAYEE_LOOKBACK_MONTHS);
    const payeeHistory = toPayee.filter((p) => p.date < t.date && p.date >= payeeFrom);
    if (payeeHistory.length >= PAYEE_HISTORY_MIN) {
      const usual = Math.round(median(payeeHistory.map((p) => p.amountPence)));
      if (t.amountPence >= usual * PAYEE_FACTOR && t.amountPence - usual >= PAYEE_MIN_EXTRA_PENCE) {
        reasons.set(t.id, {
          kind: 'above-usual-payee',
          payee,
          usualPence: usual,
          times: timesAsMuch(t.amountPence, usual),
        });
      }
      continue;
    }

    const categoryFrom = monthsBefore(t.date, CATEGORY_LOOKBACK_MONTHS);
    const categoryHistory = (byCategory.get(t.categoryId) ?? []).filter(
      (p) => p.date < t.date && p.date >= categoryFrom,
    );
    if (categoryHistory.length >= CATEGORY_HISTORY_MIN) {
      const usual = Math.round(median(categoryHistory.map((p) => p.amountPence)));
      if (
        t.amountPence >= usual * CATEGORY_FACTOR &&
        t.amountPence - usual >= CATEGORY_MIN_EXTRA_PENCE
      ) {
        reasons.set(t.id, {
          kind: 'above-usual-category',
          categoryId: t.categoryId,
          usualPence: usual,
          times: timesAsMuch(t.amountPence, usual),
        });
        continue;
      }
    }

    if (t.amountPence < NEW_PAYEE_MIN_PENCE || toPayee.some((p) => p.date < t.date)) continue;
    const enoughHistory =
      firstDate !== null &&
      (parseIsoDate(t.date).getTime() - parseIsoDate(firstDate).getTime()) / 86_400_000 >=
        NEW_PAYEE_HISTORY_DAYS;
    if (enoughHistory) {
      reasons.set(t.id, { kind: 'new-payee', payee });
    }
  }

  return reasons;
}

// ---------------------------------------------------------------------------
// What changed this month

export interface PayeeShift {
  payee: string;
  currentPence: number;
  usualPence: number;
  changePence: number;
  currentCount: number;
  /** Payments in a usual month (the median), to one decimal place. */
  usualCount: number;
}

export interface CategoryShift {
  categoryId: string;
  currentPence: number;
  usualPence: number;
  /** Current minus usual: positive means more was spent. */
  changePence: number;
  /** The payees behind the change, biggest first, in the same direction. At most two. */
  drivers: PayeeShift[];
}

export interface MonthChanges {
  month: MonthKey;
  /** The months compared against, latest first. */
  baselineMonths: MonthKey[];
  /** For a month in progress, the day compared up to; null for a whole month. */
  throughDay: number | null;
  /** Categories that changed by at least CHANGE_MIN_PENCE and CHANGE_MIN_SHARE, biggest first. */
  categories: CategoryShift[];
}

/** Up to BASELINE_MONTHS of the latest months before `month` with any transactions. */
function baselineMonthsFor(transactions: readonly Transaction[], month: MonthKey): MonthKey[] {
  const withData = new Set(transactions.map((t) => toMonthKey(t.date)));
  const months: MonthKey[] = [];
  for (let i = 1; i <= BASELINE_SEARCH_MONTHS && months.length < BASELINE_MONTHS; i++) {
    const candidate = shiftMonth(month, -i);
    if (withData.has(candidate)) months.push(candidate);
  }
  return months;
}

/** Spending in the month, up to `throughDay` if set, keyed however `key` says. */
function spendingBy(
  transactions: readonly Transaction[],
  month: MonthKey,
  throughDay: number | null,
  key: (t: Transaction) => string,
): Map<string, { pence: number; count: number }> {
  const totals = new Map<string, { pence: number; count: number }>();
  for (const t of transactions) {
    const effect = spendingEffect(t);
    if (effect === 0 || toMonthKey(t.date) !== month) continue;
    if (throughDay !== null && dayOfMonth(t.date) > throughDay) continue;
    const k = key(t);
    const total = totals.get(k) ?? { pence: 0, count: 0 };
    total.pence += effect;
    if (effect > 0) total.count += 1;
    totals.set(k, total);
  }
  return totals;
}

/**
 * Which categories `month` spent noticeably more or less in than usual,
 * where usual is the median of up to three earlier months with data (so
 * a one-off in one of them doesn't make the next months look low),
 * and which payees were behind it. A month in progress is compared up to
 * the same day. Null when there are no earlier months to compare with.
 */
export function monthChanges(
  transactions: readonly Transaction[],
  month: MonthKey,
  today: IsoDate,
): MonthChanges | null {
  if (month > toMonthKey(today)) return null;
  const visible = transactions.filter((t) => t.date <= today);
  const baselineMonths = baselineMonthsFor(visible, month);
  if (baselineMonths.length === 0) return null;
  const throughDay = month === toMonthKey(today) ? dayOfMonth(today) : null;

  const current = spendingBy(visible, month, throughDay, (t) => t.categoryId);
  const earlier = baselineMonths.map((m) =>
    spendingBy(visible, m, throughDay, (t) => t.categoryId),
  );
  const ids = new Set([...current.keys(), ...earlier.flatMap((totals) => [...totals.keys()])]);

  const categories: CategoryShift[] = [];
  for (const categoryId of ids) {
    const currentPence = netSpending(current.get(categoryId)?.pence ?? 0);
    const usualPence = netSpending(
      Math.round(median(earlier.map((totals) => totals.get(categoryId)?.pence ?? 0))),
    );
    const changePence = currentPence - usualPence;
    if (Math.abs(changePence) < CHANGE_MIN_PENCE) continue;
    if (Math.abs(changePence) < usualPence * CHANGE_MIN_SHARE) continue;
    categories.push({
      categoryId,
      currentPence,
      usualPence,
      changePence,
      drivers: payeeShifts(visible, categoryId, month, baselineMonths, throughDay, changePence),
    });
  }
  categories.sort(
    (a, b) =>
      Math.abs(b.changePence) - Math.abs(a.changePence) || a.categoryId.localeCompare(b.categoryId),
  );
  return { month, baselineMonths, throughDay, categories };
}

function payeeShifts(
  transactions: readonly Transaction[],
  categoryId: string,
  month: MonthKey,
  baselineMonths: readonly MonthKey[],
  throughDay: number | null,
  direction: number,
): PayeeShift[] {
  const inCategory = transactions.filter((t) => t.categoryId === categoryId);
  const keyOf = payeeKeys();
  const names = new Map<string, string>();
  for (const t of [...inCategory].sort((a, b) => a.date.localeCompare(b.date))) {
    names.set(keyOf(t), payeeOf(t));
  }
  const current = spendingBy(inCategory, month, throughDay, keyOf);
  const earlier = baselineMonths.map((m) => spendingBy(inCategory, m, throughDay, keyOf));
  const usualOf = (key: string, field: 'pence' | 'count') =>
    median(earlier.map((totals) => totals.get(key)?.[field] ?? 0));
  return [...new Set([...current.keys(), ...earlier.flatMap((totals) => [...totals.keys()])])]
    .map((key) => {
      const currentPence = current.get(key)?.pence ?? 0;
      const usualPence = Math.round(usualOf(key, 'pence'));
      return {
        payee: names.get(key) ?? key,
        currentPence,
        usualPence,
        changePence: currentPence - usualPence,
        currentCount: current.get(key)?.count ?? 0,
        usualCount: Math.round(usualOf(key, 'count') * 10) / 10,
      };
    })
    .filter(
      (shift) => shift.changePence !== 0 && Math.sign(shift.changePence) === Math.sign(direction),
    )
    .sort(
      (a, b) => Math.abs(b.changePence) - Math.abs(a.changePence) || a.payee.localeCompare(b.payee),
    )
    .slice(0, 2);
}

// ---------------------------------------------------------------------------
// Spending pace

export interface SpendingPace {
  month: MonthKey;
  /** Today's day of the month. */
  throughDay: number;
  baselineMonths: MonthKey[];
  spentPence: number;
  /** What the earlier months had spent by the same day (their median). */
  typicalByNowPence: number;
  /** What the earlier months spent in total (their median). */
  typicalMonthPence: number;
  /** Spent minus typical by now: positive means ahead of usual. */
  differencePence: number;
  /** Whether the difference is big enough to mention. */
  notable: boolean;
}

/** This month's spending so far against the same point in earlier months. */
export function spendingPace(
  transactions: readonly Transaction[],
  today: IsoDate,
): SpendingPace | null {
  const month = toMonthKey(today);
  const visible = transactions.filter((t) => t.date <= today);
  const baselineMonths = baselineMonthsFor(visible, month);
  if (baselineMonths.length < PACE_BASELINE_MIN) return null;
  const throughDay = dayOfMonth(today);
  const total = (m: MonthKey, day: number | null) =>
    netSpending(
      [...spendingBy(visible, m, day, () => 'all').values()].reduce((s, v) => s + v.pence, 0),
    );
  const typical = (day: number | null) =>
    Math.round(median(baselineMonths.map((m) => total(m, day))));

  const spentPence = total(month, throughDay);
  const typicalByNowPence = typical(throughDay);
  const differencePence = spentPence - typicalByNowPence;
  return {
    month,
    throughDay,
    baselineMonths,
    spentPence,
    typicalByNowPence,
    typicalMonthPence: typical(null),
    differencePence,
    notable:
      Math.abs(differencePence) >= PACE_MIN_PENCE &&
      Math.abs(differencePence) >= typicalByNowPence * PACE_MIN_SHARE,
  };
}

// ---------------------------------------------------------------------------
// Worth a look

/** Where "See transactions" goes: the month, narrowed by payee or category. */
export interface InsightFilters {
  month: MonthKey;
  query?: string;
  categoryId?: string;
}

export type WorthALookItem =
  | {
      id: string;
      kind: 'unusual';
      transaction: Transaction;
      reason: UnusualReason;
      filters: InsightFilters;
    }
  | { id: string; kind: 'pace'; pace: SpendingPace; filters: InsightFilters }
  | {
      id: string;
      kind: 'change';
      change: CategoryShift;
      changes: MonthChanges;
      filters: InsightFilters;
    };

/** How much an unusual payment stands out, for ordering. */
function standout(t: Transaction, reason: UnusualReason): number {
  switch (reason.kind) {
    case 'possible-duplicate':
      return Number.MAX_SAFE_INTEGER;
    case 'above-usual-payee':
    case 'above-usual-category':
      return t.amountPence - reason.usualPence;
    case 'new-payee':
      return t.amountPence;
  }
}

/**
 * Up to MAX_WORTH_A_LOOK things about `month` that stand out: possible
 * duplicates first, then the biggest unusual payments, how spending is
 * pacing (this month only), then the biggest category change (an increase
 * before a decrease). A category
 * already explained by an unusual payment isn't repeated.
 */
export function worthALook(
  transactions: readonly Transaction[],
  month: MonthKey,
  today: IsoDate,
  unusual: ReadonlyMap<string, UnusualReason> = findUnusualTransactions(transactions, today),
): WorthALookItem[] {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const flagged = [...unusual]
    .map(([id, reason]) => ({ t: byId.get(id), reason }))
    .filter(
      (x): x is { t: Transaction; reason: UnusualReason } =>
        x.t !== undefined && toMonthKey(x.t.date) === month,
    )
    // One item per duplicate pair: the later of the two.
    .filter(
      ({ t, reason }) => reason.kind !== 'possible-duplicate' || t.id > reason.otherTransactionId,
    )
    .sort(
      (a, b) =>
        standout(b.t, b.reason) - standout(a.t, a.reason) || b.t.date.localeCompare(a.t.date),
    );

  const items: WorthALookItem[] = flagged.slice(0, 2).map(({ t, reason }) => ({
    id: `unusual:${t.id}`,
    kind: 'unusual',
    transaction: t,
    reason,
    filters: { month, query: payeeOf(t) },
  }));

  const pace = month === toMonthKey(today) ? spendingPace(transactions, today) : null;
  if (pace?.notable) {
    items.push({ id: `pace:${month}`, kind: 'pace', pace, filters: { month } });
  }

  const changes = monthChanges(transactions, month, today);
  const shownCategories = new Set(
    items.flatMap((i) => (i.kind === 'unusual' ? [i.transaction.categoryId] : [])),
  );
  // More spent is usually the more useful thing to know than less.
  const candidates = changes?.categories.filter((c) => !shownCategories.has(c.categoryId)) ?? [];
  const change = candidates.find((c) => c.changePence > 0) ?? candidates[0];
  if (changes && change) {
    items.push({
      id: `change:${month}:${change.categoryId}`,
      kind: 'change',
      change,
      changes,
      filters: { month, categoryId: change.categoryId },
    });
  }

  // Room left: more unusual payments.
  for (const { t, reason } of flagged.slice(2)) {
    if (items.length >= MAX_WORTH_A_LOOK) break;
    items.push({
      id: `unusual:${t.id}`,
      kind: 'unusual',
      transaction: t,
      reason,
      filters: { month, query: payeeOf(t) },
    });
  }
  return items.slice(0, MAX_WORTH_A_LOOK);
}

// ---------------------------------------------------------------------------
// What an item was compared with, for "Why?"

/** Earlier spending a payment was compared with by the unusual-payment rules, newest first. */
export function comparedPayments(
  transactions: readonly Transaction[],
  t: Transaction,
  scope: 'payee' | 'category',
  today: IsoDate,
): Transaction[] {
  const months = scope === 'payee' ? PAYEE_LOOKBACK_MONTHS : CATEGORY_LOOKBACK_MONTHS;
  const from = monthsBefore(t.date, months);
  const key = payeeKey(t);
  const same = (p: Transaction) =>
    scope === 'payee' ? payeeKey(p) === key : p.categoryId === t.categoryId;
  return transactions
    .filter((p) => p.date < t.date && p.date >= from && isSpending(p, today) && same(p))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

/** Spending in a month, up to `throughDay` if set, in one category if given. */
export function spendingInMonth(
  transactions: readonly Transaction[],
  month: MonthKey,
  throughDay: number | null,
  today: IsoDate,
  categoryId?: string,
): number {
  const visible = transactions.filter(
    (t) => t.date <= today && (categoryId === undefined || t.categoryId === categoryId),
  );
  const totals = spendingBy(visible, month, throughDay, () => 'all');
  return netSpending(totals.get('all')?.pence ?? 0);
}

/** The date of the earliest transaction up to `today`: where the records start. */
export function firstRecordDate(
  transactions: readonly Transaction[],
  today: IsoDate,
): IsoDate | null {
  let earliest: IsoDate | null = null;
  for (const t of transactions) {
    if (t.date <= today && (earliest === null || t.date < earliest)) earliest = t.date;
  }
  return earliest;
}
