import { useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { CONTROL_CLASS, fieldA11yProps } from '../../components/ui/formControl';
import { FormField } from '../../components/ui/FormField';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { formatDisplayDate } from '../../utils/dates';
import { formatSignedPence, parsePoundsToPence } from '../../utils/money';
import type { ColumnMapping, DateFormat } from './columnMapping';
import {
  applyMapping,
  categoryLabel,
  DATE_FORMAT_LABELS,
  DATE_FORMATS,
  detectDateFormat,
  isComplete,
} from './columnMapping';
import type { CsvFile } from './importPlan';

const PREVIEW_ROWS = 3;
const NONE = '';

/**
 * Asks which column of a file holds what, with a live preview of the first
 * rows as PencePlot will read them. Nothing is imported from here: the
 * next step is the usual check of every row.
 */
export function MappingStep({
  file,
  initial,
  onCancel,
  onContinue,
}: {
  file: CsvFile;
  initial: ColumnMapping;
  onCancel: () => void;
  onContinue: (mapping: ColumnMapping) => void;
}) {
  const id = useId();
  const [mapping, setMapping] = useState(initial);
  const update = (changes: Partial<ColumnMapping>) => {
    setMapping((current) => ({ ...current, ...changes }));
  };
  const complete = isComplete(mapping);
  const { amount } = mapping;

  /** A sample value helps tell apart columns with similar names. */
  const columnOptions = file.headers.map((header, index) => {
    const name = header.trim() === '' ? `Column ${String(index + 1)}` : header.trim();
    const sample = file.rows.find((row) => (row[index] ?? '').trim() !== '')?.[index]?.trim();
    return { value: String(index), label: sample ? `${name} (e.g. ${clip(sample)})` : name };
  });

  const columnSelect = (
    field: string,
    label: string,
    value: number | null,
    onChange: (index: number | null) => void,
    {
      optional = false,
      hint,
      first = false,
    }: { optional?: boolean; hint?: string; first?: boolean } = {},
  ) => {
    const controlId = `${id}-${field}`;
    return (
      <FormField id={controlId} label={label} optional={optional} {...(hint ? { hint } : {})}>
        <select
          className={CONTROL_CLASS}
          {...fieldA11yProps(controlId, undefined, hint)}
          {...(first ? { 'data-autofocus': true } : {})}
          value={value === null ? NONE : String(value)}
          onChange={(event) => {
            onChange(event.target.value === NONE ? null : Number(event.target.value));
          }}
        >
          <option value={NONE}>{optional ? 'Not in this file' : 'Choose a column'}</option>
          {columnOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </FormField>
    );
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (complete) onContinue(mapping);
      }}
    >
      <p className="text-sm text-muted-foreground">
        This file doesn’t use PencePlot’s column names, so say which column holds what. Columns you
        don’t choose, such as a balance, are ignored. Nothing is imported until you confirm.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {columnSelect(
          'date',
          'Date',
          mapping.date,
          (index) => {
            update({
              date: index,
              ...(index === null
                ? {}
                : { dateFormat: detectDateFormat(file.rows.map((row) => row[index] ?? '')) }),
            });
          },
          { first: true },
        )}
        <FormField id={`${id}-date-format`} label="Date format">
          <select
            className={CONTROL_CLASS}
            {...fieldA11yProps(`${id}-date-format`)}
            value={mapping.dateFormat}
            onChange={(event) => {
              update({ dateFormat: event.target.value as DateFormat });
            }}
          >
            {DATE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {DATE_FORMAT_LABELS[format]}
              </option>
            ))}
          </select>
        </FormField>

        <div className="sm:col-span-2">
          <SegmentedControl
            legend="How the file shows amounts"
            name={`${id}-amount-style`}
            variant="field"
            value={amount.style}
            options={[
              { value: 'signed', label: 'One column', srLabel: 'One amount column' },
              { value: 'split', label: 'In and out', srLabel: 'Money in and out columns' },
            ]}
            onChange={(style) => {
              update({
                amount:
                  style === 'signed'
                    ? { style, column: null, outIsPositive: false }
                    : { style, inColumn: null, outColumn: null },
              });
            }}
          />
        </div>

        {amount.style === 'signed' ? (
          <>
            {columnSelect('amount', 'Amount', amount.column, (column) => {
              update({ amount: { ...amount, column } });
            })}
            <label className="flex items-center gap-2.5 self-end pb-2.5 text-sm sm:pb-2">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-accent"
                checked={amount.outIsPositive}
                onChange={(event) => {
                  update({ amount: { ...amount, outIsPositive: event.target.checked } });
                }}
              />
              Money out is positive in this file
            </label>
          </>
        ) : (
          <>
            {columnSelect('in', 'Money in', amount.inColumn, (inColumn) => {
              update({ amount: { ...amount, inColumn } });
            })}
            {columnSelect('out', 'Money out', amount.outColumn, (outColumn) => {
              update({ amount: { ...amount, outColumn } });
            })}
          </>
        )}

        {columnSelect('description', 'Description', mapping.description, (description) => {
          update({ description });
        })}
        {columnSelect(
          'merchant',
          'Merchant',
          mapping.merchant,
          (merchant) => {
            update({ merchant });
          },
          { optional: true },
        )}
        {columnSelect(
          'category',
          'Category',
          mapping.category,
          (category) => {
            update({ category });
          },
          {
            optional: true,
            hint: 'Used when it matches a PencePlot category; otherwise one is suggested.',
          },
        )}
        {columnSelect(
          'notes',
          'Notes',
          mapping.notes,
          (notes) => {
            update({ notes });
          },
          { optional: true },
        )}
      </div>

      <section aria-labelledby={`${id}-preview`} className="mt-6">
        <h3 id={`${id}-preview`} className="text-sm font-medium">
          How the first rows will read
        </h3>
        {complete ? (
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border text-sm">
            {file.rows.slice(0, PREVIEW_ROWS).map((cells, index) => (
              <PreviewRow key={index} rowNumber={index + 2} cells={cells} mapping={mapping} />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Choose the date, amount and description columns to see a preview.
          </p>
        )}
      </section>

      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!complete}>
          Check rows
        </Button>
      </div>
    </form>
  );
}

function PreviewRow({
  rowNumber,
  cells,
  mapping,
}: {
  rowNumber: number;
  cells: readonly string[];
  mapping: ColumnMapping;
}) {
  const result = applyMapping(cells, mapping);
  if (!result.ok) {
    return (
      <li className="px-3 py-2">
        <p className="font-medium">Row {rowNumber}</p>
        <p className="text-negative">{result.errors.join(' ')}</p>
      </li>
    );
  }
  const { row } = result;
  const parsed = parsePoundsToPence(row.amount ?? '');
  const pence = parsed.ok ? parsed.pence : 0;
  return (
    <li className="flex items-baseline justify-between gap-4 px-3 py-2">
      <div className="min-w-0">
        <p className="break-words">{row.description === '' ? 'No description' : row.description}</p>
        <p className="text-xs text-muted-foreground">
          {formatDisplayDate(row.date ?? '')} · {categoryLabel(row.category ?? '')}
        </p>
      </div>
      <p
        className={`shrink-0 font-medium tabular-nums ${row.type === 'income' ? 'text-positive' : ''}`}
      >
        {formatSignedPence(pence, row.type === 'income' ? 'in' : 'out')}
      </p>
    </li>
  );
}

function clip(text: string, max = 24): string {
  return text.length > max ? `“${text.slice(0, max - 1)}…”` : `“${text}”`;
}
