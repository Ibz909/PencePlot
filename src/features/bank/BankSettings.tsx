import { format } from 'date-fns';
import { Landmark, RefreshCw, Sparkles, Unplug } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useDemoBank } from '../../hooks/useBankClient';
import type { BankClient } from '../../services/api/bankClient';
import type { BankAccount } from '../../shared/api/contracts';
import { formatPence } from '../../utils/money';
import { SettingRow, SettingsSection } from '../settings/SettingsLayout';
import type { BankAction } from './useSimulatedBank';
import { useSimulatedBank } from './useSimulatedBank';

/** The simulated bank, in demo mode on a build with an API Worker; otherwise nothing. */
export function BankSettings() {
  const client = useDemoBank();
  return client ? <SimulatedBank client={client} /> : null;
}

function plural(n: number, one: string, many: string) {
  return `${String(n)} ${n === 1 ? one : many}`;
}

function SimulatedBank({ client }: { client: BankClient }) {
  const bank = useSimulatedBank(client);
  const { session, busy, error } = bank;

  const errorFor = (action: BankAction) =>
    error?.action === action ? (
      <p role="alert" className="mt-2 text-sm text-negative">
        {error.message}
      </p>
    ) : null;

  return (
    <SettingsSection
      id="simulated-bank"
      title="Simulated bank"
      icon={Landmark}
      description="A fictional bank for trying out bank syncing. No real bank, account or money is involved, and it only ever adds to the demo."
    >
      {!session ? (
        <SettingRow
          title="Not connected"
          description="Connect to a test bank with two fictional accounts and about two months of history. The connection lasts until you close this tab, and at most 24 hours."
          detail={
            <>
              {bank.expired && (
                <p className="mt-2 text-sm text-foreground">
                  The last connection expired. Connect again to carry on.
                </p>
              )}
              {errorFor('connect')}
            </>
          }
        >
          <Button onClick={() => void bank.connect()} disabled={busy !== null}>
            <Landmark aria-hidden="true" className="size-4" />
            {busy === 'connect' ? 'Connecting…' : 'Connect'}
          </Button>
        </SettingRow>
      ) : (
        <>
          <SettingRow
            title={session.institution}
            description={`Connected until ${format(new Date(session.expiresAt), 'd MMM, HH:mm')}. Transactions come from the current account; the savings account is shown for its balance.`}
            detail={
              <>
                <AccountList accounts={bank.accounts} />
                {errorFor('disconnect')}
              </>
            }
          >
            <Button
              variant="secondary"
              onClick={() => void bank.disconnect()}
              disabled={busy !== null}
            >
              <Unplug aria-hidden="true" className="size-4" />
              {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
            </Button>
          </SettingRow>

          <SettingRow
            title="Sync transactions"
            description="Adds new posted transactions to the demo, each one once. Pending payments are added after they post."
            detail={
              <div aria-live="polite">
                <SyncStatus
                  available={bank.available}
                  lastSync={bank.lastSync}
                  syncedAt={session.syncedAt}
                />
                {errorFor('sync')}
              </div>
            }
          >
            <Button onClick={() => void bank.sync()} disabled={busy !== null}>
              <RefreshCw
                aria-hidden="true"
                className={`size-4 ${busy === 'sync' ? 'motion-safe:animate-spin' : ''}`}
              />
              {busy === 'sync' ? 'Syncing…' : 'Sync'}
            </Button>
          </SettingRow>

          <SettingRow
            title="Simulate new activity"
            description="The bank makes a few new transactions, as if a day had passed, and tells the app with a signed webhook."
            detail={errorFor('simulate')}
          >
            <Button
              variant="secondary"
              onClick={() => void bank.simulate()}
              disabled={busy !== null}
            >
              <Sparkles aria-hidden="true" className="size-4" />
              {busy === 'simulate'
                ? 'Simulating…'
                : error?.action === 'simulate'
                  ? 'Try again'
                  : 'Simulate activity'}
            </Button>
          </SettingRow>
        </>
      )}
    </SettingsSection>
  );
}

function AccountList({ accounts }: { accounts: BankAccount[] | null }) {
  if (!accounts) {
    return <p className="mt-3 text-sm text-muted-foreground">Loading balances…</p>;
  }
  return (
    <dl className="mt-3 divide-y divide-border rounded-md border border-border text-sm">
      {accounts.map((account) => (
        <div
          key={account.accountId}
          className="flex items-baseline justify-between gap-4 px-3 py-2"
        >
          <dt className="min-w-0">
            {account.name}{' '}
            <span className="whitespace-nowrap text-muted-foreground">
              <span aria-hidden="true">••</span>
              <span className="sr-only">ending</span> {account.mask}
            </span>
          </dt>
          <dd className="text-right tabular-nums">
            <span className="font-medium">{formatPence(account.balancePence)}</span>
            {account.availablePence !== account.balancePence && (
              <span className="block text-xs text-muted-foreground">
                {formatPence(account.availablePence)} available
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SyncStatus({
  available,
  lastSync,
  syncedAt,
}: {
  available: number;
  lastSync: { added: number; pending: number } | null;
  syncedAt: string | null;
}) {
  if (available > 0) {
    return (
      <p className="mt-2 text-sm font-medium text-foreground">
        {plural(available, 'new transaction', 'new transactions')} available, ready to sync.
      </p>
    );
  }
  if (lastSync) {
    const added =
      lastSync.added === 0
        ? 'Nothing new to add.'
        : `Added ${plural(lastSync.added, 'transaction', 'transactions')} to the demo.`;
    const pending =
      lastSync.pending === 0
        ? ''
        : ` ${plural(lastSync.pending, 'pending payment', 'pending payments')} will be added once ${lastSync.pending === 1 ? 'it posts' : 'they post'}.`;
    return <p className="mt-2 text-sm text-muted-foreground">{added + pending}</p>;
  }
  if (syncedAt) {
    return (
      <p className="mt-2 text-sm text-muted-foreground">
        Last synced {format(new Date(syncedAt), 'd MMM, HH:mm')}.
      </p>
    );
  }
  return <p className="mt-2 text-sm text-muted-foreground">Not synced yet.</p>;
}
