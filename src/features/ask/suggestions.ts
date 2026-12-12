import type { Transaction } from '../../models/transaction';
import { categoryName } from '../../shared/finance/insightExplanation';
import { worthALook } from '../../shared/finance/insights';
import type { IsoDate } from '../../utils/dates';
import { shiftMonth, toMonthKey } from '../../utils/dates';
import { SUGGESTED_QUESTIONS } from './conversation';

/** Questions about what actually stands out, at most this many. */
const MAX_FROM_INSIGHTS = 3;
export const MAX_SUGGESTIONS = 6;

/**
 * Suggested questions for Ask: first ones about what "Worth a look" finds
 * this month and last month, so they lead somewhere interesting, then the
 * general ones. Worked out in the browser; only a question someone picks
 * is sent.
 */
export function suggestedQuestions(transactions: readonly Transaction[], today: IsoDate): string[] {
  const thisMonth = toMonthKey(today);
  const found: string[] = [];
  for (const month of [thisMonth, shiftMonth(thisMonth, -1)]) {
    const when = month === thisMonth ? 'this month' : 'last month';
    for (const item of worthALook(transactions, month, today)) {
      if (item.kind === 'unusual') {
        found.push(`Was anything unusual ${when}?`);
      } else if (item.kind === 'pace') {
        found.push(
          `Am I spending ${item.pace.differencePence > 0 ? 'faster' : 'slower'} than usual this month?`,
        );
      } else {
        const direction = item.change.changePence > 0 ? 'higher' : 'lower';
        found.push(`Why was ${categoryName(item.change.categoryId)} ${direction} ${when}?`);
      }
    }
  }
  const fromInsights = [...new Set(found)].slice(0, MAX_FROM_INSIGHTS);
  return [...fromInsights, ...SUGGESTED_QUESTIONS].slice(0, MAX_SUGGESTIONS);
}
