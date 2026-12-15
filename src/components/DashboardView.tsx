import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Package,
  Plus,
  Wallet,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  X,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { getCategoryVisual } from '../lib/categoryIcons';
import {
  computeBudgetAlert,
  computeFinancialSummary,
  computeNetFinancialPosition,
  computeOutstandingLiabilitiesSummary,
  computeTotalAvailableFundsCentavos,
  formatCentavos,
  formatDateDisplay,
  formatDateShort,
  getDateRangeForPreset,
  getDeliveryUrgency,
  getFutureExpenseBadgeLabel,
  getMonthRange,
  isDeliveryActive,
  isFutureExpenseInPeriod,
} from '../lib/financeMath';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  type DashboardWidgetId,
  type DateRangePreset,
  type TransactionType,
} from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { InstitutionLogo } from './InstitutionLogo';
import type { NavSection } from './Layout';

interface DashboardViewProps {
  onNavigate: (section: NavSection) => void;
  onOpenQuickAdd: (initialType?: TransactionType | 'transfer') => void;
  onEditFutureExpense: (id: string) => void;
}

const PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'prev_month', label: 'Previous Month' },
  { id: 'custom', label: 'Custom Range' },
];

const WIDGET_TITLES: Record<DashboardWidgetId, { label: string; desc: string }> = {
  total_balance: { label: 'Financial Overview KPIs', desc: 'Total income, expenses, and net remaining balance' },
  budget_progress: { label: 'Monthly Budget Limit & Alert', desc: 'Threshold warning when spending nears budget' },
  account_balances: { label: 'Accounts & Net Position', desc: 'Liquid funds, PayLater, loans, and account cards' },
  savings_rate: { label: 'Cadence & Savings Rate', desc: 'Daily, weekly, and monthly expense velocity' },
  spending_breakdown: { label: 'Expense Distribution', desc: 'Category breakdown and spending share' },
  upcoming_bills: { label: 'Upcoming Bills & Commitments', desc: 'Pending bills due in the near future' },
  monthly_summary: { label: 'Income vs Expense Cash Flow', desc: 'Daily comparison chart over time' },
  deliveries_summary: { label: 'Purchases & Deliveries in Transit', desc: 'Online parcels and pending package tracking' },
  recent_transactions: { label: 'Recent Transactions', desc: 'Latest activity log entries' },
  income_expense: { label: 'Cash Flow Ratio', desc: 'Income to expense breakdown' },
};

export function DashboardView({
  onNavigate,
  onOpenQuickAdd,
  onEditFutureExpense,
}: DashboardViewProps) {
  const {
    todayIso,
    transactions,
    futureExpenses,
    deliveries,
    categories,
    accounts,
    activeAccounts,
    liabilities,
    platforms,
    preferences,
    hideAmounts,
    toggleHideAmounts,
    dashboardWidgets,
    updateDashboardWidgets,
    resetDashboardWidgets,
  } = useFinance();

  const [preset, setPreset] = useState<DateRangePreset>('month');
  const [customStart, setCustomStart] = useState(() => getMonthRange(todayIso).start);
  const [customEnd, setCustomEnd] = useState(todayIso);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const range = useMemo(
    () => getDateRangeForPreset(preset, todayIso, { start: customStart, end: customEnd }),
    [preset, todayIso, customStart, customEnd]
  );

  const summary = useMemo(
    () => computeFinancialSummary(transactions, range, todayIso, futureExpenses),
    [transactions, range, todayIso, futureExpenses]
  );

  const budgetAlert = useMemo(
    () => computeBudgetAlert(preferences.monthlyBudgetCentavos, summary.monthlyExpenseCentavos),
    [preferences.monthlyBudgetCentavos, summary.monthlyExpenseCentavos]
  );

  const totalFunds = useMemo(() => computeTotalAvailableFundsCentavos(accounts), [accounts]);
  const liabSummary = useMemo(() => computeOutstandingLiabilitiesSummary(liabilities), [liabilities]);
  const netPosition = useMemo(
    () => computeNetFinancialPosition(accounts, liabilities),
    [accounts, liabilities]
  );

  const upcomingList = useMemo(
    () =>
      futureExpenses
        .filter((f) => isFutureExpenseInPeriod(f, range, todayIso))
        .sort((a, b) => a.expectedPaymentDate.localeCompare(b.expectedPaymentDate))
        .slice(0, 5),
    [futureExpenses, range, todayIso]
  );

  const totalUnpaidAmount = useMemo(
    () =>
      futureExpenses
        .filter((f) => f.status === 'Pending')
        .reduce((acc, f) => acc + f.expectedAmountCentavos, 0),
    [futureExpenses]
  );
  const totalUnpaidCount = useMemo(
    () => futureExpenses.filter((f) => f.status === 'Pending').length,
    [futureExpenses]
  );

  const recentTx = useMemo(
    () =>
      transactions
        .filter((t) => t.date >= range.start && t.date <= range.end)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5),
    [transactions, range]
  );

  const activeDeliveries = useMemo(
    () =>
      deliveries
        .filter((d) => isDeliveryActive(d.status))
        .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate))
        .slice(0, 5),
    [deliveries]
  );

  const maxBarValue = useMemo(() => {
    let m = 0;
    for (const d of summary.dailySeries) {
      if (d.incomeCentavos > m) m = d.incomeCentavos;
      if (d.expenseCentavos > m) m = d.expenseCentavos;
    }
    return m;
  }, [summary.dailySeries]);

  const getPlatformInstitutionKey = (platName: string) => {
    const found = platforms.find((p) => p.name.toLowerCase() === platName.toLowerCase());
    if (found?.institutionKey) return found.institutionKey;
    const lower = platName.toLowerCase();
    if (lower.includes('shopee')) return 'shopee' as const;
    if (lower.includes('tiktok')) return 'tiktok' as const;
    return 'custom' as const;
  };

  // Helper for masking amounts based on privacy toggle
  const maskAmount = (centavos: number, opts?: { showSign?: boolean }) => {
    if (hideAmounts) return '₱ ••••••';
    return formatCentavos(centavos, opts);
  };

  // Widget reordering and toggling handlers
  const handleToggleWidget = async (id: DashboardWidgetId) => {
    if (dashboardWidgets.includes(id)) {
      if (dashboardWidgets.length <= 1) return; // Keep at least 1 widget
      const next = dashboardWidgets.filter((w) => w !== id);
      await updateDashboardWidgets(next);
    } else {
      const next = [...dashboardWidgets, id];
      await updateDashboardWidgets(next);
    }
  };

  const handleMoveWidget = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= dashboardWidgets.length) return;
    const next = [...dashboardWidgets];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    await updateDashboardWidgets(next);
  };

  // RENDER INDIVIDUAL WIDGETS
  const renderWidget = (widgetId: DashboardWidgetId) => {
    switch (widgetId) {
      case 'budget_progress':
        if (!budgetAlert || budgetAlert.level === 'healthy') return null;
        return (
          <div
            key={widgetId}
            role="status"
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4.5 transition-all shadow-xs ${
              budgetAlert.level === 'exceeded'
                ? 'bg-[#C86D56]/10 border-[#C86D56]/30 text-[#C86D56]'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold">
                  {budgetAlert.level === 'exceeded'
                    ? 'Monthly budget limit exceeded'
                    : 'Approaching monthly budget threshold'}
                </p>
                <p className="text-xs opacity-90 mt-0.5 font-mono-num">
                  Actual spend {maskAmount(budgetAlert.spentCentavos)} of{' '}
                  {maskAmount(budgetAlert.budgetCentavos)} ({budgetAlert.percentConsumed}%)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold underline underline-offset-2 self-start sm:self-center whitespace-nowrap"
            >
              Review Budget
            </button>
          </div>
        );

      case 'total_balance':
        return (
          <section
            key={widgetId}
            aria-label="Financial Overview"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4"
          >
            <div className="apple-card p-5">
              <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Total Income</p>
              <p
                data-testid="kpi-total-income"
                className="mt-2 font-mono-num text-2xl font-bold text-[#6B8E70]"
              >
                {maskAmount(summary.totalIncomeCentavos)}
              </p>
              <p className="mt-1.5 text-xs text-[#85877F] dark:text-[#AAAFA5] font-mono-num">
                {summary.incomeCount} {summary.incomeCount === 1 ? 'entry' : 'entries'}
              </p>
            </div>

            <div className="apple-card p-5">
              <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Actual Expenses</p>
              <p
                data-testid="kpi-total-expenses"
                className="mt-2 font-mono-num text-2xl font-bold text-[#C86D56]"
              >
                {maskAmount(summary.totalExpenseCentavos)}
              </p>
              <p className="mt-1.5 text-xs text-[#85877F] dark:text-[#AAAFA5] font-mono-num">
                {summary.expenseCount} paid {summary.expenseCount === 1 ? 'entry' : 'entries'}
              </p>
            </div>

            <div className="apple-card p-5">
              <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Actual Remaining Balance</p>
              <p
                data-testid="kpi-remaining-balance"
                className={`mt-2 font-mono-num text-2xl font-bold ${
                  summary.remainingBalanceCentavos < 0
                    ? 'text-[#C86D56]'
                    : 'text-[#343A35] dark:text-[#E9E6DC]'
                }`}
              >
                {maskAmount(summary.remainingBalanceCentavos)}
              </p>
              <p className="mt-1.5 text-xs text-[#85877F] dark:text-[#AAAFA5]">Income minus actual expenses</p>
            </div>

            <div className="apple-card p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Unpaid Future Expenses</p>
                <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">Planned</span>
              </div>
              <p
                data-testid="kpi-unpaid-future"
                className="mt-2 font-mono-num text-2xl font-bold text-amber-600 dark:text-amber-400"
              >
                {maskAmount(summary.unpaidFutureExpenseCentavos)}
              </p>
              <p className="mt-1.5 text-xs text-[#85877F] dark:text-[#AAAFA5] font-mono-num">
                {summary.unpaidFutureExpenseCount}{' '}
                {summary.unpaidFutureExpenseCount === 1 ? 'commitment' : 'commitments'} in period
              </p>
            </div>

            <div className="apple-card p-5 sm:col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Projected Balance</p>
                <span className="text-[11px] font-medium text-[#6B8E70]">Net</span>
              </div>
              <p
                data-testid="kpi-projected-balance"
                className={`mt-2 font-mono-num text-2xl font-bold ${
                  summary.projectedRemainingBalanceCentavos < 0
                    ? 'text-[#C86D56]'
                    : 'text-[#6B8E70]'
                }`}
              >
                {maskAmount(summary.projectedRemainingBalanceCentavos)}
              </p>
              <p className="mt-1.5 text-xs text-[#85877F] dark:text-[#AAAFA5]">After unpaid future commitments</p>
            </div>
          </section>
        );

      case 'account_balances':
        return (
          <section
            key={widgetId}
            aria-label="Accounts and financing balances"
            className="apple-card p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#858B7A] dark:text-[#A6AD98]" />
                <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                  Accounts &amp; Financial Position
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#858B7A] dark:text-[#A6AD98] hover:underline self-start sm:self-center whitespace-nowrap"
              >
                <span>Manage accounts, transfers &amp; financing</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#ECE8DE]/60 dark:bg-[#202321]/60 border border-[#E0DBD0] dark:border-[#3A403B] p-3.5">
                <p className="text-[11px] font-medium text-[#85877F] dark:text-[#AAAFA5]">Total Available Funds</p>
                <p data-testid="dash-available-funds" className="mt-1 font-mono-num text-base font-bold text-[#6B8E70]">
                  {maskAmount(totalFunds)}
                </p>
              </div>
              <div className="rounded-xl bg-[#ECE8DE]/60 dark:bg-[#202321]/60 border border-[#E0DBD0] dark:border-[#3A403B] p-3.5">
                <p className="text-[11px] font-medium text-[#85877F] dark:text-[#AAAFA5]">Outstanding PayLater</p>
                <p data-testid="dash-paylater" className="mt-1 font-mono-num text-base font-bold text-amber-600 dark:text-amber-400">
                  {maskAmount(liabSummary.payLaterCentavos)}
                </p>
              </div>
              <div className="rounded-xl bg-[#ECE8DE]/60 dark:bg-[#202321]/60 border border-[#E0DBD0] dark:border-[#3A403B] p-3.5">
                <p className="text-[11px] font-medium text-[#85877F] dark:text-[#AAAFA5]">Outstanding Loans</p>
                <p data-testid="dash-loans" className="mt-1 font-mono-num text-base font-bold text-[#C86D56]">
                  {maskAmount(liabSummary.loanCentavos)}
                </p>
              </div>
              <div className="rounded-xl bg-[#ECE8DE]/60 dark:bg-[#202321]/60 border border-[#E0DBD0] dark:border-[#3A403B] p-3.5">
                <p className="text-[11px] font-medium text-[#85877F] dark:text-[#AAAFA5]">Net Position</p>
                <p
                  data-testid="dash-net-position"
                  className={`mt-1 font-mono-num text-base font-bold ${
                    netPosition < 0 ? 'text-[#C86D56]' : 'text-[#6B8E70]'
                  }`}
                >
                  {maskAmount(netPosition)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1">
              {activeAccounts.slice(0, 6).map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#292E2A] p-3 text-left hover:bg-[#ECE8DE]/60 dark:hover:bg-[#202321] transition-colors flex flex-col gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <InstitutionLogo
                      institutionKey={acc.institutionKey}
                      name={acc.name}
                      iconKey={acc.iconKey}
                      color={acc.color}
                      customImageDataUrl={acc.customImageDataUrl}
                      size="sm"
                    />
                    <span className="text-xs font-medium text-[#343A35] dark:text-[#E9E6DC] truncate">
                      {acc.name}
                    </span>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-[#343A35] dark:text-[#E9E6DC] truncate">
                    {maskAmount(acc.balanceCentavos)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        );

      case 'savings_rate':
        return (
          <section
            key={widgetId}
            aria-label="Spending cadence and savings overview"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="apple-card p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Daily Actual Expenses</p>
                <p
                  data-testid="cadence-daily"
                  className="mt-1.5 font-mono-num text-xl font-semibold text-[#343A35] dark:text-[#E9E6DC]"
                >
                  {maskAmount(summary.dailyExpenseCentavos)}
                </p>
              </div>
              <span className="text-xs font-mono-num text-[#85877F] dark:text-[#AAAFA5]">
                {formatDateDisplay(todayIso)}
              </span>
            </div>

            <div className="apple-card p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Weekly Actual Expenses</p>
                <p
                  data-testid="cadence-weekly"
                  className="mt-1.5 font-mono-num text-xl font-semibold text-[#343A35] dark:text-[#E9E6DC]"
                >
                  {maskAmount(summary.weeklyExpenseCentavos)}
                </p>
              </div>
              <span className="text-xs text-[#85877F] dark:text-[#AAAFA5]">Current week</span>
            </div>

            <div className="apple-card p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Monthly Actual Expenses</p>
                <p
                  data-testid="cadence-monthly"
                  className="mt-1.5 font-mono-num text-xl font-semibold text-[#343A35] dark:text-[#E9E6DC]"
                >
                  {maskAmount(summary.monthlyExpenseCentavos)}
                </p>
              </div>
              <span className="text-xs text-[#85877F] dark:text-[#AAAFA5]">Current month</span>
            </div>

            <div className="apple-card p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5]">Total Net Savings</p>
                <p
                  data-testid="kpi-total-savings"
                  className="mt-1.5 font-mono-num text-xl font-semibold text-[#6B8E70]"
                >
                  {maskAmount(summary.netSavingsCentavos)}
                </p>
              </div>
              <div className="text-right text-xs text-[#85877F] dark:text-[#AAAFA5] font-mono-num">
                <p data-testid="kpi-transaction-count">{summary.transactionCount} tx</p>
                <p>{summary.savingsRatePercent === null ? '—' : `${summary.savingsRatePercent}%`}</p>
              </div>
            </div>
          </section>
        );

      case 'upcoming_bills':
        return (
          <section
            key={widgetId}
            aria-label="Upcoming Expenses"
            className="apple-card p-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                  Upcoming Expenses &amp; Bills
                </h2>
                <span className="text-xs text-[#85877F] dark:text-[#AAAFA5] font-mono-num">
                  Total Unpaid:{' '}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {maskAmount(totalUnpaidAmount)}
                  </strong>{' '}
                  ({totalUnpaidCount})
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('future-expenses')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#858B7A] dark:text-[#A6AD98] hover:underline self-start sm:self-center whitespace-nowrap"
              >
                <span>Manage future expenses</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {upcomingList.length === 0 ? (
              <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC]">
                    No upcoming unpaid commitments
                  </p>
                  <p className="mt-1 text-xs text-[#85877F] dark:text-[#AAAFA5]">
                    Record recurring bills, subscriptions, or planned purchases to project your cash flow.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('future-expenses')}
                  className="btn-tactile-secondary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Future Expense</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E0DBD0] dark:divide-[#3A403B]">
                {upcomingList.map((fe) => {
                  const badge = getFutureExpenseBadgeLabel(fe, todayIso);
                  return (
                    <div key={fe.id} className="py-3 flex items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => onEditFutureExpense(fe.id)}
                        className="text-left min-w-0 flex-1 hover:underline flex items-center gap-3"
                      >
                        <CategoryBadge category={fe.category} categories={categories} showLabel={false} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC] truncate">
                            {fe.description}
                          </p>
                          <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">
                            {formatDateDisplay(fe.expectedPaymentDate)} · {fe.category} · {badge}
                          </p>
                        </div>
                      </button>
                      <span className="font-mono-num text-sm font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                        {maskAmount(fe.expectedAmountCentavos)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );

      case 'monthly_summary':
      case 'spending_breakdown':
        // Render pair together if they appear adjacently or single
        return (
          <div key={widgetId} className="apple-card p-6">
            {widgetId === 'monthly_summary' ? (
              <div>
                <div className="mb-4">
                  <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                    Income vs Actual Expenses
                  </h2>
                  <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">
                    Cash flow across selected date range
                  </p>
                </div>

                {summary.totalIncomeCentavos === 0 && summary.totalExpenseCentavos === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC]">
                      No activity in this date range
                    </p>
                    <p className="mt-1 text-xs text-[#85877F] dark:text-[#AAAFA5]">
                      Record income or expenses to compare cash flow across your selected dates.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-4 text-xs text-[#85877F] dark:text-[#AAAFA5]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#6B8E70]" aria-hidden="true" />
                        Income
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#C86D56]" aria-hidden="true" />
                        Expenses
                      </span>
                    </div>
                    <div className="h-44 flex items-end gap-1.5 overflow-x-auto pt-2 pb-1">
                      {summary.dailySeries.slice(-16).map((d) => {
                        const incPct = maxBarValue > 0 ? Math.round((d.incomeCentavos / maxBarValue) * 100) : 0;
                        const expPct = maxBarValue > 0 ? Math.round((d.expenseCentavos / maxBarValue) * 100) : 0;
                        return (
                          <div key={d.date} className="flex-1 min-w-7 flex flex-col items-center gap-1">
                            <div className="w-full h-32 flex items-end justify-center gap-0.5">
                              <div
                                title={`Income ${formatDateDisplay(d.date)}: ${maskAmount(d.incomeCentavos)}`}
                                style={{ height: `${Math.max(incPct, d.incomeCentavos > 0 ? 6 : 0)}%` }}
                                className="w-2.5 bg-[#6B8E70] rounded-t-sm"
                              />
                              <div
                                title={`Expense ${formatDateDisplay(d.date)}: ${maskAmount(d.expenseCentavos)}`}
                                style={{ height: `${Math.max(expPct, d.expenseCentavos > 0 ? 6 : 0)}%` }}
                                className="w-2.5 bg-[#C86D56] rounded-t-sm"
                              />
                            </div>
                            <span className="text-[10px] font-mono-num text-[#85877F] dark:text-[#AAAFA5] truncate">
                              {formatDateShort(d.date)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <div className="mb-4">
                  <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                    Expense Distribution by Category
                  </h2>
                  <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">Where your money is going</p>
                </div>

                {summary.categoryBreakdown.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC]">No expense categories yet</p>
                    <p className="mt-1 text-xs text-[#85877F] dark:text-[#AAAFA5]">
                      Your spending breakdown by category will appear once expenses are recorded.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {summary.categoryBreakdown.slice(0, 6).map((cat) => {
                      const { color } = getCategoryVisual(cat.category, categories);
                      return (
                        <div key={cat.category} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <CategoryBadge category={cat.category} categories={categories} />
                              <span className="text-[#85877F] dark:text-[#AAAFA5] shrink-0">· {cat.count}</span>
                            </div>
                            <span className="font-mono-num text-[#343A35] dark:text-[#E9E6DC] shrink-0">
                              {maskAmount(cat.amountCentavos)} ({cat.percentage}%)
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#ECE8DE] dark:bg-[#202321] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${Math.min(100, cat.percentage)}%`,
                                backgroundColor: color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );

      case 'recent_transactions':
        return (
          <section key={widgetId} className="apple-card p-6 flex flex-col">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                Recent Activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#858B7A] dark:text-[#A6AD98] hover:underline whitespace-nowrap"
              >
                <span>View all</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentTx.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC]">
                  No transactions in this period
                </p>
                <p className="mt-1 text-xs text-[#85877F] dark:text-[#AAAFA5] max-w-xs">
                  Start by logging your income or recording today&apos;s expenses.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenQuickAdd('income')}
                    className="btn-tactile-secondary text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Income</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenQuickAdd('expense')}
                    className="btn-tactile-primary text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Expense</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#E0DBD0] dark:divide-[#3A403B]">
                {recentTx.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0 flex items-center gap-3">
                      <CategoryBadge category={tx.category} categories={categories} showLabel={false} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC] truncate">
                          {tx.description}
                        </p>
                        <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">
                          {formatDateDisplay(tx.date)} · {tx.category} · {tx.paymentMethod || 'Not Specified'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-mono-num text-sm font-semibold shrink-0 ${
                        tx.txSubtype === 'loan_proceeds'
                          ? 'text-sky-700 dark:text-sky-400'
                          : tx.type === 'income'
                            ? 'text-[#6B8E70]'
                            : 'text-[#C86D56]'
                      }`}
                    >
                      {maskAmount(tx.type === 'income' ? tx.amountCentavos : -tx.amountCentavos, {
                        showSign: true,
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );

      case 'deliveries_summary':
        return (
          <section key={widgetId} className="apple-card p-6 flex flex-col">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#858B7A]" />
                <h2 className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                  Purchases &amp; Deliveries
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('deliveries')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#858B7A] dark:text-[#A6AD98] hover:underline whitespace-nowrap"
              >
                <span>Manage purchases</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {activeDeliveries.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC]">
                  No incoming packages
                </p>
                <p className="mt-1 text-xs text-[#85877F] dark:text-[#AAAFA5] max-w-xs">
                  Track orders across Shopee, TikTok Shop, Lazada, and link them to your expenses.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('deliveries')}
                  className="mt-4 btn-tactile-secondary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Track Purchase</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E0DBD0] dark:divide-[#3A403B]">
                {activeDeliveries.map((d) => {
                  const urgency = getDeliveryUrgency(d, todayIso);
                  const platName = d.platform || 'Shopee';
                  return (
                    <div key={d.id} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0 flex items-center gap-3">
                        <InstitutionLogo
                          institutionKey={getPlatformInstitutionKey(platName)}
                          name={platName}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#343A35] dark:text-[#E9E6DC] truncate">
                            {d.itemName}
                          </p>
                          <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">
                            {platName} · ETA {formatDateDisplay(d.expectedDeliveryDate)} · {d.status} ({urgency}) ·{' '}
                            {d.linkedExpenseId ? 'Recorded' : d.orderPaymentStatus}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-num text-sm font-semibold text-[#343A35] dark:text-[#E9E6DC] shrink-0">
                        {maskAmount(d.amountCentavos)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-6">
      {/* Date Range & Dashboard Controls Header */}
      <section
        aria-label="Date range and layout controls"
        className="apple-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#ECE8DE] dark:bg-[#202321] rounded-xl">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                preset === p.id
                  ? 'bg-[#FAF8F2] dark:bg-[#292E2A] text-[#343A35] dark:text-[#E9E6DC] shadow-xs'
                  : 'text-[#85877F] dark:text-[#AAAFA5] hover:text-[#343A35] dark:hover:text-[#E9E6DC]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#85877F] dark:text-[#AAAFA5]">
          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Custom range start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#202321] font-mono-num text-xs text-[#343A35] dark:text-[#E9E6DC]"
              />
              <span>to</span>
              <input
                type="date"
                aria-label="Custom range end date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#202321] font-mono-num text-xs text-[#343A35] dark:text-[#E9E6DC]"
              />
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECE8DE]/60 dark:bg-[#202321] border border-[#E0DBD0] dark:border-[#3A403B]">
            <Calendar className="w-3.5 h-3.5 text-[#85877F]" />
            <span className="font-mono-num">
              {formatDateDisplay(range.start)} – {formatDateDisplay(range.end)}
            </span>
          </div>

          {/* Privacy Eye Button */}
          <button
            type="button"
            onClick={toggleHideAmounts}
            title={hideAmounts ? 'Show balances' : 'Hide / Mask balances'}
            className="p-2 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#292E2A] text-[#85877F] hover:text-[#343A35] dark:hover:text-[#E9E6DC] transition-colors"
          >
            {hideAmounts ? <EyeOff className="w-4 h-4 text-amber-600" /> : <Eye className="w-4 h-4" />}
          </button>

          {/* Dashboard Customization Button */}
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#FAF8F2] dark:bg-[#292E2A] text-xs font-semibold text-[#343A35] dark:text-[#E9E6DC] hover:bg-[#ECE8DE] dark:hover:bg-[#343A35] transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#858B7A]" />
            <span>Customize</span>
          </button>
        </div>
      </section>

      {/* Render user-customized widgets */}
      <div className="space-y-6">
        {dashboardWidgets.map((widgetId) => renderWidget(widgetId))}
      </div>

      {/* Dashboard Customization Modal */}
      {customizeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customize-dash-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#FAF8F2] dark:bg-[#292E2A] border border-[#E0DBD0] dark:border-[#3A403B] p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#E0DBD0] dark:border-[#3A403B]">
              <div>
                <h3 id="customize-dash-title" className="font-display text-base font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                  Customize Dashboard
                </h3>
                <p className="text-xs text-[#85877F] dark:text-[#AAAFA5]">
                  Show, hide, and reorder widgets to match your workflow.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="p-1.5 rounded-lg text-[#85877F] hover:text-[#343A35] hover:bg-[#ECE8DE] dark:hover:bg-[#202321]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5] uppercase tracking-wider">
                Active Widgets (Order Top to Bottom)
              </p>
              {dashboardWidgets.map((wId, idx) => (
                <div
                  key={wId}
                  className="flex items-center justify-between p-3 rounded-xl border border-[#E0DBD0] dark:border-[#3A403B] bg-[#ECE8DE]/40 dark:bg-[#202321]/40"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                      {WIDGET_TITLES[wId]?.label || wId}
                    </p>
                    <p className="text-[11px] text-[#85877F] dark:text-[#AAAFA5] truncate">
                      {WIDGET_TITLES[wId]?.desc}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveWidget(idx, 'up')}
                      className="p-1 rounded text-[#85877F] hover:text-[#343A35] disabled:opacity-30"
                      title="Move up"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === dashboardWidgets.length - 1}
                      onClick={() => handleMoveWidget(idx, 'down')}
                      className="p-1 rounded text-[#85877F] hover:text-[#343A35] disabled:opacity-30"
                      title="Move down"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleWidget(wId)}
                      className="p-1 rounded text-rose-600 hover:text-rose-700 ml-1"
                      title="Hide widget"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Hidden Widgets List */}
            {DEFAULT_DASHBOARD_WIDGETS.some((w) => !dashboardWidgets.includes(w)) && (
              <div className="mt-5 space-y-2">
                <p className="text-xs font-medium text-[#85877F] dark:text-[#AAAFA5] uppercase tracking-wider">
                  Available Widgets to Add
                </p>
                {DEFAULT_DASHBOARD_WIDGETS.filter((w) => !dashboardWidgets.includes(w)).map((wId) => (
                  <div
                    key={wId}
                    className="flex items-center justify-between p-3 rounded-xl border border-dashed border-[#E0DBD0] dark:border-[#3A403B] bg-transparent"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#343A35] dark:text-[#E9E6DC]">
                        {WIDGET_TITLES[wId]?.label || wId}
                      </p>
                      <p className="text-[11px] text-[#85877F] dark:text-[#AAAFA5] truncate">
                        {WIDGET_TITLES[wId]?.desc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleWidget(wId)}
                      className="btn-tactile-secondary text-xs px-2.5 py-1 min-h-[32px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-[#E0DBD0] dark:border-[#3A403B] flex items-center justify-between">
              <button
                type="button"
                onClick={resetDashboardWidgets}
                className="inline-flex items-center gap-1.5 text-xs text-[#85877F] hover:text-[#343A35] dark:text-[#AAAFA5] dark:hover:text-[#E9E6DC]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore default layout</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="btn-tactile-primary text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
