import { getCategory } from '../../constants/categories';
import { suggestCategory } from '../../shared/categorisation/rules';
import { isValidIsoDate } from '../../utils/dates';
import { parsePoundsToPence, penceToInputValue } from '../../utils/money';
import type { CsvRow } from './transactionCsv';
import { findCategory } from './transactionCsv';

/**
 * Column mapping for CSV files that aren't PencePlot's own format, such as
 * a statement downloaded from a bank. The user says which column holds
 * what; each row is then turned into PencePlot's own row shape and checked
 * by the same rules as any other import. Pure: nothing here saves or sends.
 */

export const DATE_FORMATS = ['yyyy-mm-dd', 'dd/mm/yyyy', 'dd-mm-yyyy', 'mm/dd/yyyy'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const DATE_FORMAT_LABELS: Record<DateFormat, string> = {
  'yyyy-mm-dd': 'YYYY-MM-DD (2026-11-24)',
  'dd/mm/yyyy': 'DD/MM/YYYY (24/11/2026)',
  'dd-mm-yyyy': 'DD-MM-YYYY (24-11-2026)',
  'mm/dd/yyyy': 'MM/DD/YYYY (11/24/2026, US)',
};

/** How the file shows money: one signed column, or separate in and out columns. */
export type AmountMapping =
  | { style: 'signed'; column: number | null; outIsPositive: boolean }
  | { style: 'split'; inColumn: number | null; outColumn: number | null };

/** Columns by position (headers can repeat); null means "not in this file". */
export interface ColumnMapping {
  date: number | null;
  dateFormat: DateFormat;
  amount: AmountMapping;
  description: number | null;
  merchant: number | null;
  category: number | null;
  notes: number | null;
}

/** Whether every required choice has been made. */
export function isComplete(mapping: ColumnMapping): boolean {
  const { amount } = mapping;
  return (
    mapping.date !== null &&
    mapping.description !== null &&
    (amount.style === 'signed'
      ? amount.column !== null
      : amount.inColumn !== null &&
        amount.outColumn !== null &&
        amount.inColumn !== amount.outColumn)
  );
}

/* ---------- Guessing ---------- */

const normalise = (header: string) =>
  header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Header names banks commonly use, best match first. */
const NAMES = {
  date: [
    'date',
    'transaction date',
    'posting date',
    'posted date',
    'completed date',
    'booking date',
    'value date',
  ],
  description: [
    'description',
    'transaction description',
    'details',
    'transaction details',
    'narrative',
    'name',
    'payee',
    'memo',
    'reference',
  ],
  merchant: ['merchant', 'merchant name', 'payee', 'counterparty', 'name'],
  category: ['category', 'spending category'],
  notes: ['notes', 'note'],
  amount: ['amount', 'transaction amount', 'amount gbp', 'value'],
  in: ['paid in', 'money in', 'credit', 'credits', 'credit amount', 'in', 'deposits'],
  out: ['paid out', 'money out', 'debit', 'debits', 'debit amount', 'out', 'withdrawals'],
} as const;

/**
 * A first guess at the mapping from the header names, and at the date
 * format from the first rows. Every guess is shown and can be changed.
 */
export function guessMapping(
  headers: readonly string[],
  sampleRows: readonly (readonly string[])[],
): ColumnMapping {
  const names = headers.map(normalise);
  const used = new Set<number>();
  const pick = (candidates: readonly string[]): number | null => {
    for (const candidate of candidates) {
      const index = names.findIndex((name, i) => name === candidate && !used.has(i));
      if (index !== -1) {
        used.add(index);
        return index;
      }
    }
    return null;
  };

  // Order matters: a column taken by one field isn't offered to the next.
  let date = pick(NAMES.date);
  if (date === null) {
    const index = names.findIndex((name) => name.includes('date'));
    if (index !== -1) {
      used.add(index);
      date = index;
    }
  }
  const inColumn = pick(NAMES.in);
  const outColumn = pick(NAMES.out);
  const amountColumn = pick(NAMES.amount);
  const description = pick(NAMES.description);
  const merchant = pick(NAMES.merchant);
  const category = pick(NAMES.category);
  const notes = pick(NAMES.notes);

  const amount: AmountMapping =
    inColumn !== null && outColumn !== null
      ? { style: 'split', inColumn, outColumn }
      : { style: 'signed', column: amountColumn, outIsPositive: false };

  return {
    date,
    dateFormat: detectDateFormat(date === null ? [] : sampleRows.map((row) => row[date] ?? '')),
    amount,
    description,
    merchant,
    category,
    notes,
  };
}

/**
 * The format that reads every non-blank value, preferring YYYY-MM-DD and
 * then the UK's DD/MM when more than one would (as with 01/02/2026). If
 * none reads them all, the one that reads the most.
 */
export function detectDateFormat(values: readonly string[]): DateFormat {
  const filled = values.map((v) => v.trim()).filter((v) => v !== '');
  let best: DateFormat = 'dd/mm/yyyy';
  let bestCount = -1;
  for (const format of DATE_FORMATS) {
    const count = filled.filter((value) => toIsoDate(value, format) !== null).length;
    if (count === filled.length && filled.length > 0) return format;
    if (count > bestCount) {
      best = format;
      bestCount = count;
    }
  }
  return bestCount > 0 ? best : 'dd/mm/yyyy';
}

/* ---------- Reading values ---------- */

const DATE_PATTERNS: Record<
  DateFormat,
  { pattern: RegExp; order: ['y' | 'm' | 'd', 'y' | 'm' | 'd', 'y' | 'm' | 'd'] }
> = {
  'yyyy-mm-dd': { pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: ['y', 'm', 'd'] },
  'dd/mm/yyyy': { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ['d', 'm', 'y'] },
  'dd-mm-yyyy': { pattern: /^(\d{1,2})-(\d{1,2})-(\d{4})$/, order: ['d', 'm', 'y'] },
  'mm/dd/yyyy': { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: ['m', 'd', 'y'] },
};

/** A date in the given format as YYYY-MM-DD, or null. A time after the date is ignored. */
export function toIsoDate(value: string, format: DateFormat): string | null {
  const [datePart = ''] = value.trim().split(/[\sT]/);
  const { pattern, order } = DATE_PATTERNS[format];
  const match = pattern.exec(datePart);
  if (!match) return null;
  const parts = { y: '', m: '', d: '' };
  order.forEach((key, i) => {
    parts[key] = match[i + 1] ?? '';
  });
  const iso = `${parts.y}-${parts.m.padStart(2, '0')}-${parts.d.padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : null;
}

export type SignedAmount = { ok: true; pence: number | null } | { ok: false; error: string };

/**
 * Reads "£1,234.56", "-12.30", "−12.30", "(12.30)" or "12.30-" as signed
 * pence. A blank cell is null: no amount in this column.
 */
export function parseSignedAmount(text: string): SignedAmount {
  let value = text.replace(/\s+/g, '').replaceAll('£', '').replace(/^\+/, '');
  if (value === '') return { ok: true, pence: null };
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (/^[-−]/.test(value)) {
    negative = !negative;
    value = value.slice(1);
  } else if (/[-−]$/.test(value)) {
    negative = !negative;
    value = value.slice(0, -1);
  }
  // "0.00" is common in an unused money-in or money-out column.
  if (/^0*(?:\.0*)?$/.test(value) && value !== '.') return { ok: true, pence: 0 };
  const parsed = parsePoundsToPence(value);
  if (!parsed.ok) {
    return parsed.error === 'Enter an amount'
      ? { ok: true, pence: null }
      : { ok: false, error: parsed.error.toLowerCase() };
  }
  return { ok: true, pence: negative ? -parsed.pence : parsed.pence };
}

/* ---------- Applying ---------- */

const quote = (value: string) => `“${value}”`;

export type MappedRow = { ok: true; row: CsvRow } | { ok: false; errors: string[] };

/**
 * Turns one row of the user's file into PencePlot's own row shape, ready
 * for validateCsvRow. Reports what can't be read in the user's terms.
 */
export function applyMapping(cells: readonly string[], mapping: ColumnMapping): MappedRow {
  const cell = (index: number | null) => (index === null ? '' : (cells[index] ?? '').trim());
  const errors: string[] = [];

  const dateText = cell(mapping.date);
  const date = toIsoDate(dateText, mapping.dateFormat);
  if (dateText === '') errors.push('Date is missing.');
  else if (!date) {
    errors.push(
      `${quote(dateText)} isn’t a date in the format ${DATE_FORMAT_LABELS[mapping.dateFormat].split(' ')[0] ?? ''}.`,
    );
  }

  let pence: number | null = null;
  const { amount } = mapping;
  if (amount.style === 'signed') {
    const read = parseSignedAmount(cell(amount.column));
    if (!read.ok) errors.push(`Amount ${quote(cell(amount.column))}: ${read.error}.`);
    else if (read.pence === null) errors.push('Amount is missing.');
    else pence = amount.outIsPositive ? -read.pence : read.pence;
  } else {
    const moneyIn = parseSignedAmount(cell(amount.inColumn));
    const moneyOut = parseSignedAmount(cell(amount.outColumn));
    if (!moneyIn.ok) errors.push(`Money in ${quote(cell(amount.inColumn))}: ${moneyIn.error}.`);
    if (!moneyOut.ok) errors.push(`Money out ${quote(cell(amount.outColumn))}: ${moneyOut.error}.`);
    if (moneyIn.ok && moneyOut.ok) {
      // Some files show money out as negative; the column already says which way it went.
      const inPence = Math.abs(moneyIn.pence ?? 0);
      const outPence = Math.abs(moneyOut.pence ?? 0);
      if (inPence > 0 && outPence > 0) {
        errors.push('This row has both money in and money out. Only one should be filled.');
      } else if (inPence === 0 && outPence === 0) {
        errors.push('Money in and money out are both empty.');
      } else pence = inPence > 0 ? inPence : -outPence;
    }
  }
  if (pence === 0) {
    errors.push('The amount is zero, so there’s nothing to record.');
    pence = null;
  }

  if (errors.length > 0) return { ok: false, errors };

  const type = (pence ?? 0) > 0 ? 'income' : 'expense';
  const description = cell(mapping.description);
  const merchant = cell(mapping.merchant);

  return {
    ok: true,
    row: {
      date: date ?? '',
      type,
      amount: penceToInputValue(Math.abs(pence ?? 0)),
      category: categoryFor(cell(mapping.category), type, description, merchant),
      description,
      merchant,
      notes: cell(mapping.notes),
    },
  };
}

/**
 * The file's own category if PencePlot has one by that name for this type,
 * otherwise a suggestion from the local rules, otherwise Other.
 */
function categoryFor(
  fileCategory: string,
  type: 'income' | 'expense',
  description: string,
  merchant: string,
): string {
  const named = fileCategory === '' ? undefined : findCategory(fileCategory, type);
  if (named?.type === type) return named.id;
  const suggested = suggestCategory({
    type,
    description,
    ...(merchant === '' ? {} : { merchant }),
  });
  return suggested ?? (type === 'income' ? 'other_income' : 'other_expense');
}

/** A category's display name, for the preview. */
export function categoryLabel(id: string): string {
  return getCategory(id)?.label ?? id;
}
