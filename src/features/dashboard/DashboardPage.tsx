import { FlaskConical, Plus, Wallet } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAppData, useClock } from '../../hooks/useAppData';
import { useDemoAi } from '../../hooks/useAiClient';
import { useDemoModeActions } from '../../hooks/useDemoModeActions';
import { useReportingMonth } from '../../hooks/useReportingMonth';
import { useTransactionDialog } from '../../hooks/useTransactionDialog';
import { DEMO_MONTHS } from '../../shared/demo/demoData';
import { explainInsight } from '../../shared/finance/insightExplanation';
import type { WorthALookItem } from '../../shared/finance/insights';
import { worthALook } from '../../shared/finance/insights';
import { useDismissedInsights } from '../insights/dismissedInsightsContext';
import { WorthALook } from '../insights/WorthALook';
import { shiftMonth, todayIsoDate } from '../../utils/dates';
import { CashFlowPanel } from './CashFlowPanel';
import { MonthInBrief } from './MonthInBrief';
import { MonthlyBudgetPanel } from './MonthlyBudgetPanel';
import { OverviewSummary } from './OverviewSummary';
import { RecentTransactions } from './RecentTransactions';
import { SavingsOverview } from './SavingsOverview';
import { recentTransactions, summariseMonth } from './summary';

export function DashboardPage() {
  const { transactions, budgets, recurringSchedules, savingsGoals, goalContributions } =
    useAppData();
  const today = todayIsoDate(useClock()());
  const { month, currentMonth } = useReportingMonth();
  const { openAddTransaction } = useTransactionDialog();
  const { demoOn, turnOnDemo } = useDemoModeActions();
  const demoAi = useDemoAi();
  // The server's demo covers the last DEMO_MONTHS months, ending this one.
  const inDemoRange =
    month <= currentMonth && month >= shiftMonth(currentMonth, -(DEMO_MONTHS - 1));

  // Derived, never stored: recalculated only when the data or month changes.
  const summary = useMemo(() => summariseMonth(transactions, month), [transactions, month]);
  const recent = useMemo(() => recentTransactions(transactions, month), [transactions, month]);
  const insights = useMemo(
    () => worthALook(transactions, month, today),
    [transactions, month, today],
  );
  const { isDismissed, dismiss } = useDismissedInsights();
  const explain = useCallback(
    (item: WorthALookItem) => explainInsight(transactions, item, today),
    [transactions, today],
  );

  // Welcome only someone with nothing set up yet. Budgets, goals or recurring
  // items without transactions still get the dashboard: every section has
  // its own empty state, and the budget and savings panels have content.
  const hasAnyData =
    transactions.length > 0 ||
    budgets.length > 0 ||
    recurringSchedules.length > 0 ||
    savingsGoals.length > 0;

  if (!hasAnyData) {
    return (
      <EmptyState
        icon={Wallet}
        title="Welcome to PencePlot"
        description="Add your first income or expense to see your monthly cash flow, savings rate and recent activity here. Or explore with fictional demo data first, kept apart from your own. Your data stays in this browser."
        action={
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button onClick={openAddTransaction}>
              <Plus aria-hidden="true" className="size-5" />
              Add your first transaction
            </Button>
            {!demoOn && (
              <Button variant="secondary" onClick={turnOnDemo}>
                <FlaskConical aria-hidden="true" className="size-5" />
                Explore with demo data
              </Button>
            )}
          </div>
        }
      />
    );
  }

  // This month first: the answer, what's left to spend beside what just
  // happened, then savings. The longer-term trend comes last; Analytics has more.
  // The budget leads in the source too, so phones and keyboards meet it first.
  return (
    <div className="space-y-8">
      <OverviewSummary summary={summary} month={month} isCurrentMonth={month === currentMonth} />
      {insights.length > 0 && (
        <WorthALook
          items={insights.filter((item) => !isDismissed(item.id))}
          explain={explain}
          ai={demoAi && inDemoRange ? { client: demoAi, today } : null}
          onDismiss={(item) => {
            dismiss(item.id);
          }}
        />
      )}
      {demoAi && inDemoRange && <MonthInBrief client={demoAi} month={month} today={today} />}
      <div className="grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
        <MonthlyBudgetPanel budgets={budgets} transactions={transactions} month={month} />
        <RecentTransactions transactions={recent} month={month} />
      </div>
      <SavingsOverview goals={savingsGoals} contributions={goalContributions} today={today} />
      <CashFlowPanel transactions={transactions} month={month} />
    </div>
  );
}
