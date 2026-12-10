import { CURRENT_SCHEMA_VERSION } from './envelope';

/** Upgrades raw data from one schema version to the next. Must be pure. */
export type Migration = (data: unknown) => unknown;

/**
 * Migration `n` upgrades version n data to version n + 1. Each one must be
 * pure and must never drop data it does not understand.
 *
 * History:
 *   1 → 2  Budgets added: start with an empty list.
 *   2 → 3  Recurring schedules added: start with an empty list.
 *   3 → 4  Savings goals and their contributions added: start empty.
 *   4 → 5  Transactions gain optional `kind` (refund, transfer) and
 *          `merchant`. Existing records need no change: absent means an
 *          ordinary transaction with no merchant.
 *   5 → 6  Demo data moves to its own storage key. Fictional demo records
 *          (isDemo: true) left in personal data by the old switch are
 *          removed, with any deposits into a removed demo goal. This is
 *          the one deliberate removal: the records were generated, and
 *          demo mode makes them again. Records without the flag are kept.
 *   6 → 7  Transactions gain optional `source`, naming the bank transaction
 *          an import came from (the simulated bank, Phase 5b). Existing
 *          records need no change: absent means entered or imported by hand.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: (data) => (isRecord(data) ? { ...data, budgets: [] } : data),
  2: (data) => (isRecord(data) ? { ...data, recurringSchedules: [] } : data),
  3: (data) => (isRecord(data) ? { ...data, savingsGoals: [], goalContributions: [] } : data),
  4: (data) => data,
  5: removeDemoRecords,
  6: (data) => data,
};

const COLLECTIONS = [
  'transactions',
  'budgets',
  'recurringSchedules',
  'savingsGoals',
  'goalContributions',
] as const;

function isDemoRecord(value: unknown): boolean {
  return isRecord(value) && value.isDemo === true;
}

function removeDemoRecords(data: unknown): unknown {
  if (!isRecord(data)) return data;
  const next: Record<string, unknown> = { ...data };
  for (const name of COLLECTIONS) {
    const list = data[name];
    if (Array.isArray(list)) next[name] = list.filter((item) => !isDemoRecord(item));
  }
  // A deposit into a removed demo goal would otherwise be an orphan.
  const goals = Array.isArray(data.savingsGoals) ? data.savingsGoals : [];
  const demoGoalIds = new Set(
    goals.filter(isDemoRecord).map((goal) => (isRecord(goal) ? goal.id : undefined)),
  );
  const contributions = next.goalContributions;
  if (Array.isArray(contributions) && demoGoalIds.size > 0) {
    next.goalContributions = contributions.filter(
      (item) => !(isRecord(item) && demoGoalIds.has(item.goalId)),
    );
  }
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type MigrationResult = { ok: true; data: unknown } | { ok: false; problem: string };

export function migrate(
  data: unknown,
  fromVersion: number,
  toVersion: number = CURRENT_SCHEMA_VERSION,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): MigrationResult {
  if (fromVersion > toVersion) {
    return {
      ok: false,
      problem: `Saved data is from a newer version of the app (v${String(fromVersion)}).`,
    };
  }

  let current = data;
  for (let version = fromVersion; version < toVersion; version++) {
    const step = migrations[version];
    if (!step) {
      return {
        ok: false,
        problem: `No upgrade path from data version ${String(version)}.`,
      };
    }
    current = step(current);
  }
  return { ok: true, data: current };
}
