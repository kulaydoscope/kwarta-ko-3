import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  centavosToInputString,
  computeBudgetAlert,
  computeMonthlyReport,
  computeOutstandingLiabilitiesSummary,
  computeTotalAvailableFundsCentavos,
  formatCentavos,
  formatMonthLabel,
  parsePesoToCentavos,
} from '../lib/financeMath';
import { CategoryBadge } from './CategoryBadge';

export function ReportsView() {
  const {
    todayIso,
    transactions,
    futureExpenses,
    transfers,
    accounts,
    liabilities,
    categories,
    preferences,
    setMonthlyBudget,
  } = useFinance();

  const [selectedMonth, setSelectedMonth] = useState(() => todayIso.slice(0, 7));
  const [budgetInput, setBudgetInput] = useState(() =>
    preferences.monthlyBudgetCentavos ? centavosToInputString(preferences.monthlyBudgetCentavos) : ''
  );
  const [budgetStatus, setBudgetStatus] = useState<string | null>(null);
  const [budgetError, setBudgetError] = useState<string | null>(null);

  useEffect(() => {
    setBudgetInput(
      preferences.monthlyBudgetCentavos ? centavosToInputString(preferences.monthlyBudgetCentavos) : ''
    );
  }, [preferences.monthlyBudgetCentavos]);

  const report = useMemo(
    () => computeMonthlyReport(transactions, selectedMonth, futureExpenses, todayIso),
    [transactions, selectedMonth, futureExpenses, todayIso]
  );

  const budgetAlert = useMemo(
    () => computeBudgetAlert(preferences.monthlyBudgetCentavos, report.totalExpenseCentavos),
    [preferences.monthlyBudgetCentavos, report.totalExpenseCentavos]
  );

  const totalFunds = useMemo(() => computeTotalAvailableFundsCentavos(accounts), [accounts]);
  const liabSummary = useMemo(() => computeOutstandingLiabilitiesSummary(liabilities), [liabilities]);

  const monthTransfersCentavos = useMemo(
    () =>
      transfers
        .filter((t) => t.date.startsWith(selectedMonth))
        .reduce((acc, t) => acc + t.amountCentavos, 0),
    [transfers, selectedMonth]
  );

  const paymentMethodBreakdown = useMemo(() => {
    const map = new Map<string, { amountCentavos: number; count: number }>();
    for (const tx of transactions) {
      if (tx.type !== 'expense' || !tx.date.startsWith(selectedMonth)) continue;
      const key = tx.paymentMethod || 'Not Specified';
      const cur = map.get(key) ?? { amountCentavos: 0, count: 0 };
      cur.amountCentavos += tx.amountCentavos;
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .map(([method, info]) => ({
        method,
        amountCentavos: info.amountCentavos,
        count: info.count,
        percentage:
          report.totalExpenseCentavos > 0
            ? Math.round((info.amountCentavos / report.totalExpenseCentavos) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.amountCentavos - a.amountCentavos);
  }, [transactions, selectedMonth, report.totalExpenseCentavos]);

  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault();
    setBudgetError(null);
    setBudgetStatus(null);
    const trimmed = budgetInput.trim();
    if (!trimmed) {
      await setMonthlyBudget(null);
      setBudgetStatus('Monthly budget cleared.');
      return;
    }
    const centavos = parsePesoToCentavos(trimmed);
    if (!centavos) {
      setBudgetError('Enter a valid monthly budget greater than ₱0.00.');
      return;
    }
    await setMonthlyBudget(centavos);
    setBudgetStatus(`Monthly budget saved: ${formatCentavos(centavos)}.`);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Monthly Summary — {formatMonthLabel(selectedMonth)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compare actual expenses, planned commitments, account funds, payment methods, and monthly limits.
          </p>
        </div>
        <div>
          <label htmlFor="report-month" className="sr-only">
            Select month
          </label>
          <input
            id="report-month"
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) setSelectedMonth(e.target.value);
            }}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
          />
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Monthly Income</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatCentavos(report.totalIncomeCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {report.incomeChangePercent === null
              ? 'No prior month baseline'
              : `${report.incomeChangePercent >= 0 ? '+' : ''}${report.incomeChangePercent}% vs prior month`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Actual Expenses</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-rose-700 dark:text-rose-400">
            {formatCentavos(report.totalExpenseCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {report.expenseChangePercent === null
              ? 'No prior month baseline'
              : `${report.expenseChangePercent >= 0 ? '+' : ''}${report.expenseChangePercent}% vs prior month`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Unpaid Commitments</p>
          <p className="mt-2 font-mono-num text-xl font-bold text-amber-600 dark:text-amber-400">
            {formatCentavos(report.unpaidFutureExpenseCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {report.isHistoricalMonth ? 'Past month' : 'Pending in period'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Projected Remaining</p>
          <p
            className={`mt-2 font-mono-num text-xl font-bold ${
              report.projectedRemainingBalanceCentavos < 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {formatCentavos(report.projectedRemainingBalanceCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {report.highestSpendingCategory
              ? `Top: ${report.highestSpendingCategory.category}`
              : 'No expenses recorded'}
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Available Funds</p>
          <p className="mt-1.5 font-mono-num text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {formatCentavos(totalFunds)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Live balances across accounts</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">PayLater &amp; Loan Balance</p>
          <p className="mt-1.5 font-mono-num text-lg font-bold text-rose-700 dark:text-rose-400">
            {formatCentavos(liabSummary.totalLiabilitiesCentavos)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Current unpaid principal</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Loan Proceeds (Period)</p>
          <p className="mt-1.5 font-mono-num text-lg font-bold text-sky-700 dark:text-sky-400">
            {formatCentavos(report.loanProceedsCentavos)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Excluded from Total Income</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Internal Transfers (Period)</p>
          <p className="mt-1.5 font-mono-num text-lg font-bold text-slate-800 dark:text-slate-200">
            {formatCentavos(monthTransfersCentavos)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Excluded from Income &amp; Expenses</p>
        </div>
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Monthly Expense Budget Goal
        </h3>
        <form onSubmit={handleSaveBudget} className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <label htmlFor="budget-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Target Monthly Budget (PHP ₱)
            </label>
            <input
              id="budget-input"
              type="text"
              inputMode="decimal"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder="e.g. 25000.00"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
          >
            Save Budget
          </button>
          {preferences.monthlyBudgetCentavos != null && (
            <button
              type="button"
              onClick={async () => {
                setBudgetInput('');
                await setMonthlyBudget(null);
                setBudgetStatus('Monthly budget cleared.');
              }}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
            >
              Clear Budget
            </button>
          )}
        </form>
        {budgetError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{budgetError}</p>}
        {budgetStatus && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{budgetStatus}</p>}

        {budgetAlert && (
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono-num">
              <span>
                Spent {formatCentavos(budgetAlert.spentCentavos)} / {formatCentavos(budgetAlert.budgetCentavos)}
              </span>
              <span>{budgetAlert.percentConsumed}% used</span>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  budgetAlert.level === 'exceeded'
                    ? 'bg-red-600'
                    : budgetAlert.level === 'approaching'
                      ? 'bg-amber-500'
                      : 'bg-[#00A651]'
                }`}
                style={{ width: `${Math.min(100, budgetAlert.percentConsumed)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Category Breakdown
          </h3>
          {report.categoryBreakdown.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
              No expense categories recorded for this month.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.categoryBreakdown.map((c) => (
                <div key={c.category} className="py-2.5 flex items-center justify-between text-sm gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <CategoryBadge category={c.category} categories={categories} />
                    <span className="text-xs text-slate-500 shrink-0">· {c.count} tx</span>
                  </div>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-white shrink-0">
                    {formatCentavos(c.amountCentavos)} ({c.percentage}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Payment Method Breakdown
          </h3>
          {paymentMethodBreakdown.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
              No expenses recorded for this month.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {paymentMethodBreakdown.map((pm) => (
                <div key={pm.method} className="py-2.5 flex items-center justify-between text-sm gap-3">
                  <span className="text-slate-800 dark:text-slate-200 truncate">
                    {pm.method} · <span className="text-xs text-slate-500">{pm.count} tx</span>
                  </span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-white shrink-0">
                    {formatCentavos(pm.amountCentavos)} ({pm.percentage}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
