import type { LookupResult } from '../../../src/shared/api/contracts';
import type { AiProvider, AiReply, AiRequest } from './provider';
import type { ExplainFacts } from './tasks/explain';
import type { InsightFacts } from './tasks/insights';
import { fallbackSentences } from './tasks/insights';

export const MOCK_MODEL = 'mock';

/**
 * A deterministic, offline stand-in for a model. It reads the request's
 * structured input instead of the prompt and answers the way a well-behaved
 * model would. Used by every test and by `worker:dev` without the AI
 * binding, so development never spends the free allowance. Tests can pass
 * `respond` to simulate bad or hostile replies.
 */
export function createMockProvider(
  respond: (request: AiRequest) => string | Promise<string> = defaultReply,
): AiProvider & { readonly requests: AiRequest[] } {
  const requests: AiRequest[] = [];
  return {
    name: 'mock',
    requests,
    async generate(request): Promise<AiReply> {
      requests.push(request);
      const text = await respond(request);
      return { text, model: MOCK_MODEL, usage: { inputTokens: 0, outputTokens: 0 } };
    },
  };
}

function defaultReply(request: AiRequest): string {
  switch (request.task) {
    case 'insights':
      return JSON.stringify({ sentences: fallbackSentences(request.input as InsightFacts) });
    case 'explain':
      return JSON.stringify({ sentences: (request.input as ExplainFacts).facts.slice(0, 2) });
    case 'parse-transaction':
      return JSON.stringify(mockParse(request.input as { text: string; today: string }));
    case 'categorise': {
      const { type } = request.input as { type: 'expense' | 'income' };
      return JSON.stringify({ categoryId: type === 'income' ? 'other_income' : 'other_expense' });
    }
    case 'ask-plan':
      return JSON.stringify(mockPlan(request.input as { question: string; latest: string }));
    case 'ask-answer':
      return JSON.stringify(mockAnswer(request.input as { lookups: LookupResult[] }));
  }
}

/** Picks one lookup from keywords in the question. */
function mockPlan({ question, latest }: { question: string; latest: string }) {
  const q = question.toLowerCase();
  const tool = /unusual|odd|strange|stands? out|duplicate/.test(q)
    ? 'unusualSpending'
    : /pace|faster|slower|on track|so far/.test(q)
      ? 'spendingPace'
      : /\bwhy\b|changed|than usual/.test(q)
        ? 'whatChanged'
        : q.includes('budget')
          ? 'budgetStatus'
          : /recurring|subscription|bill|direct debit/.test(q)
            ? 'recurringPayments'
            : /goal|saving/.test(q)
              ? 'savingsGoals'
              : /compare|last month|previous|than/.test(q)
                ? 'compareMonths'
                : /categor|most|biggest/.test(q)
                  ? 'spendingByCategory'
                  : /transaction|find|show|list/.test(q)
                    ? 'findTransactions'
                    : /spen[dt]|income|earn|month/.test(q)
                      ? 'monthSummary'
                      : null;
  if (tool === null) return { action: 'refuse', reason: 'off-topic' };
  return {
    action: 'lookup',
    calls: [
      { tool, month: tool === 'findTransactions' || tool === 'spendingPace' ? null : latest },
    ],
  };
}

/** Repeats the first rows of the first result, word for word, so it is always grounded. */
function mockAnswer({ lookups }: { lookups: LookupResult[] }) {
  const [first] = lookups;
  const rows = first?.rows.slice(0, 3) ?? [];
  return {
    sentences: rows.length
      ? rows.map((r) => `${r.label}: ${r.value}.`)
      : ['The results did not include any figures.'],
  };
}

/** A rough, rule-based reading of the sentence: enough to exercise the flow. */
function mockParse({ text, today }: { text: string; today: string }) {
  const amount = /£?\s?(\d+(?:\.\d{1,2})?)/.exec(text)?.[1];
  const income = /\b(salary|paid me|received|income|wages)\b/i.test(text);
  const merchant = /\bat ([A-Z][\w'&-]*(?: [A-Z][\w'&-]*)*)/.exec(text)?.[1] ?? null;
  const date = /\byesterday\b/i.test(text) ? dayBefore(today) : today;
  const description = text
    .replace(/£?\s?\d+(?:\.\d{1,2})?/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    understood: amount !== undefined,
    type: income ? 'income' : 'expense',
    amount: amount ?? '0',
    description: (description.charAt(0).toUpperCase() + description.slice(1)).slice(0, 100),
    merchant,
    categoryId: income ? 'other_income' : 'other_expense',
    date,
  };
}

function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
