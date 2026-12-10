import type { Transaction } from '../../models/transaction';
import {
  DESCRIPTION_MAX_LENGTH,
  MERCHANT_MAX_LENGTH,
  transactionSchema,
} from '../../models/transaction';
import type { BankTransaction } from '../../shared/api/contracts';
import { TRANSFER_CATEGORY_ID } from '../../shared/categories';
import { suggestCategory } from '../../shared/categorisation/rules';

/** What one sync adds to the demo, and what it leaves for later. */
export interface BankImport {
  transactions: Transaction[];
  /** Not posted yet: added once a later sync reports them posted. */
  pending: number;
  /** Already in the demo from an earlier sync. */
  alreadyImported: number;
}

interface Options {
  /** Only this account is imported: the current account, not savings. */
  accountId: string;
  /** Bank transaction IDs already in the demo, from each transaction's `source`. */
  importedIds: ReadonlySet<string>;
  newId: () => string;
  now: string;
}

/**
 * Turns a sync's added and modified bank transactions into demo
 * transactions. Pure: posted transactions from one account only, each
 * bank transaction at most once, and anything that fails the app's own
 * rules is left out rather than stored.
 */
export function fromBank(
  bankTransactions: readonly BankTransaction[],
  { accountId, importedIds, newId, now }: Options,
): BankImport {
  const transactions: Transaction[] = [];
  const seen = new Set(importedIds);
  let alreadyImported = 0;

  for (const item of bankTransactions) {
    if (item.accountId !== accountId || item.amountPence === 0) continue;
    if (seen.has(item.transactionId)) {
      // A pending payment listed once as added and again as modified counts once.
      if (importedIds.has(item.transactionId)) alreadyImported += 1;
      continue;
    }
    if (item.pending) continue;
    const type = item.amountPence > 0 ? 'income' : 'expense';
    const description = clip(item.description, DESCRIPTION_MAX_LENGTH) ?? 'Bank transaction';
    const merchant = item.merchant === null ? undefined : clip(item.merchant, MERCHANT_MAX_LENGTH);
    const categoryId = item.isTransfer
      ? TRANSFER_CATEGORY_ID
      : (suggestCategory({ type, description, merchant }) ??
        (type === 'income' ? 'other_income' : 'other_expense'));

    const parsed = transactionSchema.safeParse({
      type,
      amountPence: Math.abs(item.amountPence),
      categoryId,
      description,
      date: item.date,
      ...(merchant === undefined ? {} : { merchant }),
      ...(item.isTransfer ? { kind: 'transfer' } : {}),
      id: newId(),
      createdAt: now,
      updatedAt: now,
      isDemo: true,
      source: { provider: 'simulated-bank', transactionId: item.transactionId },
    });
    if (!parsed.success) continue;
    seen.add(item.transactionId);
    transactions.push(parsed.data);
  }

  // Pending payments still waiting, each counted once.
  const pending = new Set(
    bankTransactions
      .filter((t) => t.accountId === accountId && t.pending && !seen.has(t.transactionId))
      .map((t) => t.transactionId),
  ).size;

  return { transactions, pending, alreadyImported };
}

/** The bank transaction IDs already imported into a set of transactions. */
export function importedBankIds(transactions: readonly Transaction[]): Set<string> {
  const ids = new Set<string>();
  for (const t of transactions) {
    if (t.source?.provider === 'simulated-bank') ids.add(t.source.transactionId);
  }
  return ids;
}

function clip(text: string, max: number): string | undefined {
  const trimmed = text.trim().slice(0, max).trim();
  return trimmed === '' ? undefined : trimmed;
}
