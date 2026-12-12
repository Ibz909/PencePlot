import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight, Copy, Gauge, Store, TrendingUp } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { FALLBACK_REASONS } from '../../constants/aiFallbackReasons';
import type { AiClient } from '../../services/api/aiClient';
import type { InsightExplanation } from '../../shared/finance/insightExplanation';
import type { WorthALookItem } from '../../shared/finance/insights';
import type { IsoDate } from '../../utils/dates';
import { insightLink, insightText } from './insightText';
import { useAiExplanation } from './useAiExplanation';

/** The demo AI, when there is one: only the demo's items are sent to it. */
export interface ExplainWithAi {
  client: AiClient;
  today: IsoDate;
}

interface WorthALookProps {
  items: readonly WorthALookItem[];
  onDismiss: (item: WorthALookItem) => void;
  /** Why an item stands out, worked out in the browser. */
  explain: (item: WorthALookItem) => InsightExplanation;
  ai?: ExplainWithAi | null;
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
export function WorthALook({ items, onDismiss, explain, ai = null }: WorthALookProps) {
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
              explain={explain}
              ai={ai}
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

function InsightRow({
  item,
  explain,
  ai,
  onDismiss,
}: {
  item: WorthALookItem;
  explain: (item: WorthALookItem) => InsightExplanation;
  ai: ExplainWithAi | null;
  onDismiss: () => void;
}) {
  const { title, detail } = insightText(item);
  const { Icon, attention } = iconFor(item);
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 py-3 sm:flex sm:flex-wrap sm:items-center">
      <Icon
        aria-hidden="true"
        className={`mt-0.5 size-5 shrink-0 sm:mt-0 ${attention ? 'text-warning' : 'text-muted-foreground'}`}
      />
      <div className="min-w-0 flex-1 tabular-nums">
        <p className="font-medium break-words">{title}</p>
        <p className="text-sm break-words text-muted-foreground">{detail}</p>
      </div>
      <div className="col-span-full flex items-center justify-end gap-1 sm:shrink-0">
        <Button
          variant="ghost"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`Why? ${title}`}
          onClick={() => {
            setOpen((current) => !current);
          }}
        >
          Why?
        </Button>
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
      <div id={panelId} hidden={!open} className="col-span-full sm:basis-full">
        {open && <WhyPanel item={item} explain={explain} ai={ai} />}
      </div>
    </li>
  );
}

/** What an item was compared with, and why it stands out: the browser's words, or the demo AI's. */
function WhyPanel({
  item,
  explain,
  ai,
}: {
  item: WorthALookItem;
  explain: (item: WorthALookItem) => InsightExplanation;
  ai: ExplainWithAi | null;
}) {
  const explanation = useMemo(() => explain(item), [explain, item]);
  const { title, rows } = explanation.comparedWith;

  return (
    <div className="pb-1 pl-8 text-sm sm:pt-1">
      {ai ? (
        <AiWords ai={ai} item={item} localSentences={explanation.sentences} />
      ) : (
        <p className="max-w-prose leading-relaxed text-pretty">{explanation.sentences.join(' ')}</p>
      )}
      <h3 className="mt-4 text-xs font-medium text-muted-foreground">{title}</h3>
      <dl className="mt-1 max-w-sm divide-y divide-border border-y border-border tabular-nums">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-4 py-1.5">
            <dt className="min-w-0 break-words">{row.label}</dt>
            <dd className="shrink-0">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AiWords({
  ai,
  item,
  localSentences,
}: {
  ai: ExplainWithAi;
  item: WorthALookItem;
  localSentences: readonly string[];
}) {
  const state = useAiExplanation(ai.client, ai.today, item.filters.month, item.id);
  return (
    <div aria-live="polite" aria-busy={state.status === 'loading'}>
      {state.status === 'loading' && (
        <p className="text-muted-foreground">Writing an explanation…</p>
      )}
      {state.status === 'done' && (
        <>
          <p className="max-w-prose leading-relaxed text-pretty">
            {state.explanation.sentences.join(' ')}
          </p>
          <p className="mt-2 max-w-prose text-xs text-muted-foreground">
            {state.explanation.notice} Based on the original demo data.
            {state.explanation.source === 'fallback' &&
              state.explanation.fallbackReason &&
              FALLBACK_REASONS[state.explanation.fallbackReason] &&
              ` AI wasn’t used because ${FALLBACK_REASONS[state.explanation.fallbackReason]}.`}
          </p>
        </>
      )}
      {state.status === 'failed' && (
        <>
          <p className="max-w-prose leading-relaxed text-pretty">{localSentences.join(' ')}</p>
          <p className="mt-2 max-w-prose text-xs text-muted-foreground">
            {state.message} This explanation was worked out in the browser instead.
          </p>
        </>
      )}
    </div>
  );
}
