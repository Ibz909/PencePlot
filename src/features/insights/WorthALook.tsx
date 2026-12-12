import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight, Copy, Gauge, Store, TrendingUp } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import type { WorthALookItem } from '../../shared/finance/insights';
import { insightLink, insightText } from './insightText';

interface WorthALookProps {
  items: readonly WorthALookItem[];
  onDismiss: (item: WorthALookItem) => void;
}

function iconFor(item: WorthALookItem): { Icon: LucideIcon; attention: boolean } {
  switch (item.kind) {
    case 'unusual':
      switch (item.reason.kind) {
        case 'possible-duplicate':
          return { Icon: Copy, attention: true };
        case 'new-payee':
          return { Icon: Store, attention: false };
        default:
          return { Icon: TrendingUp, attention: false };
      }
    case 'pace':
      return { Icon: Gauge, attention: false };
    case 'change':
      return {
        Icon: item.change.changePence > 0 ? ArrowUpRight : ArrowDownRight,
        attention: false,
      };
  }
}

/**
 * Up to three things about the month that stand out against your own
 * history, worked out in this browser. Each links to the transactions
 * behind it. The page leaves it out when nothing stood out to begin with.
 */
export function WorthALook({ items, onDismiss }: WorthALookProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // After a dismissal, the row that takes its place gets focus.
  const focusIndex = useRef<number | null>(null);

  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const links = listRef.current?.querySelectorAll<HTMLAnchorElement>('a') ?? [];
    const target = links[Math.min(index, links.length - 1)];
    (target ?? headingRef.current)?.focus();
  }, [items]);

  return (
    <section aria-labelledby="worth-a-look-heading">
      <h2
        id="worth-a-look-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none"
      >
        Worth a look
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        What stands out against your usual spending, worked out in this browser.
      </p>
      {items.length > 0 ? (
        <ul ref={listRef} className="mt-3 divide-y divide-border border-y border-border">
          {items.map((item, index) => (
            <InsightRow
              key={item.id}
              item={item}
              onDismiss={() => {
                focusIndex.current = index;
                onDismiss(item);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
          Nothing else stands out.
        </p>
      )}
    </section>
  );
}

function InsightRow({ item, onDismiss }: { item: WorthALookItem; onDismiss: () => void }) {
  const { title, detail } = insightText(item);
  const { Icon, attention } = iconFor(item);

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-3 sm:flex sm:items-center">
      <Icon
        aria-hidden="true"
        className={`mt-0.5 size-5 shrink-0 sm:mt-0 ${attention ? 'text-warning' : 'text-muted-foreground'}`}
      />
      <div className="min-w-0 flex-1 tabular-nums">
        <p className="font-medium break-words">{title}</p>
        <p className="text-sm break-words text-muted-foreground">{detail}</p>
      </div>
      <div className="col-span-full flex items-center justify-end gap-2 sm:shrink-0">
        <Link
          to={insightLink(item.filters)}
          aria-label={`See transactions: ${title}`}
          className="inline-flex h-9 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-accent hover:underline"
        >
          See transactions
        </Link>
        <Button variant="ghost" onClick={onDismiss} aria-label={`Dismiss: ${title}`}>
          Dismiss
        </Button>
      </div>
    </li>
  );
}
