import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import type { DismissedInsights } from './dismissedInsightsContext';
import { DismissedInsightsContext } from './dismissedInsightsContext';

/**
 * Which "Worth a look" items were dismissed. Kept in memory only, so they
 * stay hidden while the app is open and come back after a reload. Nothing
 * is stored. The shell remounts on a mode switch, which clears them too.
 */
export function DismissedInsightsProvider({ children }: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const value = useMemo<DismissedInsights>(
    () => ({
      isDismissed: (id) => dismissed.has(id),
      dismiss: (id) => {
        setDismissed((current) => new Set([...current, id]));
      },
    }),
    [dismissed],
  );
  return <DismissedInsightsContext value={value}>{children}</DismissedInsightsContext>;
}
