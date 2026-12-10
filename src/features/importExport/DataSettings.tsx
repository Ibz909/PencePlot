import { ArchiveRestore, Database, Download, FileDown, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useAppData, useClock } from '../../hooks/useAppData';
import { useToast } from '../../hooks/useToast';
import type { RestoreMode } from '../../hooks/useBackupActions';
import { useBackupActions } from '../../hooks/useBackupActions';
import { useTransactionActions } from '../../hooks/useTransactionActions';
import type { AppData } from '../../models/appData';
import { SettingRow, SettingsSection } from '../settings/SettingsLayout';
import { nowIsoDateTime, todayIsoDate } from '../../utils/dates';
import {
  backupFileName,
  countRecords,
  createBackup,
  describeCounts,
  MAX_BACKUP_BYTES,
  parseBackup,
  totalRecords,
  withoutDemo,
} from './backup';
import type { RestoreDialogState } from './RestoreDialog';
import { RestoreDialog } from './RestoreDialog';
import { downloadTextFile, exportFileName } from './download';
import { guessMapping } from './columnMapping';
import type { ImportDialogState } from './ImportDialog';
import { ImportDialog } from './ImportDialog';
import { isPencePlotLayout, MAX_IMPORT_BYTES, planImport, readCsvFile } from './importPlan';
import { transactionsToCsv } from './transactionCsv';

/** "116 transactions, 5 budgets and 2 savings goals are stored in this browser." */
function storedSummary(counts: readonly (readonly [number, string])[]): string {
  const parts = counts
    .filter(([n]) => n > 0)
    .map(([n, noun]) => `${String(n)} ${noun}${n === 1 ? '' : 's'}`);
  if (parts.length === 0) return 'Nothing is stored in this browser yet.';
  const list =
    parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}` : parts[0];
  const total = counts.reduce((sum, [n]) => sum + n, 0);
  return `${list ?? ''} ${total === 1 ? 'is' : 'are'} stored in this browser.`;
}

/** Settings section for exporting all transactions and importing a CSV file. */
export function DataSettings() {
  const data = useAppData();
  const { transactions, budgets, recurringSchedules, savingsGoals } = data;
  const { importTransactions } = useTransactionActions();
  const { restore } = useBackupActions();
  const backupInput = useRef<HTMLInputElement>(null);
  const [restoreDialog, setRestoreDialog] = useState<RestoreDialogState>({ status: 'closed' });
  // Only your own records are backed up: demo data never is.
  const ownRecords = totalRecords(countRecords(withoutDemo(data)));

  function downloadBackup(label?: string) {
    const date = clock();
    const backup = createBackup(data, nowIsoDateTime(date), __APP_VERSION__);
    downloadTextFile(
      backupFileName(todayIsoDate(date), label),
      JSON.stringify(backup, null, 2),
      'application/json',
    );
  }

  async function handleBackupFile(file: File) {
    if (file.size > MAX_BACKUP_BYTES) {
      setRestoreDialog({
        status: 'error',
        fileName: file.name,
        error: 'The file is larger than 10 MB, far bigger than any PencePlot backup.',
      });
      return;
    }
    const result = parseBackup(await file.text());
    setRestoreDialog(
      result.ok
        ? {
            status: 'preview',
            fileName: file.name,
            data: result.data,
            exportedAt: result.exportedAt,
            skippedRecords: result.skippedRecords,
            problem: result.problem,
          }
        : { status: 'error', fileName: file.name, error: result.error },
    );
  }

  function confirmRestore(incoming: AppData, mode: RestoreMode) {
    // Keep a copy of what's about to be replaced, so nothing is lost by accident.
    if (mode === 'replace' && ownRecords > 0) downloadBackup('before-restore');
    const result = restore(incoming, mode);
    setRestoreDialog({ status: 'closed' });
    if (mode === 'replace') {
      showToast('Your data was replaced from the backup');
      return;
    }
    const added = result.added ? describeCounts(result.added) : 'nothing';
    showToast(
      added === 'nothing'
        ? 'Nothing added: you already have everything in this backup'
        : `Added ${added}${result.skipped > 0 ? `; skipped ${String(result.skipped)} you already had` : ''}`,
    );
  }
  const { showToast } = useToast();
  const clock = useClock();
  const fileInput = useRef<HTMLInputElement>(null);
  const [dialog, setDialog] = useState<ImportDialogState>({ status: 'closed' });

  async function handleFile(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      setDialog({
        status: 'error',
        fileName: file.name,
        error: 'The file is larger than 1 MB. Split it into smaller files and import each one.',
      });
      return;
    }
    const text = await file.text();
    const read = readCsvFile(text);
    if (!read.ok) {
      setDialog({ status: 'error', fileName: file.name, error: read.error });
      return;
    }
    // Any other layout (a bank's statement, say) has its columns matched first.
    if (!isPencePlotLayout(read.file.headers)) {
      setDialog({
        status: 'mapping',
        fileName: file.name,
        text,
        file: read.file,
        mapping: guessMapping(read.file.headers, read.file.rows.slice(0, 20)),
      });
      return;
    }
    const result = planImport(text, transactions);
    setDialog(
      result.ok
        ? { status: 'preview', fileName: file.name, plan: result.plan }
        : { status: 'error', fileName: file.name, error: result.error },
    );
  }

  return (
    <>
      <SettingsSection
        id="import-export"
        title="Your data"
        icon={Database}
        description={storedSummary([
          [transactions.length, 'transaction'],
          [budgets.length, 'budget'],
          [recurringSchedules.length, 'recurring item'],
          [savingsGoals.length, 'savings goal'],
        ])}
      >
        <SettingRow
          title="Export transactions"
          description="Download every transaction as a CSV file, for a backup or a spreadsheet."
        >
          <Button
            variant="secondary"
            disabled={transactions.length === 0}
            onClick={() => {
              downloadTextFile(
                exportFileName(todayIsoDate(clock())),
                transactionsToCsv(transactions),
              );
              showToast(`Exported ${String(transactions.length)} transactions`);
            }}
          >
            <Download aria-hidden="true" className="size-4" />
            Export all transactions
          </Button>
        </SettingRow>
        <SettingRow
          title="Import transactions"
          description="Add transactions from a CSV file. You’ll see a preview before anything is added."
          detail={
            <p className="mt-1 text-xs text-muted-foreground">
              PencePlot’s own exports import directly. For other files, such as a bank statement,
              you match the columns first.
            </p>
          }
        >
          <Button
            variant="secondary"
            onClick={() => {
              fileInput.current?.click();
            }}
          >
            <Upload aria-hidden="true" className="size-4" />
            Import from CSV
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose a CSV file to import"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Reset so choosing the same file again still triggers a change.
              event.target.value = '';
              if (file) void handleFile(file);
            }}
          />
        </SettingRow>
        <SettingRow
          title="Back up everything"
          description="Save all your transactions, budgets, recurring items and savings goals to one file. Demo data isn’t included."
        >
          <Button
            variant="secondary"
            disabled={ownRecords === 0}
            onClick={() => {
              downloadBackup();
              showToast('Backup downloaded');
            }}
          >
            <FileDown aria-hidden="true" className="size-4" />
            Download backup
          </Button>
        </SettingRow>
        <SettingRow
          title="Restore from a backup"
          description="Load a PencePlot backup file. You’ll see what it contains, and choose to add to or replace your data, before anything changes."
        >
          <Button
            variant="secondary"
            onClick={() => {
              backupInput.current?.click();
            }}
          >
            <ArchiveRestore aria-hidden="true" className="size-4" />
            Restore from backup
          </Button>
          <input
            ref={backupInput}
            type="file"
            accept=".json,application/json"
            aria-label="Choose a backup file to restore"
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void handleBackupFile(file);
            }}
          />
        </SettingRow>
      </SettingsSection>
      <RestoreDialog
        state={restoreDialog}
        onCancel={() => {
          setRestoreDialog({ status: 'closed' });
        }}
        onConfirm={confirmRestore}
      />
      <ImportDialog
        state={dialog}
        onCancel={() => {
          setDialog({ status: 'closed' });
        }}
        onMapped={(from, mapping) => {
          const result = planImport(from.text, transactions, mapping);
          setDialog(
            result.ok
              ? {
                  status: 'preview',
                  fileName: from.fileName,
                  plan: result.plan,
                  back: { ...from, mapping },
                }
              : { status: 'error', fileName: from.fileName, error: result.error },
          );
        }}
        onBack={(to) => {
          setDialog(to);
        }}
        onConfirm={(plan) => {
          const result = importTransactions(plan.ready);
          setDialog({ status: 'closed' });
          showToast(
            result.ok
              ? `Imported ${String(plan.ready.length)} transaction${plan.ready.length === 1 ? '' : 's'}`
              : 'Nothing was imported because some rows were invalid',
          );
        }}
      />
    </>
  );
}
