import { vi } from 'vitest';
import type { AiClient } from '../services/api/aiClient';
import type {
  AskAnswer,
  DemoExplanation,
  DemoInsights,
  ParsedTransaction,
} from '../shared/api/contracts';

export const AI_INSIGHTS: DemoInsights = {
  dataset: 'synthetic-demo',
  month: '2026-11',
  source: 'ai',
  model: 'mock',
  sentences: ['In November 2026 the demo shows £2,700.00 coming in.', 'Rent was largest.'],
  notice: 'AI-generated from fictional data. Not financial advice.',
  fallbackReason: null,
};

export const AI_EXPLANATION: DemoExplanation = {
  dataset: 'synthetic-demo',
  month: '2026-11',
  item: 'unusual:big',
  source: 'ai',
  model: 'mock',
  sentences: ['This payment is 3.0× the usual £40.00 at Trainline.'],
  notice: 'AI-generated from fictional data. Not financial advice.',
  fallbackReason: null,
};

export const PARSED: ParsedTransaction = {
  understood: true,
  draft: {
    type: 'expense',
    amountPence: 340,
    description: 'Coffee at Pret',
    merchant: 'Pret',
    categoryId: 'restaurants_takeaways',
    date: '2026-11-14',
  },
  categorySource: 'rule',
  model: 'mock',
  notice: 'Check every field before saving. Nothing is saved until you do.',
};

export const ASK_ANSWER: AskAnswer = {
  dataset: 'synthetic-demo',
  kind: 'answer',
  source: 'ai',
  model: 'mock',
  sentences: ['You spent £1,133.00 in November 2026.'],
  lookups: [
    {
      tool: 'monthSummary',
      title: 'November 2026 summary',
      rows: [
        { label: 'Income', value: '£2,700.00' },
        { label: 'Spending', value: '£1,133.00' },
      ],
    },
  ],
  notice: 'AI-generated from fictional data. Not financial advice.',
  fallbackReason: null,
};

/** A demo AI client whose answers each test controls. */
export function fakeAiClient(overrides: Partial<AiClient> = {}) {
  return {
    insights: vi.fn<AiClient['insights']>(() => Promise.resolve(AI_INSIGHTS)),
    explain: vi.fn<AiClient['explain']>(() => Promise.resolve(AI_EXPLANATION)),
    parseTransaction: vi.fn<AiClient['parseTransaction']>(() => Promise.resolve(PARSED)),
    ask: vi.fn<AiClient['ask']>(() => Promise.resolve(ASK_ANSWER)),
    ...overrides,
  };
}
