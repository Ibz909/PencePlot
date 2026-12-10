import { describe, expect, it } from 'vitest';
import { makeTransaction } from '../../test/fixtures';
import type { ColumnMapping } from './columnMapping';
import { isPencePlotLayout, MAX_IMPORT_ROWS, planImport, readCsvFile } from './importPlan';

const HEADER = 'Date,Type,Amount,Category,Description,Notes';
const file = (...lines: string[]) => [HEADER, ...lines].join('\n');

function plan(text: string, existing = [makeTransaction({ id: 'x', date: '2020-01-01' })]) {
  const result = planImport(text, existing);
  if (!result.ok) throw new Error(result.error);
  return result.plan;
}

describe('planImport', () => {
  it('sorts rows into ready, duplicate and problem, numbering rows like a spreadsheet', () => {
    const existing = makeTransaction({
      date: '2026-11-01',
      type: 'income',
      categoryId: 'salary',
      amountPence: 265000,
      description: 'Salary',
    });
    const result = plan(
      file(
        '2026-11-01,income,2650.00,Salary,salary,', // row 2: matches existing (case-insensitive)
        '2026-11-04,expense,62.40,Food & Groceries,Weekly shop,', // row 3: ready
        '2026-11-04,expense,62.40,Food & Groceries,Weekly shop,', // row 4: repeats row 3
        'nope,expense,1,Transport,Bus,', // row 5: problem
      ),
      [existing],
    );

    expect(result.ready).toHaveLength(1);
    expect(result.ready[0]).toMatchObject({ description: 'Weekly shop', amountPence: 6240 });
    expect(result.duplicateRows).toEqual([2, 4]);
    expect(result.problems).toEqual([
      {
        row: 5,
        errors: ['“nope” isn’t a valid date. Use the format YYYY-MM-DD, like 2026-11-24.'],
      },
    ]);
  });

  it('accepts columns in any order and case, with Notes optional and trailing cells missing', () => {
    const result = plan(
      ['description,AMOUNT,category,type,date', 'Bus,1.80,Transport,expense,2026-11-02'].join('\n'),
    );
    expect(result.ready).toEqual([
      {
        description: 'Bus',
        amountPence: 180,
        categoryId: 'transport',
        type: 'expense',
        date: '2026-11-02',
      },
    ]);
  });

  it('reports a row with more values than columns', () => {
    const result = plan(file('2026-11-02,expense,1.80,Transport,Bus,note,extra'));
    expect(result.problems[0]?.errors[0]).toMatch(/7 values but there are only 6 columns/);
  });

  it('rejects a file missing required columns, naming them', () => {
    expect(planImport('Date,Description\n2026-11-01,Bus', [])).toEqual({
      ok: false,
      error:
        'The file is missing these columns: Type, Amount and Category. The first row must name the columns Date, Type, Amount, Category and Description. Notes, Merchant and Kind are optional.',
    });
  });

  it('rejects empty files, header-only files and unclosed quotes', () => {
    expect(planImport('', [])).toEqual({ ok: false, error: 'The file is empty.' });
    expect(planImport(HEADER, [])).toEqual({
      ok: false,
      error: 'The file has no transactions to import.',
    });
    expect(planImport(file('2026-11-01,expense,1,Transport,"Bus'), [])).toMatchObject({
      ok: false,
    });
  });

  it('refuses more rows than the limit', () => {
    const rows = Array.from(
      { length: MAX_IMPORT_ROWS + 1 },
      () => '2026-11-01,expense,1,Transport,Bus,',
    );
    expect(planImport(file(...rows), [])).toEqual({
      ok: false,
      error: 'The file has 5,001 rows. Import at most 5,000 at a time.',
    });
  });
});

describe('planImport with a column mapping', () => {
  const BANK_FILE = [
    'Date,Details,Paid out,Paid in,Balance',
    '24/11/2026,Groceries,20.73,,979.27',
    '25/11/2026,Salary,,"2,500.00","3,479.27"',
    '26/11/2026,Both,1.00,1.00,0',
    '27/11/2026,Groceries,20.73,,0',
    '24/11/2026,Groceries,20.73,,979.27',
  ].join('\n');
  const mapping: ColumnMapping = {
    date: 0,
    dateFormat: 'dd/mm/yyyy',
    amount: { style: 'split', inColumn: 3, outColumn: 2 },
    description: 1,
    merchant: null,
    category: null,
    notes: null,
  };

  it('imports a bank’s layout, with problems and duplicates by row', () => {
    const result = planImport(BANK_FILE, [], mapping);
    if (!result.ok) throw new Error(result.error);
    expect(result.plan.ready.map((d) => [d.date, d.type, d.amountPence, d.categoryId])).toEqual([
      ['2026-11-24', 'expense', 2073, 'food_groceries'],
      ['2026-11-25', 'income', 250_000, 'salary'],
      ['2026-11-27', 'expense', 2073, 'food_groceries'],
    ]);
    expect(result.plan.problems).toEqual([
      { row: 4, errors: ['This row has both money in and money out. Only one should be filled.'] },
    ]);
    expect(result.plan.duplicateRows).toEqual([6]);
  });

  it('doesn’t ask for PencePlot’s own column names', () => {
    expect(planImport(BANK_FILE, []).ok).toBe(false);
    expect(planImport(BANK_FILE, [], mapping).ok).toBe(true);
  });
});

describe('readCsvFile and isPencePlotLayout', () => {
  it('reads the header and rows, with the usual limits', () => {
    expect(readCsvFile('A,B\n1,2')).toEqual({
      ok: true,
      file: { headers: ['A', 'B'], rows: [['1', '2']] },
    });
    expect(readCsvFile('A,B')).toEqual({
      ok: false,
      error: 'The file has no transactions to import.',
    });
    expect(readCsvFile('')).toEqual({ ok: false, error: 'The file is empty.' });
  });

  it('recognises PencePlot’s own layout in any order and case', () => {
    expect(isPencePlotLayout(['description', 'AMOUNT', 'Date', 'Type', 'Category'])).toBe(true);
    expect(isPencePlotLayout(['Date', 'Details', 'Amount'])).toBe(false);
  });
});
