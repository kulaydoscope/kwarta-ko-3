import { useMemo, useState } from 'react';
import { ArrowLeftRight, CalendarDays, ChevronLeft, ChevronRight, Landmark, Plus, ReceiptText } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCentavos, formatDateDisplay, formatMonthLabel } from '../lib/financeMath';
import type { TransactionType } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import type { NavSection } from './Layout';

interface CalendarViewProps {
  onOpenQuickAdd: (initialType: TransactionType, initialDate?: string) => void;
  onNavigate: (section: NavSection) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function shiftMonthIso(monthIso: string, delta: number): string {
  const [y, m] = monthIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function CalendarView({ onOpenQuickAdd, onNavigate }: CalendarViewProps) {
  const {
    todayIso,
    transactions,
    futureExpenses,
    transfers,
    repayments,
    liabilities,
    accounts,
    categories,
  } = useFinance();

  const [monthIso, setMonthIso] = useState(() => todayIso.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) map.set(a.id, a.name);
    return map;
  }, [accounts]);

  const liabNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of liabilities) map.set(l.id, l.name);
    return map;
  }, [liabilities]);

  const calendarCells = useMemo(() => {
    const [y, m] = monthIso.split('-').map(Number);
    const firstDayOfWeek = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ dateIso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push({ dateIso: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateIso: `${monthIso}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    while (cells.length % 7 !== 0) cells.push({ dateIso: null, dayNum: null });
    return cells;
  }, [monthIso]);

  const dayAggregate = useMemo(() => {
    const map = new Map<
      string,
      {
        incomeCentavos: number;
        expenseCentavos: number;
        loanProceedsCount: number;
        transferCount: number;
        repaymentCount: number;
        dueCount: number;
      }
    >();

    const getBucket = (iso: string) => {
      let b = map.get(iso);
      if (!b) {
        b = { incomeCentavos: 0, expenseCentavos: 0, loanProceedsCount: 0, transferCount: 0, repaymentCount: 0, dueCount: 0 };
        map.set(iso, b);
      }
      return b;
    };

    for (const tx of transactions) {
      if (!tx.date.startsWith(monthIso)) continue;
      const b = getBucket(tx.date);
      if (tx.type === 'income') {
        if (tx.txSubtype === 'loan_proceeds') b.loanProceedsCount += 1;
        else b.incomeCentavos += tx.amountCentavos;
      } else {
        b.expenseCentavos += tx.amountCentavos;
      }
    }
    for (const tr of transfers) {
      if (tr.date.startsWith(monthIso)) getBucket(tr.date).transferCount += 1;
    }
    for (const rep of repayments) {
      if (rep.date.startsWith(monthIso)) getBucket(rep.date).repaymentCount += 1;
    }
    for (const fe of futureExpenses) {
      if (fe.status === 'Pending' && fe.expectedPaymentDate.startsWith(monthIso)) {
        getBucket(fe.expectedPaymentDate).dueCount += 1;
      }
    }
    for (const l of liabilities) {
      if (!l.archived && l.outstandingCentavos > 0 && l.dueDate?.startsWith(monthIso)) {
        getBucket(l.dueDate).dueCount += 1;
      }
    }
    return map;
  }, [monthIso, transactions, transfers, repayments, futureExpenses, liabilities]);

  const monthTotals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let transferTotal = 0;
    let scheduledTotal = 0;
    for (const tx of transactions) {
      if (!tx.date.startsWith(monthIso)) continue;
      if (tx.type === 'income' && tx.txSubtype !== 'loan_proceeds') income += tx.amountCentavos;
      else if (tx.type === 'expense') expense += tx.amountCentavos;
    }
    for (const tr of transfers) {
      if (tr.date.startsWith(monthIso)) transferTotal += tr.amountCentavos;
    }
    for (const fe of futureExpenses) {
      if (fe.status === 'Pending' && fe.expectedPaymentDate.startsWith(monthIso)) scheduledTotal += fe.expectedAmountCentavos;
    }
    return { income, expense, transferTotal, scheduledTotal };
  }, [monthIso, transactions, transfers, futureExpenses]);

  const selectedDayEvents = useMemo(() => {
    const dayTx = transactions.filter((t) => t.date === selectedDate);
    const dayTransfers = transfers.filter((t) => t.date === selectedDate);
    const dayRepayments = repayments.filter((r) => r.date === selectedDate);
    const dayDueFuture = futureExpenses.filter(
      (f) => f.status === 'Pending' && f.expectedPaymentDate === selectedDate
    );
    const dayDueLoans = liabilities.filter(
      (l) => !l.archived && l.outstandingCentavos > 0 && l.dueDate === selectedDate
    );
    return { dayTx, dayTransfers, dayRepayments, dayDueFuture, dayDueLoans };
  }, [selectedDate, transactions, transfers, repayments, futureExpenses, liabilities]);

  const handleJumpToday = () => {
    setMonthIso(todayIso.slice(0, 7));
    setSelectedDate(todayIso);
  };

  return (
    <div className="space-y-6">
      {/* Header & Month Totals */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalendarDays className="w-5 h-5 text-[#00A651]" />
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {formatMonthLabel(monthIso)}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = shiftMonthIso(monthIso, -1);
                setMonthIso(next);
                setSelectedDate(`${next}-01`);
              }}
              aria-label="Previous month"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                const next = shiftMonthIso(monthIso, 1);
                setMonthIso(next);
                setSelectedDate(`${next}-01`);
              }}
              aria-label="Next month"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Month Income</p>
            <p className="font-mono-num text-base font-bold text-emerald-700 dark:text-emerald-400">
              {formatCentavos(monthTotals.income)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Month Expenses</p>
            <p className="font-mono-num text-base font-bold text-rose-700 dark:text-rose-400">
              {formatCentavos(monthTotals.expense)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Transfers Moved</p>
            <p className="font-mono-num text-base font-bold text-slate-800 dark:text-slate-200">
              {formatCentavos(monthTotals.transferTotal)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Scheduled Due</p>
            <p className="font-mono-num text-base font-bold text-amber-600 dark:text-amber-400">
              {formatCentavos(monthTotals.scheduledTotal)}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Monthly Calendar Grid */}
        <section className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-5">
          <div className="grid grid-cols-7 gap-1 mb-2 text-center">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.dateIso || !cell.dayNum) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[58px] sm:min-h-[82px] rounded-lg bg-slate-50/40 dark:bg-slate-950/30"
                  />
                );
              }
              const agg = dayAggregate.get(cell.dateIso);
              const isSelected = selectedDate === cell.dateIso;
              const isToday = todayIso === cell.dateIso;

              return (
                <button
                  key={cell.dateIso}
                  type="button"
                  data-testid={`calendar-day-${cell.dateIso}`}
                  onClick={() => setSelectedDate(cell.dateIso!)}
                  className={`min-h-[58px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'border-[#00A651] bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-[#00A651]'
                      : isToday
                        ? 'border-teal-500/60 bg-teal-50/30 dark:bg-teal-950/20'
                        : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span
                      className={`text-xs font-mono-num font-semibold ${
                        isToday
                          ? 'text-[#00A651]'
                          : isSelected
                            ? 'text-slate-900 dark:text-white'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cell.dayNum}
                    </span>
                    <div className="flex items-center gap-0.5">
                      {agg && agg.incomeCentavos > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00A651] sm:hidden" aria-hidden="true" />
                      )}
                      {agg && agg.expenseCentavos > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 sm:hidden" aria-hidden="true" />
                      )}
                      {agg && agg.dueCount > 0 && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Scheduled due" />
                      )}
                      {agg && (agg.transferCount > 0 || agg.repaymentCount > 0) && (
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500" title="Transfer or repayment" />
                      )}
                    </div>
                  </div>

                  {agg && (
                    <div className="hidden sm:flex flex-col gap-0.5 w-full overflow-hidden">
                      {agg.incomeCentavos > 0 && (
                        <span className="font-mono-num text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                          {formatCentavos(agg.incomeCentavos, { compact: true, showSign: true })}
                        </span>
                      )}
                      {agg.expenseCentavos > 0 && (
                        <span className="font-mono-num text-[10px] font-semibold text-rose-700 dark:text-rose-400 truncate">
                          {formatCentavos(-agg.expenseCentavos, { compact: true })}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Day Detail Drawer / Panel */}
        <section
          aria-label="Selected day details"
          data-testid="calendar-day-detail"
          className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Selected Date</p>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white font-mono-num">
                {formatDateDisplay(selectedDate)}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenQuickAdd('income', selectedDate)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Income</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenQuickAdd('expense', selectedDate)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Expense</span>
              </button>
            </div>
          </div>

          {selectedDayEvents.dayTx.length === 0 &&
          selectedDayEvents.dayTransfers.length === 0 &&
          selectedDayEvents.dayRepayments.length === 0 &&
          selectedDayEvents.dayDueFuture.length === 0 &&
          selectedDayEvents.dayDueLoans.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No transactions, transfers, or due items on this date.
            </p>
          ) : (
            <div className="space-y-4">
              {selectedDayEvents.dayTx.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Transactions</p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedDayEvents.dayTx.map((tx) => (
                      <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <CategoryBadge category={tx.category} categories={categories} showLabel={false} />
                            <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                              {tx.description}
                            </p>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 pl-8">
                            {tx.category} · {tx.paymentMethod || 'Not Specified'}
                            {tx.txSubtype === 'loan_proceeds' ? ' · Loan Proceeds' : ''}
                          </p>
                        </div>
                        <span
                          className={`font-mono-num text-sm font-semibold shrink-0 ${
                            tx.txSubtype === 'loan_proceeds'
                              ? 'text-sky-700 dark:text-sky-400'
                              : tx.type === 'income'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {formatCentavos(tx.type === 'income' ? tx.amountCentavos : -tx.amountCentavos, {
                            showSign: true,
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedDayEvents.dayTransfers.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Fund Transfers</p>
                  {selectedDayEvents.dayTransfers.map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 truncate">
                        <ArrowLeftRight className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                        <span className="truncate">
                          {accountNameById.get(tr.fromAccountId) ?? tr.fromAccountId} →{' '}
                          {accountNameById.get(tr.toAccountId) ?? tr.toAccountId}
                        </span>
                      </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                        {formatCentavos(tr.amountCentavos)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {selectedDayEvents.dayRepayments.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Repayments</p>
                  {selectedDayEvents.dayRepayments.map((rep) => (
                    <div key={rep.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 truncate">
                        <ReceiptText className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">
                          {accountNameById.get(rep.sourceAccountId) ?? rep.sourceAccountId} →{' '}
                          {liabNameById.get(rep.liabilityId) ?? rep.liabilityId}
                        </span>
                      </span>
                      <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                        {formatCentavos(rep.totalCentavos)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {(selectedDayEvents.dayDueFuture.length > 0 || selectedDayEvents.dayDueLoans.length > 0) && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">Scheduled Due Dates</p>
                  {selectedDayEvents.dayDueFuture.map((fe) => (
                    <button
                      key={fe.id}
                      type="button"
                      onClick={() => onNavigate('future-expenses')}
                      className="w-full flex items-center justify-between gap-2 text-xs text-left hover:underline"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">
                        {fe.description} ({fe.category})
                      </span>
                      <span className="font-mono-num font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                        {formatCentavos(fe.expectedAmountCentavos)}
                      </span>
                    </button>
                  ))}
                  {selectedDayEvents.dayDueLoans.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => onNavigate('accounts')}
                      className="w-full flex items-center justify-between gap-2 text-xs text-left hover:underline"
                    >
                      <span className="inline-flex items-center gap-1.5 truncate text-slate-800 dark:text-slate-200">
                        <Landmark className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{l.name} Due</span>
                      </span>
                      <span className="font-mono-num font-semibold text-rose-700 dark:text-rose-400 shrink-0">
                        {formatCentavos(l.outstandingCentavos)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
