import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { useAppData, useClock, useStorageStatus } from '../../hooks/useAppData';
import { useToast } from '../../hooks/useToast';
import { todayIsoDate } from '../../utils/dates';
import { downloadTextFile, exportFileName } from '../importExport/download';
import { transactionsToCsv } from '../importExport/transactionCsv';
import { ResetDataDialog } from './ResetDataDialog';
import { SettingRow, SettingsSection } from './SettingsLayout';

export function ResetDataSettings() {
  const { transactions, budgets, recurringSchedules, savingsGoals } = useAppData();
  const { resetAllData } = useStorageStatus();
  const { showToast } = useToast();
  const clock = useClock();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const hasData =
    transactions.length + budgets.length + recurringSchedules.length + savingsGoals.length > 0;

  return (
    <>
      <SettingsSection id="reset-data" title="Danger zone" icon={TriangleAlert} danger>
        <SettingRow
          title="Reset all data"
          description="Delete every transaction, budget, recurring transaction and savings goal from this browser, with any copies kept after a loading problem. The demo and your theme choice stay. This can’t be undone, so download a backup first if you might want them back."
          detail={
            !hasData && (
              <p className="mt-2 text-sm text-muted-foreground">There’s no data to reset.</p>
            )
          }
        >
          {/* Outlined here; the filled red button is the final step, in the dialog. */}
          <Button
            variant="secondary"
            className="border-negative/60 text-negative hover:bg-negative/10"
            disabled={!hasData}
            onClick={() => {
              setOpen(true);
            }}
          >
            Reset all data
          </Button>
        </SettingRow>
      </SettingsSection>
      <ResetDataDialog
        open={open}
        onCancel={() => {
          setOpen(false);
        }}
        onExport={() => {
          downloadTextFile(exportFileName(todayIsoDate(clock())), transactionsToCsv(transactions));
          showToast(`Exported ${String(transactions.length)} transactions`);
        }}
        onConfirm={() => {
          resetAllData();
          setOpen(false);
          showToast('All data deleted');
          void navigate('/');
        }}
      />
    </>
  );
}
