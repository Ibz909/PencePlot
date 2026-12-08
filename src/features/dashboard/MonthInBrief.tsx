import { RotateCw, TextQuote } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import type { DemoInsights } from '../../shared/api/contracts';
import type { IsoDate, MonthKey } from '../../utils/dates';
import { formatMonthLabel } from '../../utils/dates';
import { FALLBACK_REASONS } from '../../constants/aiFallbackReasons';

interface MonthInBriefProps {
  client: AiClient;
  month: MonthKey;
  /** The server regenerates the demo each day, so answers are kept per day. */
  today: IsoDate;
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; insights: DemoInsights }
  | { status: 'failed'; message: string };

/** Answers already fetched, per client: revisiting a month costs nothing. */
const answers = new WeakMap<AiClient, Map<string, DemoInsights>>();

function cacheFor(client: AiClient): Map<string, DemoInsights> {
  let cache = answers.get(client);
  if (!cache) {
    cache = new Map();
    answers.set(client, cache);
  }
  return cache;
}

/**
 * A few plain sentences about a demo month, written on request. Demo mode
 * only: the server writes them from its own copy of the fictional data,
 * using only figures the finance engine calculated.
 */
export function MonthInBrief({ client, month, today }: MonthInBriefProps) {
  const key = `${today}:${month}`;
  const cached = cacheFor(client).get(key);
  const [state, setState] = useState<State>({ status: 'idle' });
  const [stateKey, setStateKey] = useState(key);
  const request = useRef<AbortController | null>(null);

  // A different month starts again (from the cache if it was asked before).
  if (stateKey !== key) {
    setStateKey(key);
    setState({ status: 'idle' });
  }
  useEffect(() => () => request.current?.abort(), [key]);

  const shown: State =
    state.status === 'idle' && cached ? { status: 'done', insights: cached } : state;
  const label = formatMonthLabel(month);

  async function summarise() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState({ status: 'loading' });
    try {
      const insights = await client.insights(month, controller.signal);
      cacheFor(client).set(key, insights);
      setState({ status: 'done', insights });
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({
        status: 'failed',
        message:
          error instanceof AiRequestError
            ? error.message
            : 'Something went wrong. Please try again.',
      });
    }
  }

  return (
    <section aria-labelledby="month-brief-heading" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="month-brief-heading" className="text-lg font-semibold">
          {label} in brief
        </h2>
        {shown.status !== 'done' && (
          <Button
            variant="secondary"
            onClick={() => void summarise()}
            disabled={shown.status === 'loading'}
          >
            {shown.status === 'failed' ? (
              <RotateCw aria-hidden="true" className="size-4" />
            ) : (
              <TextQuote aria-hidden="true" className="size-4" />
            )}
            {shown.status === 'loading'
              ? 'Writing…'
              : shown.status === 'failed'
                ? 'Try again'
                : 'Write a summary'}
          </Button>
        )}
      </div>

      <div
        className="mt-3 border-t border-border pt-4"
        aria-live="polite"
        aria-busy={shown.status === 'loading'}
      >
        {shown.status === 'idle' && (
          <p className="text-sm text-muted-foreground">
            A few sentences on this month of the demo, written by AI from figures the app
            calculated.
          </p>
        )}
        {shown.status === 'loading' && (
          <p className="text-sm text-muted-foreground">Writing a summary of {label}…</p>
        )}
        {shown.status === 'failed' && <p className="text-sm text-negative">{shown.message}</p>}
        {shown.status === 'done' && <Brief insights={shown.insights} />}
      </div>
    </section>
  );
}

function Brief({ insights }: { insights: DemoInsights }) {
  const reason =
    insights.source === 'fallback' && insights.fallbackReason
      ? FALLBACK_REASONS[insights.fallbackReason]
      : undefined;
  return (
    <>
      <p className="max-w-prose text-base leading-relaxed text-pretty">
        {insights.sentences.join(' ')}
      </p>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        {insights.notice} Based on the original demo data, not changes you’ve made.
        {reason && ` AI wasn’t used because ${reason}.`}
      </p>
    </>
  );
}
