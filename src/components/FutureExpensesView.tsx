import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Ban, CheckCircle2, Pencil, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  centavosToInputString,
  formatCentavos,
  formatDateDisplay,
  getFutureExpenseBadgeLabel,
  getFutureExpenseBucket,
  parsePesoToCentavos,
} from '../lib/financeMath';
import type { FutureExpenseRecord } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { ConfirmModal } from './ConfirmModal';
import { FundingSourceSelect, type FundingSelection } from './FundingSourceSelect';

interface FutureExpensesViewProps {
  initialEditingId: string | null;
  onClearInitialEditing: () => void;
}

export function FutureExpensesView({
  initialEditingId,
  onClearInitialEditing,
}: FutureExpensesViewProps) {
  const {
    todayIso,
    futureExpenses,
    categories,
    activeExpenseCategories,
    activeAccounts,
    addFutureExpense,
    updateFutureExpense,
    markFutureExpenseAsPaid,
    markFutureExpenseAsUnpaid,
    cancelFutureExpense,
    reopenFutureExpense,
    deleteFutureExpense,
    registerAmountTarget,
    unregisterAmountTarget,
    focusAmountTarget,
  } = useFinance();

  const defaultAccount = activeAccounts[0];

  const [editingItem, setEditingItem] = useState<FutureExpenseRecord | null>(null);
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [expectedDate, setExpectedDate] = useState(todayIso);
  const [category, setCategory] = useState(activeExpenseCategories[0]?.name ?? 'Bills & Utilities');
  const [funding, setFunding] = useState<FundingSelection>({});
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [payingItem, setPayingItem] = useState<FutureExpenseRecord | null>(null);
  const [actualAmountInput, setActualAmountInput] = useState('');
  const [actualDateInput, setActualDateInput] = useState(todayIso);
  const [payFunding, setPayFunding] = useState<FundingSelection>({});
  const [payErr, setPayErr] = useState<string | null>(null);
  const [deletingItem, setDeletingItem] = useState<FutureExpenseRecord | null>(null);

  useEffect(() => {
    registerAmountTarget({
      id: 'future-expense-form',
      label: 'Future Expense Amount',
      priority: 1,
      setAmount: (val) => setAmountInput(val),
    });
    return () => unregisterAmountTarget('future-expense-form');
  }, [registerAmountTarget, unregisterAmountTarget]);

  useEffect(() => {
    if (!initialEditingId) return;
    const match = futureExpenses.find((f) => f.id === initialEditingId);
    if (match) {
      setEditingItem(match);
      setDescription(match.description);
      setAmountInput(centavosToInputString(match.expectedAmountCentavos));
      setExpectedDate(match.expectedPaymentDate);
      setCategory(match.category);
      setFunding({
        accountId: match.accountId,
        liabilityId: match.liabilityId,
        paymentMethod: match.paymentMethod,
      });
      setNotes(match.notes);
    }
    onClearInitialEditing();
  }, [initialEditingId, futureExpenses, onClearInitialEditing]);

  const resetForm = () => {
    setEditingItem(null);
    setDescription('');
    setAmountInput('');
    setExpectedDate(todayIso);
    setCategory(activeExpenseCategories[0]?.name ?? 'Bills & Utilities');
    setFunding({});
    setNotes('');
    setError(null);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return futureExpenses
      .filter((fe) => {
        if (statusFilter !== 'ALL' && getFutureExpenseBucket(fe, todayIso) !== statusFilter) return false;
        if (q && !`${fe.description} ${fe.category} ${fe.paymentMethod ?? ''} ${fe.notes}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const rank = (s: string) => (s === 'Pending' ? 0 : s === 'Paid' ? 1 : 2);
        const rDiff = rank(a.status) - rank(b.status);
        return rDiff !== 0
          ? rDiff
          : a.expectedPaymentDate.localeCompare(b.expectedPaymentDate) ||
              b.createdAt.localeCompare(a.createdAt);
      });
  }, [futureExpenses, statusFilter, search, todayIso]);

  const totalPendingCentavos = useMemo(
    () =>
      futureExpenses
        .filter((f) => f.status === 'Pending')
        .reduce((acc, f) => acc + f.expectedAmountCentavos, 0),
    [futureExpenses]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!description.trim()) {
      setError('Description is required.');
      return;
    }
    const centavos = parsePesoToCentavos(amountInput);
    if (!centavos) {
      setError('Enter a valid expected amount greater than ₱0.00.');
      return;
    }
    setSubmitting(true);
    try {
      if (editingItem) {
        await updateFutureExpense(editingItem.id, {
          description: description.trim(),
          expectedAmountCentavos: centavos,
          expectedPaymentDate: expectedDate,
          category,
          notes,
          paymentMethod: funding.paymentMethod,
          accountId: funding.accountId,
          liabilityId: funding.liabilityId,
        });
      } else {
        await addFutureExpense({
          description: description.trim(),
          expectedAmountCentavos: centavos,
          expectedPaymentDate: expectedDate,
          category,
          notes,
          paymentMethod: funding.paymentMethod,
          accountId: funding.accountId,
          liabilityId: funding.liabilityId,
        });
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save future expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPaid = async (e: FormEvent) => {
    e.preventDefault();
    if (!payingItem) return;
    setPayErr(null);
    const centavos = parsePesoToCentavos(actualAmountInput);
    if (!centavos) {
      setPayErr('Enter a valid paid amount greater than ₱0.00.');
      return;
    }
    if (!payFunding.accountId && !payFunding.liabilityId) {
      setPayErr('Please select the payment method / funding source.');
      return;
    }
    const item = payingItem;
    setPayingItem(null);
    await markFutureExpenseAsPaid(item.id, centavos, actualDateInput || todayIso, payFunding);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {editingItem ? 'Edit Future Expense' : 'Add Future Expense'}
          </h2>
          {editingItem && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
          <div className="lg:col-span-2">
            <label htmlFor="fe-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Description
            </label>
            <input
              id="fe-desc"
              type="text"
              required
              maxLength={160}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Meralco Bill or Online Order"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label htmlFor="fe-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Expected Amount (₱)
            </label>
            <input
              id="fe-amt"
              type="text"
              inputMode="decimal"
              required
              value={amountInput}
              onFocus={() => focusAmountTarget('future-expense-form')}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="fe-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Expected Date
            </label>
            <input
              id="fe-date"
              type="date"
              required
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="fe-cat" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Category
            </label>
            <select
              id="fe-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {activeExpenseCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              {!activeExpenseCategories.some((c) => c.name === category) && (
                <option value={category}>{category}</option>
              )}
            </select>
          </div>

          <FundingSourceSelect
            id="fe-funding"
            label="Expected Method (optional)"
            type="expense"
            accountId={funding.accountId}
            liabilityId={funding.liabilityId}
            paymentMethod={funding.paymentMethod}
            allowEmpty
            emptyLabel="Decide When Paying"
            onChange={setFunding}
          />

          <div className="sm:col-span-2 lg:col-span-5">
            <label htmlFor="fe-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notes <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="fe-notes"
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional due notes"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{submitting ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Commitment'}</span>
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Scheduled Commitments
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              Unpaid Total:{' '}
              <strong className="text-amber-600 dark:text-amber-400">
                {formatCentavos(totalPendingCentavos)}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search future expenses"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="pl-8 pr-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              aria-label="Filter future expenses by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="Overdue">Overdue</option>
              <option value="Due Today">Due Today</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Paid">Paid</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No future expenses match this filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((fe) => {
              const badge = getFutureExpenseBadgeLabel(fe, todayIso);
              return (
                <div key={fe.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-3">
                    <CategoryBadge category={fe.category} categories={categories} showLabel={false} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{fe.description}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Due {formatDateDisplay(fe.expectedPaymentDate)} · {fe.category} · {badge}
                        {fe.paymentMethod ? ` · ${fe.paymentMethod}` : ''}
                        {fe.status === 'Paid' && fe.actualPaymentDate
                          ? ` · Paid ${formatDateDisplay(fe.actualPaymentDate)}`
                          : ''}
                        {fe.notes ? ` · ${fe.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono-num text-sm font-semibold text-amber-600 dark:text-amber-400 mr-2">
                      {formatCentavos(fe.actualAmountCentavos ?? fe.expectedAmountCentavos)}
                    </span>

                    {fe.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPayingItem(fe);
                            setActualAmountInput(centavosToInputString(fe.expectedAmountCentavos));
                            setActualDateInput(todayIso);
                            setPayErr(null);
                            if (fe.accountId || fe.liabilityId) {
                              setPayFunding({
                                accountId: fe.accountId,
                                liabilityId: fe.liabilityId,
                                paymentMethod: fe.paymentMethod,
                              });
                            } else if (defaultAccount) {
                              setPayFunding({ accountId: defaultAccount.id, paymentMethod: defaultAccount.name });
                            } else {
                              setPayFunding({});
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-medium whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Paid</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItem(fe);
                            setDescription(fe.description);
                            setAmountInput(centavosToInputString(fe.expectedAmountCentavos));
                            setExpectedDate(fe.expectedPaymentDate);
                            setCategory(fe.category);
                            setFunding({
                              accountId: fe.accountId,
                              liabilityId: fe.liabilityId,
                              paymentMethod: fe.paymentMethod,
                            });
                            setNotes(fe.notes);
                          }}
                          aria-label={`Edit ${fe.description}`}
                          className="p-2 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => cancelFutureExpense(fe.id)}
                          aria-label={`Cancel ${fe.description}`}
                          title="Cancel commitment"
                          className="p-2 rounded-md text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {fe.status === 'Paid' && (
                      <button
                        type="button"
                        onClick={() => markFutureExpenseAsUnpaid(fe.id, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Mark Unpaid</span>
                      </button>
                    )}

                    {fe.status === 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => reopenFutureExpense(fe.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeletingItem(fe)}
                      aria-label={`Delete ${fe.description}`}
                      className="p-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {payingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mark-paid-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="mark-paid-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Record Payment for {payingItem.description}
              </h3>
              <button
                type="button"
                onClick={() => setPayingItem(null)}
                aria-label="Close payment dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmPaid} className="mt-4 space-y-4">
              <div>
                <label htmlFor="paid-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Actual Paid Amount (₱)
                </label>
                <input
                  id="paid-amt"
                  type="text"
                  inputMode="decimal"
                  required
                  value={actualAmountInput}
                  onChange={(e) => setActualAmountInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="paid-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Actual Payment Date
                </label>
                <input
                  id="paid-date"
                  type="date"
                  required
                  value={actualDateInput}
                  onChange={(e) => setActualDateInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
              <FundingSourceSelect
                id="paid-funding"
                label="Paid From Account / PayLater"
                type="expense"
                accountId={payFunding.accountId}
                liabilityId={payFunding.liabilityId}
                paymentMethod={payFunding.paymentMethod}
                required
                onChange={setPayFunding}
              />
              {payErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{payErr}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold"
                >
                  Confirm Paid Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={deletingItem !== null}
        title="Delete Future Expense"
        message={
          deletingItem?.linkedExpenseId
            ? `Delete "${deletingItem.description}"? You can also delete its linked paid expense transaction or keep that transaction.`
            : `Delete "${deletingItem?.description ?? ''}"?`
        }
        onClose={() => setDeletingItem(null)}
        actions={
          deletingItem?.linkedExpenseId
            ? [
                { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingItem(null) },
                {
                  label: 'Delete Only Commitment',
                  variant: 'secondary',
                  onClick: async () => {
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteFutureExpense(id, false);
                  },
                },
                {
                  label: 'Delete Both',
                  variant: 'danger',
                  onClick: async () => {
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteFutureExpense(id, true);
                  },
                },
              ]
            : [
                { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingItem(null) },
                {
                  label: 'Delete',
                  variant: 'danger',
                  onClick: async () => {
                    if (!deletingItem) return;
                    const id = deletingItem.id;
                    setDeletingItem(null);
                    await deleteFutureExpense(id, true);
                  },
                },
              ]
        }
      />
    </div>
  );
}
