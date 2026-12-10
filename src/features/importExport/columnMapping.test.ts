import { describe, expect, it } from 'vitest';
import type { ColumnMapping } from './columnMapping';
import {
  applyMapping,
  detectDateFormat,
  guessMapping,
  isComplete,
  parseSignedAmount,
  toIsoDate,
} from './columnMapping';

describe('guessMapping', () => {
  it('reads a signed-amount layout', () => {
    const mapping = guessMapping(
      ['Transaction Date', 'Description', 'Amount', 'Balance'],
      [['24/11/2026', 'Coffee', '-3.40', '100.00']],
    );
    expect(mapping).toEqual({
      date: 0,
      dateFormat: 'dd/mm/yyyy',
      amount: { style: 'signed', column: 2, outIsPositive: false },
      description: 1,
      merchant: null,
      category: null,
      notes: null,
    });
    expect(isComplete(mapping)).toBe(true);
  });

  it('reads a paid-in and paid-out layout', () => {
    const mapping = guessMapping(
      ['Date', 'Type', 'Details', 'Paid out', 'Paid in', 'Balance'],
      [['2026-11-24', 'DEB', 'Groceries', '20.73', '', '1,000.00']],
    );
    expect(mapping.amount).toEqual({ style: 'split', inColumn: 4, outColumn: 3 });
    expect(mapping.description).toBe(2);
    expect(mapping.dateFormat).toBe('yyyy-mm-dd');
  });

  it('keeps one column for one field, and finds a merchant and category', () => {
    const mapping = guessMapping(
      ['Date', 'Name', 'Category', 'Amount', 'Notes'],
      [['01/12/2026', 'Fresh Basket', 'Groceries', '-12.00', '']],
    );
    expect(mapping.description).toBe(1);
    expect(mapping.merchant).toBeNull();
    expect(mapping.category).toBe(2);
    expect(mapping.notes).toBe(4);
  });

  it('leaves choices open when it can’t tell', () => {
    const mapping = guessMapping(['When', 'What', 'How much'], []);
    expect(mapping.date).toBeNull();
    expect(isComplete(mapping)).toBe(false);
  });
});

describe('dates', () => {
  it('reads each format, ignoring a time after the date', () => {
    expect(toIsoDate('2026-11-24', 'yyyy-mm-dd')).toBe('2026-11-24');
    expect(toIsoDate('24/11/2026', 'dd/mm/yyyy')).toBe('2026-11-24');
    expect(toIsoDate('4-1-2026', 'dd-mm-yyyy')).toBe('2026-01-04');
    expect(toIsoDate('11/24/2026', 'mm/dd/yyyy')).toBe('2026-11-24');
    expect(toIsoDate('24/11/2026 14:05', 'dd/mm/yyyy')).toBe('2026-11-24');
  });

  it('refuses dates that don’t exist or don’t fit', () => {
    expect(toIsoDate('31/02/2026', 'dd/mm/yyyy')).toBeNull();
    expect(toIsoDate('11/24/2026', 'dd/mm/yyyy')).toBeNull();
    expect(toIsoDate('24 Nov 2026', 'dd/mm/yyyy')).toBeNull();
  });

  it('detects the format, preferring the UK’s when it can’t tell', () => {
    expect(detectDateFormat(['01/02/2026', '03/04/2026'])).toBe('dd/mm/yyyy');
    expect(detectDateFormat(['11/24/2026', '12/01/2026'])).toBe('mm/dd/yyyy');
    expect(detectDateFormat(['24-11-2026'])).toBe('dd-mm-yyyy');
    expect(detectDateFormat([])).toBe('dd/mm/yyyy');
  });
});

describe('parseSignedAmount', () => {
  it.each([
    ['12.30', 1230],
    ['£1,234.56', 123_456],
    ['-12.30', -1230],
    ['-£12.30', -1230],
    ['£-12.30', -1230],
    ['−12.30', -1230],
    ['(12.30)', -1230],
    ['12.30-', -1230],
    ['+5', 500],
    ['0.00', 0],
    ['', null],
  ])('reads %s', (text, pence) => {
    expect(parseSignedAmount(text)).toEqual({ ok: true, pence });
  });

  it('explains what it can’t read', () => {
    expect(parseSignedAmount('12.345')).toEqual({
      ok: false,
      error: 'use no more than two decimal places',
    });
  });
});

describe('applyMapping', () => {
  const signed: ColumnMapping = {
    date: 0,
    dateFormat: 'dd/mm/yyyy',
    amount: { style: 'signed', column: 2, outIsPositive: false },
    description: 1,
    merchant: null,
    category: null,
    notes: null,
  };

  it('turns money out into an expense, with a category from the local rules', () => {
    expect(applyMapping(['24/11/2026', 'Groceries', '-20.73'], signed)).toEqual({
      ok: true,
      row: {
        date: '2026-11-24',
        type: 'expense',
        amount: '20.73',
        category: 'food_groceries',
        description: 'Groceries',
        merchant: '',
        notes: '',
      },
    });
  });

  it('turns money in into income, and uses Other when no rule fits', () => {
    const result = applyMapping(['01/12/2026', 'Odd payment', '15'], signed);
    expect(result).toMatchObject({ ok: true, row: { type: 'income', category: 'other_income' } });
  });

  it('flips the sign when money out is positive in the file', () => {
    const result = applyMapping(['01/12/2026', 'Coffee', '3.40'], {
      ...signed,
      amount: { style: 'signed', column: 2, outIsPositive: true },
    });
    expect(result).toMatchObject({ ok: true, row: { type: 'expense', amount: '3.40' } });
  });

  it('uses the file’s category when PencePlot has one by that name', () => {
    const withCategory = { ...signed, category: 3 };
    expect(applyMapping(['01/12/2026', 'Thing', '-5', 'Travel'], withCategory)).toMatchObject({
      row: { category: 'travel' },
    });
    // A category for the other type is ignored, not forced.
    expect(applyMapping(['01/12/2026', 'Thing', '-5', 'Salary'], withCategory)).toMatchObject({
      row: { category: 'other_expense' },
    });
  });

  describe('with money in and money out columns', () => {
    const split: ColumnMapping = {
      ...signed,
      amount: { style: 'split', inColumn: 3, outColumn: 2 },
    };

    it('reads whichever is filled, even if money out is written as negative', () => {
      expect(applyMapping(['01/12/2026', 'Rent', '-950.00', ''], split)).toMatchObject({
        row: { type: 'expense', amount: '950.00' },
      });
      expect(applyMapping(['01/12/2026', 'Salary', '0.00', '2,500.00'], split)).toMatchObject({
        row: { type: 'income', amount: '2500.00', category: 'salary' },
      });
    });

    it('reports rows with both or neither filled', () => {
      expect(applyMapping(['01/12/2026', 'X', '1', '1'], split)).toEqual({
        ok: false,
        errors: ['This row has both money in and money out. Only one should be filled.'],
      });
      expect(applyMapping(['01/12/2026', 'X', '', ''], split)).toEqual({
        ok: false,
        errors: ['Money in and money out are both empty.'],
      });
    });
  });

  it('reports every problem with the date and amount at once', () => {
    expect(applyMapping(['2026-11-24', 'X', 'abc'], signed)).toEqual({
      ok: false,
      errors: [
        '“2026-11-24” isn’t a date in the format DD/MM/YYYY.',
        'Amount “abc”: enter an amount in pounds and pence, like 12.50.',
      ],
    });
    expect(applyMapping(['', 'X', '0.00'], signed)).toEqual({
      ok: false,
      errors: ['Date is missing.', 'The amount is zero, so there’s nothing to record.'],
    });
  });
});
