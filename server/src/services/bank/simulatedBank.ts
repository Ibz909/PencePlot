import type { BankAccount, BankTransaction } from '../../../../src/shared/api/contracts';

/**
 * The simulated bank's data: fictional GBP accounts and transactions for one
 * connection ("link"). Everything here is pure: the same seed and times give
 * the same data, so tests are repeatable. Merchant names are invented.
 *
 * Changes arrive in numbered batches. Batch 0 is the history created when
 * the link is made; each simulated burst of activity is the next batch. A
 * sync cursor is simply the last batch the client has seen.
 */

export const INSTITUTION = 'PencePlot Test Bank (simulated)';
/** Days of history a new link starts with. */
export const HISTORY_DAYS = 60;
/** Links, and everything about them, are deleted after this. */
export const LINK_TTL_SECONDS = 24 * 60 * 60;
/** Simulated bursts of activity per link, to keep its stored size small. */
export const MAX_BATCHES = 50;

export interface StoredAccount {
  accountId: string;
  name: string;
  type: 'current' | 'savings';
  mask: string;
  openingBalancePence: number;
}

export interface StoredTransaction extends BankTransaction {
  /** The batch that added it. */
  addedIn: number;
  /** The last batch that changed it (equal to addedIn until then). */
  updatedIn: number;
}

export interface LinkState {
  version: 1;
  linkId: string;
  seed: number;
  createdAt: string;
  expiresAt: string;
  batch: number;
  accounts: StoredAccount[];
  transactions: StoredTransaction[];
}

// ---------------------------------------------------------------- randomness

/** mulberry32: a small, fast, seedable generator. Not for secrets. */
function generator(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    hex: (length: number) =>
      Array.from({ length }, () => Math.floor(next() * 16).toString(16)).join(''),
  };
}
type Generator = ReturnType<typeof generator>;

// ---------------------------------------------------------------- dates

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

// ---------------------------------------------------------------- spending patterns

interface Pattern {
  merchant: string;
  description: string;
  min: number;
  max: number;
}

/** Monthly payments on a fixed day of the month, from the current account. */
const MONTHLY: readonly (Pattern & { day: number; income?: true })[] = [
  { day: 1, merchant: 'Hartley Lettings', description: 'Rent', min: 95_000, max: 95_000 },
  { day: 2, merchant: 'City Gym', description: 'Gym membership', min: 3500, max: 3500 },
  { day: 5, merchant: 'StreamBox', description: 'Streaming subscription', min: 1099, max: 1099 },
  { day: 12, merchant: 'Bright Mobile', description: 'Mobile phone bill', min: 1800, max: 1800 },
  {
    day: 15,
    merchant: 'Northside Energy',
    description: 'Gas and electricity',
    min: 6800,
    max: 10_400,
  },
  {
    day: 28,
    merchant: 'Acme Studio Ltd',
    description: 'Salary',
    min: 245_000,
    max: 245_000,
    income: true,
  },
];

/** Everyday spending, picked at random. */
const EVERYDAY: readonly Pattern[] = [
  { merchant: 'Fresh Basket', description: 'Groceries', min: 1200, max: 6800 },
  { merchant: 'Corner Café', description: 'Coffee', min: 260, max: 690 },
  { merchant: 'Metro Rail', description: 'Train fare', min: 280, max: 2450 },
  { merchant: 'Noodle House', description: 'Takeaway', min: 1250, max: 3400 },
  { merchant: 'Page & Quill', description: 'Books', min: 799, max: 2499 },
  { merchant: 'Lantern Cinema', description: 'Cinema tickets', min: 1100, max: 2600 },
];

const SAVINGS_TRANSFER_PENCE = 20_000;
const SAVINGS_TRANSFER_DAY = 29;

function makeTransaction(
  rng: Generator,
  account: StoredAccount,
  date: string,
  amountPence: number,
  description: string,
  merchant: string | null,
  batch: number,
  pending = false,
  isTransfer = false,
): StoredTransaction {
  return {
    transactionId: `txn_${rng.hex(16)}`,
    accountId: account.accountId,
    date,
    amountPence,
    description,
    merchant,
    pending,
    isTransfer,
    addedIn: batch,
    updatedIn: batch,
  };
}

function everyday(rng: Generator, account: StoredAccount, date: string, batch: number) {
  const pattern = EVERYDAY[rng.int(0, EVERYDAY.length - 1)] ?? EVERYDAY[0];
  if (!pattern) return null;
  return makeTransaction(
    rng,
    account,
    date,
    -rng.int(pattern.min, pattern.max),
    pattern.description,
    pattern.merchant,
    batch,
  );
}

/** Newest first, as banks list them. */
function newestFirst(transactions: StoredTransaction[]) {
  return transactions.sort(
    (a, b) => b.date.localeCompare(a.date) || a.transactionId.localeCompare(b.transactionId),
  );
}

// ---------------------------------------------------------------- links

/** A new link: two accounts and HISTORY_DAYS of posted transactions before `now`. */
export function newLink(seed: number, linkId: string, now: Date): LinkState {
  const rng = generator(seed);
  const current: StoredAccount = {
    accountId: `acc_${rng.hex(12)}`,
    name: 'Everyday Current Account',
    type: 'current',
    mask: String(rng.int(1000, 9999)),
    openingBalancePence: 180_000,
  };
  const savings: StoredAccount = {
    accountId: `acc_${rng.hex(12)}`,
    name: 'Easy Saver',
    type: 'savings',
    mask: String(rng.int(1000, 9999)),
    openingBalancePence: 350_000,
  };

  const transactions: StoredTransaction[] = [];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const time = today - back * DAY_MS;
    const date = isoDate(time);
    const dayOfMonth = new Date(time).getUTCDate();

    for (const m of MONTHLY.filter((p) => p.day === dayOfMonth)) {
      const amount = rng.int(m.min, m.max);
      transactions.push(
        makeTransaction(
          rng,
          current,
          date,
          m.income ? amount : -amount,
          m.description,
          m.merchant,
          0,
        ),
      );
    }
    if (dayOfMonth === SAVINGS_TRANSFER_DAY) {
      transactions.push(
        makeTransaction(
          rng,
          current,
          date,
          -SAVINGS_TRANSFER_PENCE,
          'Transfer to Easy Saver',
          null,
          0,
          false,
          true,
        ),
        makeTransaction(
          rng,
          savings,
          date,
          SAVINGS_TRANSFER_PENCE,
          'Transfer from Everyday Current Account',
          null,
          0,
          false,
          true,
        ),
      );
    }
    const extra = rng.int(0, 2);
    for (let i = 0; i < extra; i += 1) {
      const t = everyday(rng, current, date, 0);
      if (t) transactions.push(t);
    }
  }

  return {
    version: 1,
    linkId,
    seed,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + LINK_TTL_SECONDS * 1000).toISOString(),
    batch: 0,
    accounts: [current, savings],
    transactions: newestFirst(transactions),
  };
}

/**
 * The next burst of activity, dated `now`: anything pending is posted
 * (reported as modified), and 2 to 4 new card payments arrive, the newest
 * still pending. Returns null once MAX_BATCHES is reached.
 */
export function simulateActivity(
  state: LinkState,
  now: Date,
): { state: LinkState; added: number } | null {
  if (state.batch >= MAX_BATCHES) return null;
  const batch = state.batch + 1;
  // Its own stream per batch, so a batch doesn't depend on how many numbers earlier ones used.
  const rng = generator((state.seed + batch * 7919) >>> 0);
  const current = state.accounts.find((a) => a.type === 'current');
  if (!current) return null;

  const posted = state.transactions.map((t) =>
    t.pending ? { ...t, pending: false, updatedIn: batch } : t,
  );
  const date = isoDate(now.getTime());
  const count = rng.int(2, 4);
  const added: StoredTransaction[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = everyday(rng, current, date, batch);
    if (t) added.push({ ...t, pending: i === count - 1 });
  }

  return {
    state: { ...state, batch, transactions: newestFirst([...added, ...posted]) },
    added: added.length,
  };
}

/** The link's accounts, with balances from its transactions. */
export function accountsOf(state: LinkState): BankAccount[] {
  return state.accounts.map((account) => {
    const own = state.transactions.filter((t) => t.accountId === account.accountId);
    const posted = own.filter((t) => !t.pending).reduce((sum, t) => sum + t.amountPence, 0);
    const pending = own.filter((t) => t.pending).reduce((sum, t) => sum + t.amountPence, 0);
    return {
      accountId: account.accountId,
      name: account.name,
      type: account.type,
      mask: account.mask,
      currency: 'GBP' as const,
      balancePence: account.openingBalancePence + posted,
      availablePence: account.openingBalancePence + posted + pending,
    };
  });
}

// ---------------------------------------------------------------- sync

const CURSOR = /^c(\d{1,3})$/;

export function cursorFor(batch: number): string {
  return `c${String(batch)}`;
}

/** The batch a cursor names, or null if it isn't one this link has issued. */
export function batchOf(cursor: string, state: LinkState): number | null {
  const match = CURSOR.exec(cursor);
  if (!match) return null;
  const batch = Number(match[1]);
  return batch <= state.batch ? batch : null;
}

const publicTransaction = ({ addedIn: _a, updatedIn: _u, ...t }: StoredTransaction) => t;

/**
 * What changed since the batch `since` (null: everything). Transactions
 * added after it are "added"; older ones changed after it are "modified".
 * The simulator never deletes, so "removed" is always empty; it is kept so
 * clients handle the field a real bank would send.
 */
export function changesSince(state: LinkState, since: number | null) {
  const from = since ?? -1;
  return {
    added: state.transactions.filter((t) => t.addedIn > from).map(publicTransaction),
    modified: state.transactions
      .filter((t) => t.addedIn <= from && t.updatedIn > from)
      .map(publicTransaction),
    removed: [] as string[],
    nextCursor: cursorFor(state.batch),
  };
}
