import { useEffect, useState } from 'react';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import type { DemoExplanation } from '../../shared/api/contracts';
import type { IsoDate, MonthKey } from '../../utils/dates';

export type AiExplanationState =
  | { status: 'loading' }
  | { status: 'done'; explanation: DemoExplanation }
  | { status: 'failed'; message: string };

/** Explanations already fetched, per client: reopening "Why?" costs nothing. */
const answers = new WeakMap<AiClient, Map<string, DemoExplanation>>();

function cacheFor(client: AiClient): Map<string, DemoExplanation> {
  let cache = answers.get(client);
  if (!cache) {
    cache = new Map();
    answers.set(client, cache);
  }
  return cache;
}

/**
 * The demo AI's explanation of one "Worth a look" item, asked for once when
 * "Why?" is opened. The server regenerates the demo each day, so answers are
 * kept per day. Only the month and the item's ID are sent.
 */
export function useAiExplanation(
  client: AiClient,
  today: IsoDate,
  month: MonthKey,
  itemId: string,
): AiExplanationState {
  const key = `${today}:${month}:${itemId}`;
  const cached = cacheFor(client).get(key);
  const [state, setState] = useState<AiExplanationState>(
    cached ? { status: 'done', explanation: cached } : { status: 'loading' },
  );

  useEffect(() => {
    if (cacheFor(client).has(key)) return;
    const controller = new AbortController();
    client.explain(month, itemId, controller.signal).then(
      (explanation) => {
        cacheFor(client).set(key, explanation);
        setState({ status: 'done', explanation });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: 'failed',
          message:
            error instanceof AiRequestError
              ? error.message
              : 'Something went wrong. Please try again.',
        });
      },
    );
    return () => {
      controller.abort();
    };
  }, [client, key, month, itemId]);

  return state;
}
