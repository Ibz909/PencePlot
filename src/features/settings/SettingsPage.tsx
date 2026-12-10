import { Database } from 'lucide-react';
import { useDataMode } from '../../hooks/useDataMode';
import { BankSettings } from '../bank/BankSettings';
import { DataSettings } from '../importExport/DataSettings';
import { AboutSettings } from './AboutSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { DemoModeSettings } from './DemoModeSettings';
import { ResetDataSettings } from './ResetDataSettings';
import { SettingsSection } from './SettingsLayout';

export function SettingsPage() {
  const { mode } = useDataMode();
  const demo = mode === 'demo';

  return (
    // One readable column; sections are separated by space, not boxes.
    <div className="max-w-3xl space-y-10">
      <AppearanceSettings />
      {demo ? (
        // Backup, restore, import and reset act on your own data only, so a
        // restore or reset can never land on the wrong set of records.
        <SettingsSection id="import-export" title="Your data" icon={Database}>
          <p className="py-4 text-sm text-muted-foreground">
            Switch to your own data to back up, restore, import or reset it.
          </p>
        </SettingsSection>
      ) : (
        <DataSettings />
      )}
      <DemoModeSettings />
      <BankSettings />
      {!demo && <ResetDataSettings />}
      <AboutSettings />
    </div>
  );
}
