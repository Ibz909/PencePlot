import { useMemo } from 'react';
import { useEndBankConnection } from './useBankClient';
import { useDataMode } from './useDataMode';
import { useToast } from './useToast';

/** Switches between your own data and the demo, with a confirming message. */
export function useDemoModeActions() {
  const { mode, setMode } = useDataMode();
  const { showToast } = useToast();
  const endBankConnection = useEndBankConnection();

  return useMemo(
    () => ({
      demoOn: mode === 'demo',
      turnOnDemo: () => {
        setMode('demo');
        showToast('Demo mode on: showing fictional data');
      },
      turnOffDemo: () => {
        // The bank connection belongs to the demo: it ends when the demo does.
        endBankConnection();
        setMode('personal');
        showToast('Showing your own data');
      },
    }),
    [mode, setMode, showToast, endBankConnection],
  );
}
