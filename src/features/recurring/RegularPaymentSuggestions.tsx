import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { CategoryIcon } from '../../components/ui/CategoryIcon';
import { getCategory } from '../../constants/categories';
import type { RegularPaymentSuggestion } from '../../shared/finance/regularPayments';
import { FREQUENCY_LABELS } from '../../shared/finance/schedule';
import { formatDisplayDate } from '../../utils/dates';
import { formatSignedPence } from '../../utils/money';

interface RegularPaymentSuggestionsProps {
  suggestions: readonly RegularPaymentSuggestion[];
  onAdd: (suggestion: RegularPaymentSuggestion) => void;
  onDismiss: (suggestion: RegularPaymentSuggestion) => void;
}

/**
 * Payments that repeat in the history but aren't recurring items yet.
 * Adding one opens the usual form, filled in; dismissing hides it until
 * the page is opened again.
 */
export function RegularPaymentSuggestions({
  suggestions,
  onAdd,
  onDismiss,
}: RegularPaymentSuggestionsProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // After a dismissal, the row that takes its place gets focus.
  const focusIndex = useRef<number | null>(null);

  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[data-add]') ?? [];
    const target = buttons[Math.min(index, buttons.length - 1)];
    (target ?? headingRef.current)?.focus();
  }, [suggestions]);

  return (
    <section aria-labelledby="found-payments-heading">
      <h2
        id="found-payments-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none"
      >
        Found in your transactions
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        These payments repeat in your transactions. Add the ones you want to track.
      </p>
      {suggestions.length > 0 ? (
        <ul ref={listRef} className="mt-3 divide-y divide-border border-y border-border">
          {suggestions.map((suggestion, index) => (
            <SuggestionRow
              key={suggestion.key}
              suggestion={suggestion}
              onAdd={() => {
                onAdd(suggestion);
              }}
              onDismiss={() => {
                focusIndex.current = index;
                onDismiss(suggestion);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
          Nothing left to add.
        </p>
      )}
    </section>
  );
}

function SuggestionRow({
  suggestion,
  onAdd,
  onDismiss,
}: {
  suggestion: RegularPaymentSuggestion;
  onAdd: () => void;
  onDismiss: () => void;
}) {
  const { name, categoryId, type, amountPence, frequency, count, lastDate, nextDate } = suggestion;
  const isIncome = type === 'income';
  const category = getCategory(categoryId)?.label ?? 'No category';

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:flex">
      <CategoryIcon categoryId={categoryId} />

      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">{name}</p>
        <p className="text-sm text-muted-foreground">
          {category} · {FREQUENCY_LABELS[frequency]}
        </p>
        <p className="text-sm text-muted-foreground">
          {count} payments,{' '}
          <span className="whitespace-nowrap">last on {formatDisplayDate(lastDate)}</span>
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p
          className={`font-semibold whitespace-nowrap ${isIncome ? 'text-positive' : 'text-foreground'}`}
        >
          {formatSignedPence(amountPence, isIncome ? 'in' : 'out')}
          <span className="sr-only">{isIncome ? ', income' : ', expense'}</span>
        </p>
        <p className="text-xs whitespace-nowrap text-muted-foreground">
          Next {formatDisplayDate(nextDate)}
        </p>
      </div>

      <div className="col-span-full flex justify-end gap-2 sm:shrink-0">
        <Button variant="secondary" data-add onClick={onAdd} aria-label={`Add ${name}`}>
          Add
        </Button>
        <Button variant="ghost" onClick={onDismiss} aria-label={`Dismiss ${name}`}>
          Dismiss
        </Button>
      </div>
    </li>
  );
}
