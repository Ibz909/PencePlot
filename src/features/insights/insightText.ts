import { getCategory } from '../../constants/categories';
import type { Transaction } from '../../models/transaction';
import type {
  CategoryShift,
  InsightFilters,
  MonthChanges,
  SpendingPace,
  UnusualReason,
  WorthALookItem,
} from '../../shared/finance/insights';
import { formatDisplayDate } from '../../utils/dates';
import { formatPence } from '../../utils/money';

/*
 * The words for "Worth a look". Facts only: "more than usual", "first
 * payment", "possible duplicate". Never "you should", never a judgement.
 */

export interface InsightText {
  title: string;
  detail: string;
}

function categoryLabel(id: string): string {
  return getCategory(id)?.label ?? 'Uncategorised';
}

function times(value: number): string {
  return `${value.toFixed(1)}×`;
}

function payments(count: number): string {
  if (count === 0) return 'no payments';
  return `${String(count)} payment${count === 1 ? '' : 's'}`;
}

/** A usual count: "none", "2", or "about 2" for a median between two months. */
function usualCount(count: number): string {
  if (count === 0) return 'none';
  return Number.isInteger(count) ? String(count) : `about ${String(Math.round(count))}`;
}

/** "15th", "22nd": the day a month in progress is compared up to. */
export function ordinalDay(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');
  return `${String(day)}${suffix}`;
}

/** The short reason shown on a transaction row. */
export function unusualReasonText(reason: UnusualReason): string {
  switch (reason.kind) {
    case 'possible-duplicate':
      return 'Possible duplicate';
    case 'above-usual-payee':
      return `${times(reason.times)} your usual ${formatPence(reason.usualPence)} here`;
    case 'above-usual-category':
      return `${times(reason.times)} a usual ${categoryLabel(reason.categoryId)} payment`;
    case 'new-payee':
      return 'First payment here';
  }
}

function unusualText(t: Transaction, reason: UnusualReason): InsightText {
  const when = formatDisplayDate(t.date);
  const amount = formatPence(t.amountPence);
  switch (reason.kind) {
    case 'possible-duplicate':
      return {
        title: `Possible duplicate: ${reason.payee}`,
        detail: `Two payments of ${amount} on ${when}`,
      };
    case 'above-usual-payee':
      return {
        title: `${amount} at ${reason.payee}`,
        detail: `${times(reason.times)} your usual ${formatPence(reason.usualPence)} there · ${when}`,
      };
    case 'above-usual-category':
      return {
        title: `${amount} for ${categoryLabel(reason.categoryId)}`,
        detail: `${times(reason.times)} a usual ${categoryLabel(reason.categoryId)} payment of ${formatPence(reason.usualPence)} · ${when}`,
      };
    case 'new-payee':
      return {
        title: `${amount} at ${reason.payee}`,
        detail: `Your first payment there · ${when}`,
      };
  }
}

function paceText(pace: SpendingPace): InsightText {
  const ahead = pace.differencePence > 0;
  return {
    title: `${formatPence(Math.abs(pace.differencePence))} ${ahead ? 'more' : 'less'} spent than usual by the ${ordinalDay(pace.throughDay)}`,
    detail: `${formatPence(pace.spentPence)} so far, against a usual ${formatPence(pace.typicalByNowPence)} by now. A whole month is usually ${formatPence(pace.typicalMonthPence)}.`,
  };
}

function changeText(change: CategoryShift, changes: MonthChanges): InsightText {
  const more = change.changePence > 0;
  const soFar = changes.throughDay === null ? '' : ' so far';
  const byDay = changes.throughDay === null ? '' : ` by the ${ordinalDay(changes.throughDay)}`;
  const driver = change.drivers[0];
  const mostly = driver
    ? ` · mostly ${driver.payee} (${payments(driver.currentCount)}, usually ${usualCount(driver.usualCount)})`
    : '';
  return {
    title: `${categoryLabel(change.categoryId)}: ${formatPence(Math.abs(change.changePence))} ${more ? 'more' : 'less'} than usual`,
    detail:
      change.usualPence === 0
        ? `${formatPence(change.currentPence)}${soFar}; usually nothing${byDay}${mostly}`
        : `${formatPence(change.currentPence)}${soFar}, against a usual ${formatPence(change.usualPence)}${byDay}${mostly}`,
  };
}

export function insightText(item: WorthALookItem): InsightText {
  switch (item.kind) {
    case 'unusual':
      return unusualText(item.transaction, item.reason);
    case 'pace':
      return paceText(item.pace);
    case 'change':
      return changeText(item.change, item.changes);
  }
}

/** The Transactions page, filtered to what an insight is about. */
export function insightLink(filters: InsightFilters): string {
  const params = new URLSearchParams({ month: filters.month });
  if (filters.query) params.set('q', filters.query);
  if (filters.categoryId) params.set('category', filters.categoryId);
  return `/transactions?${params.toString()}`;
}
