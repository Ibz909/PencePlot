import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useAppDispatch, useClock } from '../../hooks/useAppData';
import { useBankSession, useEndBankConnection } from '../../hooks/useBankClient';
import { useDemoModeActions } from '../../hooks/useDemoModeActions';
import { useToast } from '../../hooks/useToast';
import { generateDemoData } from '../../shared/demo/demoData';
import { nowIsoDateTime, todayIsoDate } from '../../utils/dates';
import { SettingRow, SettingsSection } from './SettingsLayout';

export function DemoModeSettings() {
  const { demoOn, turnOnDemo, turnOffDemo } = useDemoModeActions();
  const dispatch = useAppDispatch();
  const clock = useClock();
  const { showToast } = useToast();
  const endBankConnection = useEndBankConnection();
  const { session: bankSession } = useBankSession();
  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <>
      <SettingsSection id="demo-mode" title="Demo mode" icon={FlaskConical}>
        <SettingRow
          title={demoOn ? 'Demo mode is on' : 'Demo mode is off'}
          description="Explore PencePlot with about six months of fictional transactions, budgets, recurring items and savings goals. The demo is stored separately: nothing you do in it touches your own data, and switching back shows your records exactly as you left them."
        >
          <Button
            variant="secondary"
            data-restore-focus="demo-mode-setting"
            onClick={demoOn ? turnOffDemo : turnOnDemo}
          >
            {demoOn ? 'Switch to my data' : 'Turn on demo mode'}
          </Button>
        </SettingRow>
        {demoOn && (
          <SettingRow
            title="Reset demo data"
            description="Replace the demo with a fresh set of fictional data, undoing anything you’ve changed in it."
          >
            <Button
              variant="secondary"
              onClick={() => {
                setConfirmingReset(true);
              }}
            >
              Reset demo data
            </Button>
          </SettingRow>
        )}
      </SettingsSection>
      <ConfirmDialog
        open={confirmingReset}
        title="Reset demo data?"
        description={`Your changes to the demo are replaced with fresh fictional data${
          bankSession ? ', and the simulated bank is disconnected' : ''
        }. Your own data is not affected.`}
        confirmLabel="Reset demo data"
        onCancel={() => {
          setConfirmingReset(false);
        }}
        onConfirm={() => {
          const date = clock();
          // Only reachable in demo mode, so this replaces the demo data alone.
          // The fresh demo starts unconnected, like the first time.
          endBankConnection();
          dispatch({
            type: 'dataRestored',
            data: generateDemoData(date),
            today: todayIsoDate(date),
            now: nowIsoDateTime(date),
          });
          setConfirmingReset(false);
          showToast('Demo data reset');
        }}
      />
    </>
  );
}
