import { z } from 'zod';
import { getCategoryDefinition } from '../../../../src/shared/categories';
import { cashFlow, transactionsInMonth } from '../../../../src/shared/finance/totals';
import { spendingByCategory } from '../../../../src/shared/finance/spending';
import type { Transaction } from '../../../../src/models/transaction';
import { explainInsight } from '../../../../src/shared/finance/insightExplanation';
import { monthChanges, worthALook } from '../../../../src/shared/finance/insights';
import type { IsoDate, MonthKey } from '../../../../src/utils/dates';
import { formatMonthLabel, shiftMonth } from '../../../../src/utils/dates';
import { formatPence } from '../../../../src/utils/money';
import { isGrounded, multiplesGrounded, readsAsAdvice, readsAsJudgement } from '../guards';
import type { AiProvider, AiReply } from '../provider';
import { AiUnavailableError } from '../provider';
import { BASE_RULES, quoteAsData, runStructured } from '../run';

/** The calculated facts a summary may mention. Nothing else. */
export interface InsightFacts {
  month: string;
  income: string;
  spending: string;
  net: string;
  netDirection: 'in' | 'out' | 'even';
  topCategories: { category: string; amount: string; sharePercent: number }[];
  previousMonth: string;
  spendingChangePercent: number | null;
  /** Categories that differ most from their usual (the median of earlier months), up to three. */
  changesFromUsual: {
    category: string;
    amount: string;
    usual: string;
    difference: string;
    direction: 'more' | 'less';
    mostly: string | null;
  }[];
  /** What "Worth a look" picked out this month, in the app's own words. */
  standsOut: string[];
}

interface Figures {
  pence: number[];
  percents: number[];
  multiples: number[];
}

export function insightFacts(
  transactions: readonly Transaction[],
  month: MonthKey,
  today: IsoDate,
): { facts: InsightFacts; figures: Figures } {
  const flow = cashFlow(transactionsInMonth(transactions, month));
  const previous = shiftMonth(month, -1);
  const previousSpending = cashFlow(transactionsInMonth(transactions, previous)).expensesPence;
  const top = spendingByCategory(transactions, [month]).categories.slice(0, 3);
  const change =
    previousSpending > 0
      ? Math.round(((flow.expensesPence - previousSpending) / previousSpending) * 1000) / 10
      : null;

  const shifts = monthChanges(transactions, month, today)?.categories.slice(0, 3) ?? [];
  // Category changes are already listed; the rest are unusual payments and pace.
  const explained = worthALook(transactions, month, today)
    .filter((item) => item.kind !== 'change')
    .map((item) => explainInsight(transactions, item, today));

  const facts: InsightFacts = {
    month: formatMonthLabel(month),
    income: formatPence(flow.incomePence),
    spending: formatPence(flow.expensesPence),
    net: formatPence(Math.abs(flow.netPence)),
    netDirection: flow.netPence > 0 ? 'in' : flow.netPence < 0 ? 'out' : 'even',
    topCategories: top.map((c) => ({
      category: getCategoryDefinition(c.categoryId)?.label ?? c.categoryId,
      amount: formatPence(c.totalPence),
      sharePercent: c.sharePercent,
    })),
    previousMonth: formatMonthLabel(previous),
    spendingChangePercent: change,
    changesFromUsual: shifts.map((c) => ({
      category: getCategoryDefinition(c.categoryId)?.label ?? c.categoryId,
      amount: formatPence(c.currentPence),
      usual: formatPence(c.usualPence),
      difference: formatPence(Math.abs(c.changePence)),
      direction: c.changePence > 0 ? ('more' as const) : ('less' as const),
      mostly: c.drivers[0]?.payee ?? null,
    })),
    standsOut: explained.flatMap((e) => e.sentences.slice(0, 1)),
  };
  return {
    facts,
    figures: {
      pence: [
        flow.incomePence,
        flow.expensesPence,
        flow.netPence,
        ...top.map((c) => c.totalPence),
        ...shifts.flatMap((c) => [c.currentPence, c.usualPence, c.changePence]),
        ...explained.flatMap((e) => e.figures.pence),
      ],
      percents: [...top.map((c) => c.sharePercent), ...(change === null ? [] : [Math.abs(change)])],
      multiples: explained.flatMap((e) => e.figures.multiples),
    },
  };
}

/** Plain sentences built from the facts alone: shown when the AI can't be used. */
export function fallbackSentences(facts: InsightFacts): string[] {
  const sentences = [
    facts.netDirection === 'even'
      ? `In ${facts.month} the demo shows ${facts.income} coming in and ${facts.spending} going out.`
      : `In ${facts.month} the demo shows ${facts.income} coming in and ${facts.spending} going out, ${facts.netDirection === 'in' ? 'leaving' : 'a shortfall of'} ${facts.net}.`,
  ];
  const [largest] = facts.topCategories;
  if (largest) {
    sentences.push(
      `The largest spending category was ${largest.category} at ${largest.amount} (${String(largest.sharePercent)}% of spending).`,
    );
  }
  const [biggest] = facts.changesFromUsual;
  if (biggest) {
    sentences.push(
      biggest.usual === formatPence(0)
        ? `The biggest change from usual was ${biggest.category}: ${biggest.amount}, where there’s usually nothing${biggest.mostly ? `, mostly ${biggest.mostly}` : ''}.`
        : `The biggest change from usual was ${biggest.category}: ${biggest.difference} ${biggest.direction} than a usual ${biggest.usual}${biggest.mostly ? `, mostly ${biggest.mostly}` : ''}.`,
    );
  } else if (facts.spendingChangePercent !== null && facts.spendingChangePercent !== 0) {
    const direction = facts.spendingChangePercent > 0 ? 'higher' : 'lower';
    sentences.push(
      `Spending was ${String(Math.abs(facts.spendingChangePercent))}% ${direction} than in ${facts.previousMonth}.`,
    );
  }
  return sentences;
}

const SentencesSchema = z.object({
  sentences: z.array(z.string().trim().min(1).max(240)).min(1).max(3),
});

const PROMPT = [
  BASE_RULES,
  'Write 2 or 3 short, plain-English sentences summarising one month of fictional spending.',
  'Use only the facts given. Every amount, percentage and multiple you write must appear in the facts exactly as given. Do not calculate new figures.',
  'If the facts include changes from usual or things that stand out, mention the most notable one and what was behind it. "Usual" means the middle of earlier months.',
  'Describe; do not judge or advise. British English.',
].join('\n');

export interface InsightResult {
  source: 'ai' | 'fallback';
  sentences: string[];
  reply?: AiReply;
  fallbackReason?: string;
}

/**
 * Asks the model to describe the facts, then checks the reply: valid JSON,
 * no advice, and no figure that isn't one of the facts. Any failure falls
 * back to the plain sentences, so the caller always has something true to show.
 */
export async function generateInsights(
  provider: AiProvider | null,
  facts: InsightFacts,
  figures: Figures,
): Promise<InsightResult> {
  const fallback = (reason: string): InsightResult => ({
    source: 'fallback',
    sentences: fallbackSentences(facts),
    fallbackReason: reason,
  });
  if (!provider) return fallback('not-configured');

  try {
    const { value, reply } = await runStructured(
      provider,
      {
        task: 'insights',
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: quoteAsData('Facts', facts) },
        ],
        jsonSchema: z.toJSONSchema(SentencesSchema),
        maxOutputTokens: 600,
        input: facts,
      },
      SentencesSchema,
    );
    const text = value.sentences.join(' ');
    if (readsAsAdvice(text)) return { ...fallback('advice'), reply };
    if (readsAsJudgement(text)) return { ...fallback('judgement'), reply };
    if (!isGrounded(text, figures) || !multiplesGrounded(text, figures.multiples)) {
      return { ...fallback('ungrounded'), reply };
    }
    return { source: 'ai', sentences: value.sentences, reply };
  } catch (error) {
    if (error instanceof AiUnavailableError) return fallback(error.reason);
    throw error;
  }
}
