import { RotateCw, Send, X } from 'lucide-react';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { CONTROL_CLASS } from '../../components/ui/formControl';
import { FALLBACK_REASONS } from '../../constants/aiFallbackReasons';
import type { AiClient } from '../../services/api/aiClient';
import { AiRequestError } from '../../services/api/aiClient';
import type { AskAnswer, LookupResult } from '../../shared/api/contracts';
import { ASK_QUESTION_MAX_LENGTH } from '../../shared/api/contracts';
import type { Turn } from './conversation';
import { ASK_PANEL_ID, COUNTER_FROM, historyFrom, SUGGESTED_QUESTIONS } from './conversation';

interface AskPanelProps {
  client: AiClient;
  /** Questions to offer before the first one is asked. */
  suggestions?: readonly string[];
  open: boolean;
  onClose: () => void;
}

/**
 * Questions about the demo, answered by the API from read-only lookups on
 * its own copy of the fictional data. The conversation lives only in
 * memory: it survives closing the panel and changing page, and is gone on
 * reload or when switching to your own data (the app shell remounts).
 */
export function AskPanel({
  client,
  open,
  onClose,
  suggestions = SUGGESTED_QUESTIONS,
}: AskPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const titleId = useId();
  const noticeId = useId();
  const inputHintId = useId();
  const pending = turns.some((t) => t.status === 'pending');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      inputRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Leaving demo mode unmounts the panel: stop waiting for an answer nobody will see.
  useEffect(() => () => request.current?.abort(), []);

  // Keep the newest turn in view.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns]);

  async function send(question: string, earlier: readonly Turn[], replaceId?: number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const id = replaceId ?? nextId.current++;
    const pendingTurn: Turn = { id, question, status: 'pending' };
    setTurns([...earlier, pendingTurn]);

    let settled: Turn;
    try {
      const answer = await client.ask(question, historyFrom(earlier), controller.signal);
      settled = { id, question, status: 'done', answer };
    } catch (error) {
      if (controller.signal.aborted) return;
      settled = {
        id,
        question,
        status: 'failed',
        message:
          error instanceof AiRequestError
            ? error.message
            : 'Something went wrong. Please try again.',
      };
    }
    setTurns((current) => current.map((t) => (t.id === id ? settled : t)));
  }

  function submit(event?: SyntheticEvent) {
    event?.preventDefault();
    if (pending) return;
    const question = draft.trim();
    if (!question) {
      setHint('Type a question first.');
      return;
    }
    setHint(null);
    setDraft('');
    void send(question, turns);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter asks; Shift+Enter starts a new line. Never mid-composition (IME).
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function clear() {
    request.current?.abort();
    setTurns([]);
    setHint(null);
    inputRef.current?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      id={ASK_PANEL_ID}
      aria-labelledby={titleId}
      aria-describedby={noticeId}
      // Fires for Escape and for dialog.close(), so state never drifts.
      onClose={onClose}
      // A click whose target is the <dialog> itself landed on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-none border-l border-border bg-surface p-0 text-foreground shadow-xl transition-transform duration-200 ease-out backdrop:bg-black/40 starting:open:translate-x-full sm:w-[28rem]"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start gap-2 border-b border-border py-3 pr-2 pl-5">
          <div className="min-w-0 grow pt-1.5">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">
              Ask about the demo
            </h2>
            <p id={noticeId} className="mt-1 text-sm text-pretty text-muted-foreground">
              Answers use the original fictional demo data, not changes you’ve made. Not financial
              advice.
            </p>
          </div>
          {turns.length > 0 && (
            <Button variant="ghost" className="shrink-0 px-3" onClick={clear}>
              Clear
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Close"
            onClick={onClose}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>
        </div>

        <div
          ref={logRef}
          role="log"
          aria-label="Conversation"
          aria-busy={pending}
          className="flex-1 overflow-y-auto overscroll-contain px-5 py-5"
        >
          {turns.length === 0 ? (
            <Suggestions
              questions={suggestions}
              onPick={(question) => {
                void send(question, turns);
              }}
            />
          ) : (
            <ol className="space-y-8">
              {turns.map((turn, index) => (
                <li key={turn.id}>
                  <TurnView
                    turn={turn}
                    // Only the latest question can be asked again, so later turns never vanish.
                    onRetry={
                      index === turns.length - 1
                        ? () => {
                            void send(turn.question, turns.slice(0, index), turn.id);
                          }
                        : undefined
                    }
                  />
                </li>
              ))}
            </ol>
          )}
        </div>

        <form onSubmit={submit} className="border-t border-border px-5 pt-3 pb-4">
          <label htmlFor={`${ASK_PANEL_ID}-question`} className="text-sm font-medium">
            Your question
          </label>
          <div className="mt-1.5 flex items-end gap-2">
            <textarea
              ref={inputRef}
              id={`${ASK_PANEL_ID}-question`}
              rows={2}
              value={draft}
              maxLength={ASK_QUESTION_MAX_LENGTH}
              aria-describedby={inputHintId}
              aria-invalid={hint !== null}
              onChange={(event) => {
                setDraft(event.target.value);
                if (hint) setHint(null);
              }}
              onKeyDown={onKeyDown}
              className={`${CONTROL_CLASS} min-h-11 resize-none leading-snug`}
              placeholder="How much did I spend on food in October?"
            />
            <Button type="submit" disabled={pending} className="shrink-0 px-3 sm:px-4">
              <Send aria-hidden="true" className="size-4" />
              <span className="sr-only sm:not-sr-only">Send</span>
            </Button>
          </div>
          <div id={inputHintId} className="mt-1.5 flex justify-between gap-3 text-xs">
            {hint ? (
              <p className="text-negative">{hint}</p>
            ) : (
              <p className="text-muted-foreground">
                Don’t type real personal details. Enter sends; Shift+Enter adds a line.
              </p>
            )}
            {draft.length >= COUNTER_FROM && (
              <p className="shrink-0 text-muted-foreground tabular-nums">
                {draft.length}/{ASK_QUESTION_MAX_LENGTH}
              </p>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}

function Suggestions({
  questions,
  onPick,
}: {
  questions: readonly string[];
  onPick: (question: string) => void;
}) {
  return (
    <div>
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        Ask about the demo’s spending, budgets, recurring payments or savings goals. The app looks
        the figures up; AI puts them into words.
      </p>
      <h3 className="mt-6 text-sm font-medium">Try one of these</h3>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {questions.map((question) => (
          <li key={question}>
            <button
              type="button"
              onClick={() => {
                onPick(question);
              }}
              className="w-full px-1 py-2.5 text-left text-sm text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-offset-[-2px]"
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TurnView({ turn, onRetry }: { turn: Turn; onRetry: (() => void) | undefined }) {
  return (
    <article aria-label={turn.question}>
      <p className="ml-auto w-fit max-w-[85%] rounded-md bg-muted px-3 py-2 text-sm text-pretty">
        <span className="sr-only">You asked: </span>
        {turn.question}
      </p>
      <div className="mt-3">
        {turn.status === 'pending' && (
          <p className="text-sm text-muted-foreground">Looking it up…</p>
        )}
        {turn.status === 'failed' && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm text-negative">{turn.message}</p>
            {onRetry && (
              <Button variant="secondary" onClick={onRetry}>
                <RotateCw aria-hidden="true" className="size-4" />
                Try again
              </Button>
            )}
          </div>
        )}
        {turn.status === 'done' && <AnswerView answer={turn.answer} />}
      </div>
    </article>
  );
}

function AnswerView({ answer }: { answer: AskAnswer }) {
  const reason =
    answer.kind === 'answer' && answer.source === 'fallback' && answer.fallbackReason
      ? FALLBACK_REASONS[answer.fallbackReason]
      : undefined;
  // Refusals and questions back written by the app need no AI label.
  const labelled = answer.kind === 'answer' || answer.source === 'ai';
  return (
    <>
      <p
        className={`max-w-prose text-base leading-relaxed text-pretty ${answer.kind === 'answer' ? '' : 'text-muted-foreground'}`}
      >
        {answer.sentences.join(' ')}
      </p>
      {answer.lookups.map((lookup, index) => (
        <FiguresTable key={`${lookup.tool}-${String(index)}`} lookup={lookup} />
      ))}
      {labelled && (
        <p className="mt-3 text-xs text-muted-foreground">
          {answer.notice}
          {reason && ` AI wasn’t used because ${reason}.`}
        </p>
      )}
    </>
  );
}

function FiguresTable({ lookup }: { lookup: LookupResult }) {
  return (
    <table className="mt-4 w-full border-collapse text-sm">
      <caption className="pb-1.5 text-left text-xs font-medium text-muted-foreground">
        {lookup.title}
      </caption>
      <tbody>
        {lookup.rows.map((row, index) => (
          <tr key={`${String(index)}-${row.label}`} className="border-t border-border">
            <th scope="row" className="py-1.5 pr-4 text-left align-top font-normal">
              {row.label}
            </th>
            <td className="py-1.5 text-right align-top tabular-nums">
              {/* "£74.50 of £300.00" and "(24%, on track)" each stay whole, wrapping between
                  them; longer phrases ("by 1 Mar 2027, …") wrap normally. */}
              {row.value.split(/ (?=\()|(?<=\),) /).map((part, index) => (
                <Fragment key={`${String(index)}-${part}`}>
                  {/* The space stays outside the spans, so the line can break there. */}
                  {index > 0 && ' '}
                  <span className={part.length <= 24 ? 'whitespace-nowrap' : undefined}>
                    {part}
                  </span>
                </Fragment>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
