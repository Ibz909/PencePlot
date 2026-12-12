import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { generateDemoData } from '../../shared/demo/demoData';
import { makeTransaction } from '../../test/fixtures';
import { SUGGESTED_QUESTIONS } from './conversation';
import { MAX_SUGGESTIONS, suggestedQuestions } from './suggestions';

const TODAY = '2026-11-15';

function spend(id: string, date: string, pounds: number, description = 'Trainline'): Transaction {
  return makeTransaction({
    id,
    date,
    amountPence: Math.round(pounds * 100),
    description,
    categoryId: 'transport',
  });
}

describe('suggestedQuestions', () => {
  it('is the general list when nothing stands out', () => {
    expect(suggestedQuestions([], TODAY)).toEqual(SUGGESTED_QUESTIONS.slice(0, MAX_SUGGESTIONS));
  });

  it('leads with questions about what stands out this month and last, once each', () => {
    const transactions = [
      spend('old', '2026-06-01', 5, 'Corner shop'),
      spend('aug', '2026-08-15', 40),
      spend('sep', '2026-09-15', 40),
      spend('oct', '2026-10-05', 40),
      spend('oct-big', '2026-10-10', 120),
      spend('nov', '2026-11-05', 40),
      spend('nov-big', '2026-11-10', 120),
    ];
    const questions = suggestedQuestions(transactions, TODAY);

    expect(questions.slice(0, 3)).toEqual([
      'Was anything unusual this month?',
      'Am I spending faster than usual this month?',
      'Was anything unusual last month?',
    ]);
    expect(questions).toHaveLength(MAX_SUGGESTIONS);
    expect(new Set(questions).size).toBe(questions.length);
  });

  it('asks why a category changed', () => {
    const transactions = [
      spend('old', '2026-06-01', 5, 'Corner shop'),
      ...['Alder', 'Birch', 'Cedar'].map((name, i) =>
        spend(`m${String(i)}`, `2026-${String(i + 8).padStart(2, '0')}-03`, 10, name),
      ),
      spend('n1', '2026-11-03', 20, 'Alder'),
      spend('n2', '2026-11-04', 20, 'Birch'),
    ];
    expect(suggestedQuestions(transactions, TODAY)).toContain(
      'Why was Transport higher this month?',
    );
  });

  it('finds questions in the demo', () => {
    const now = new Date(Date.UTC(2026, 11, 12, 12));
    const questions = suggestedQuestions(generateDemoData(now).transactions, '2026-12-12');
    expect(questions[0]).toBe('Why was Entertainment higher this month?');
  });
});
