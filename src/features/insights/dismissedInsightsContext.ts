import { createContext, use, useState } from 'react';

export interface DismissedInsights {
  isDismissed: (id: string) => boolean;
  dismiss: (id: string) => void;
}

export const DismissedInsightsContext = createContext<DismissedInsights | null>(null);

/** Outside the provider (a page rendered on its own), dismissals last as long as the page. */
export function useDismissedInsights(): DismissedInsights {
  const shared = use(DismissedInsightsContext);
  const [own, setOwn] = useState<ReadonlySet<string>>(() => new Set());
  return (
    shared ?? {
      isDismissed: (id) => own.has(id),
      dismiss: (id) => {
        setOwn((current) => new Set([...current, id]));
      },
    }
  );
}
