import type { Transaction, TransactionDraft } from '../../models/transaction';
import { parseCsv } from '../../services/csv/parseCsv';
import type { ColumnMapping } from './columnMapping';
import { applyMapping } from './columnMapping';
import type { CsvRow } from './transactionCsv';
import { CSV_COLUMNS, duplicateKey, REQUIRED_COLUMNS, validateCsvRow } from './transactionCsv';

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 1024 * 1024;

export interface RowProblem {
  /** Row number as a spreadsheet shows it: the header is row 1. */
  row: number;
  errors: string[];
}

export interface ImportPlan {
  /** Valid, new rows, in file order. */
  ready: TransactionDraft[];
  /** Row numbers skipped because the same transaction already exists (or appears earlier). */
  duplicateRows: number[];
  problems: RowProblem[];
}

export type PlanResult = { ok: true; plan: ImportPlan } | { ok: false; error: string };

function listWords(words: readonly string[]): string {
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`
    : (words[0] ?? '');
}

/** A file's header row and data rows, once it has passed the size checks. */
export interface CsvFile {
  headers: string[];
  rows: string[][];
}

/** Whether a header row names PencePlot's own required columns, so no matching is needed. */
export function isPencePlotLayout(headers: readonly string[]): boolean {
  const columns = headers.map((h) => h.trim().toLowerCase());
  return REQUIRED_COLUMNS.every((c) => columns.includes(c.toLowerCase()));
}

/** Parses a file and checks it has a header, some rows and not too many. */
export function readCsvFile(
  text: string,
): { ok: true; file: CsvFile } | { ok: false; error: string } {
  const parsed = parseCsv(text);
  if (!parsed.ok) return parsed;
  const [header, ...rows] = parsed.rows;
  if (!header) return { ok: false, error: 'The file is empty.' };
  const tooMany = checkRowCount(rows.length);
  if (tooMany) return { ok: false, error: tooMany };
  return { ok: true, file: { headers: header, rows } };
}

function checkRowCount(count: number): string | null {
  if (count === 0) return 'The file has no transactions to import.';
  if (count > MAX_IMPORT_ROWS) {
    return `The file has ${count.toLocaleString('en-GB')} rows. Import at most ${MAX_IMPORT_ROWS.toLocaleString('en-GB')} at a time.`;
  }
  return null;
}

/**
 * Reads CSV text and sorts every row into ready, duplicate or problem,
 * without changing any data. The user sees this plan and confirms it
 * before anything is saved.
 *
 * Without a mapping the file must use PencePlot's own columns. With one
 * (for a bank's file, say), each row is first turned into PencePlot's row
 * shape; either way every row then meets the same checks as the form.
 */
export function planImport(
  text: string,
  existing: readonly Transaction[],
  mapping?: ColumnMapping,
): PlanResult {
  const parsed = parseCsv(text);
  if (!parsed.ok) return parsed;

  const [header, ...dataRows] = parsed.rows;
  if (!header) return { ok: false, error: 'The file is empty.' };

  const columns = header.map((h) => h.trim().toLowerCase());
  const missing = mapping ? [] : REQUIRED_COLUMNS.filter((c) => !columns.includes(c.toLowerCase()));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `The file is missing ${missing.length === 1 ? 'the column' : 'these columns'}: ${listWords(missing)}. The first row must name the columns ${listWords(REQUIRED_COLUMNS)}. ${listWords(CSV_COLUMNS.filter((c) => !(REQUIRED_COLUMNS as readonly string[]).includes(c)))} are optional.`,
    };
  }
  const countProblem = checkRowCount(dataRows.length);
  if (countProblem) return { ok: false, error: countProblem };

  const seen = new Set(existing.map(duplicateKey));
  const plan: ImportPlan = { ready: [], duplicateRows: [], problems: [] };

  dataRows.forEach((cells, index) => {
    const rowNumber = index + 2;
    if (cells.length > columns.length) {
      plan.problems.push({
        row: rowNumber,
        errors: [
          `This row has ${String(cells.length)} values but there are only ${String(columns.length)} columns. Check for an unquoted comma.`,
        ],
      });
      return;
    }
    let row: CsvRow;
    if (mapping) {
      const mapped = applyMapping(cells, mapping);
      if (!mapped.ok) {
        plan.problems.push({ row: rowNumber, errors: mapped.errors });
        return;
      }
      row = mapped.row;
    } else {
      // Missing trailing cells (often an empty Notes) are treated as blank.
      row = Object.fromEntries(columns.map((name, i) => [name, cells[i] ?? '']));
    }
    const result = validateCsvRow(row);
    if (!result.ok) {
      plan.problems.push({ row: rowNumber, errors: result.errors });
      return;
    }
    const key = duplicateKey(result.draft);
    if (seen.has(key)) {
      plan.duplicateRows.push(rowNumber);
      return;
    }
    seen.add(key);
    plan.ready.push(result.draft);
  });

  return { ok: true, plan };
}
