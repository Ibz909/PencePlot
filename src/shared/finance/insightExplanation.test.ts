import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../models/transaction';
import { makeTransaction } from '../../test/fixtures';
import { generateDemoData } from '../demo/demoData';
import { explainInsight, listOf, unusualReasonPhrase } from './insightExplanation';
import type { WorthALookItem } from './insights';
import { worthALook } from './insights';

const TODAY = '2026-11-15';

function spend(
  id: string,
  date: string,
  pounds: number,
  extra: Partial<Transaction> = {},
): Transaction {
  return makeTransaction({
    id,
    date,
    amountPence: Math.round(pounds * 100),
    description: 'Trainline',
    categoryId: 'transport',
    ...extra,
  });
}

const OLD = spend('old', '2026-06-01', 5, {
  description: 'Corner shop',
  categoryId: 'other_expense',
});

function only(transactions: Transaction[], month = '2026-11'): WorthALookItem {
  const [item] = worthALook(transactions, month, TODAY);
  if (!item) throw new Error('nothing stands out');
  return item;
}

/** Every £ amount in some text, in pence. */
function amounts(text: string): number[] {
  return [...text.matchAll(/£([\d,]+)\.(\d{2})/g)].map(
    ([, pounds = '0', pence = '0']) => Number(pounds.replaceAll(',', '')) * 100 + Number(pence),
  );
}

describe('explainInsight', () => {
  it('compares a payment with earlier ones to the same payee, newest first', () => {
    const earlier = [8, 9, 10].map((month) =>
      spend(`p${String(month)}`, `2026-${String(month).padStart(2, '0')}-15`, 40),
    );
    const transactions = [OLD, ...earlier, spend('big', '2026-11-10', 120)];
    const e = explainInsight(transactions, only(transactions), TODAY);

    expect(e.sentences).toEqual([
      '£120.00 at Trainline on 10 Nov 2026 is 3.0× what you usually pay there.',
      'Usual here is £40.00, the middle amount of your 3 payments there in the 12 months before.',
      'A payment is marked from 1.5× the usual amount and at least £10.00 more.',
    ]);
    expect(e.comparedWith).toEqual({
      title: 'Earlier payments at Trainline',
      rows: [
        { label: '15 Oct 2026', value: '£40.00' },
        { label: '15 Sep 2026', value: '£40.00' },
        { label: '15 Aug 2026', value: '£40.00' },
      ],
    });
    expect(e.figures.multiples).toEqual(expect.arrayContaining([3, 1.5]));
    expect(e.method).toEqual([e.sentences[2]]);
    expect(e.direction).toBe('more');
  });

  it('lists at most six earlier payments, saying how many there were', () => {
    const earlier = Array.from({ length: 9 }, (_, i) =>
      spend(`p${String(i)}`, `2026-${String(i + 1).padStart(2, '0')}-05`, 40),
    );
    const transactions = [...earlier, spend('big', '2026-11-10', 120)];
    const e = explainInsight(transactions, only(transactions), TODAY);
    expect(e.comparedWith.title).toBe('Earlier payments at Trainline (latest 6 of 9)');
    expect(e.comparedWith.rows).toHaveLength(6);
  });

  it('compares with the category when the payee is new to the records', () => {
    const names = ['Alder', 'Birch', 'Cedar', 'Elm', 'Fir'];
    const earlier = names.map((name, i) =>
      spend(`c${String(i)}`, `2026-${String(i + 6).padStart(2, '0')}-10`, 20, {
        description: name,
      }),
    );
    const transactions = [
      ...earlier,
      spend('taxi', '2026-11-10', 90, { description: 'Night taxi' }),
    ];
    const e = explainInsight(transactions, only(transactions), TODAY);

    expect(e.sentences[0]).toBe(
      '£90.00 at Night taxi on 10 Nov 2026 is 4.5× a usual Transport payment.',
    );
    expect(e.sentences[1]).toBe(
      'There aren’t enough earlier payments at Night taxi to compare with, so it’s compared with your 5 payments in Transport in the 6 months before. Their middle amount is £20.00.',
    );
    expect(e.comparedWith.title).toBe('Earlier Transport payments');
  });

  it('explains a first payment to someone new, and where the records start', () => {
    const transactions = [
      OLD,
      spend('hotel', '2026-11-10', 250, { description: 'Seaside hotel', categoryId: 'travel' }),
    ];
    const e = explainInsight(transactions, only(transactions), TODAY);
    expect(e.sentences[0]).toBe(
      '£250.00 at Seaside hotel on 10 Nov 2026 is the first payment there in your records, which start on 1 Jun 2026.',
    );
    expect(e.comparedWith.rows).toEqual([
      { label: 'Amount', value: '£250.00' },
      { label: 'Earlier payments at Seaside hotel', value: 'None' },
      { label: 'Records start', value: '1 Jun 2026' },
    ]);
  });

  it('shows both halves of a possible duplicate', () => {
    const transactions = [
      OLD,
      spend('d1', '2026-11-12', 9.99, { description: 'Coffee' }),
      spend('d2', '2026-11-12', 9.99, { description: 'Coffee' }),
    ];
    const e = explainInsight(transactions, only(transactions), TODAY);
    expect(e.sentences[0]).toBe('There are two payments of £9.99 to Coffee on 12 Nov 2026.');
    expect(e.comparedWith.rows).toEqual([
      { label: 'Coffee', value: '£9.99' },
      { label: 'Coffee', value: '£9.99' },
    ]);
  });

  it('explains pace and category changes month by month, and records every figure', () => {
    const transactions = [
      OLD,
      spend('a', '2026-09-05', 40),
      spend('b', '2026-10-05', 40),
      spend('c', '2026-11-05', 40),
      spend('d', '2026-11-06', 40),
      spend('e', '2026-11-07', 40),
    ];
    const items = worthALook(transactions, '2026-11', TODAY);
    const pace = items.find((i) => i.kind === 'pace');
    const change = items.find((i) => i.kind === 'change');
    if (!pace || !change) throw new Error('expected pace and a change');

    const p = explainInsight(transactions, pace, TODAY);
    expect(p.sentences[0]).toBe('By the 15th you had spent £120.00 this month.');
    expect(p.comparedWith).toEqual({
      title: 'Spending by the 15th',
      rows: [
        { label: 'November 2026 (so far)', value: '£120.00' },
        { label: 'October 2026', value: '£40.00' },
        { label: 'September 2026', value: '£40.00' },
        { label: 'June 2026', value: '£5.00' },
      ],
    });

    const c = explainInsight(transactions, change, TODAY);
    expect(c.sentences.slice(0, 3)).toEqual([
      'Transport came to £120.00 in November 2026 by the 15th, against a usual £40.00: £80.00 more.',
      'Usual is the middle of October 2026, September 2026 and June 2026.',
      'Most of the difference is Trainline: £120.00 from 3 payments, against a usual £40.00 from 1 payment.',
    ]);

    for (const e of [p, c]) {
      const text = [...e.sentences, ...e.comparedWith.rows.map((r) => r.value)].join(' ');
      for (const value of amounts(text)) expect(e.figures.pence).toContain(value);
    }
  });

  it('explains every item the demo shows, with only recorded figures', () => {
    const now = new Date(Date.UTC(2026, 11, 12, 12));
    const { transactions } = generateDemoData(now);
    for (const month of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) {
      for (const item of worthALook(transactions, month, '2026-12-12')) {
        const e = explainInsight(transactions, item, '2026-12-12');
        expect(e.sentences.length).toBeGreaterThan(0);
        const text = [...e.sentences, ...e.comparedWith.rows.map((r) => r.value)].join(' ');
        for (const value of amounts(text)) expect(e.figures.pence).toContain(value);
        expect(text).not.toMatch(/you should|recommend/i);
      }
    }
  });
});

describe('helpers', () => {
  it('lists items in plain English', () => {
    expect([listOf([]), listOf(['A']), listOf(['A', 'B']), listOf(['A', 'B', 'C'])]).toEqual([
      '',
      'A',
      'A and B',
      'A, B and C',
    ]);
  });

  it('gives the short row reason', () => {
    expect(unusualReasonPhrase({ kind: 'new-payee', payee: 'X' })).toBe('First payment here');
  });
});
