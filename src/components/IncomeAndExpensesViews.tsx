import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Image as ImageIcon, Landmark, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCentavos, formatDateDisplay, parsePesoToCentavos } from '../lib/financeMath';
import type { TransactionRecord, TransactionType } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { ConfirmModal } from './ConfirmModal';
import { FundingSourceSelect, type FundingSelection } from './FundingSourceSelect';
import { ImageViewerModal } from './ImageViewerModal';

interface LedgerTypeViewProps {
  kind: TransactionType;
  onEditTransaction: (tx: TransactionRecord) => void;
  onNavigateAccounts?: () => void;
}

function TransactionLedgerView({ kind, onEditTransaction, onNavigateAccounts }: LedgerTypeViewProps) {
  const {
    todayIso,
    transactions,
    categories,
    activeIncomeCategories,
    activeExpenseCategories,
    activeAccounts,
    addTransaction,
    deleteTransaction,
    registerAmountTarget,
    unregisterAmountTarget,
    focusAmountTarget,
  } = useFinance();

  const typeCategories = kind === 'income' ? activeIncomeCategories : activeExpenseCategories;
  const defaultAccount = activeAccounts[0];

  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(todayIso);
  const [category, setCategory] = useState(typeCategories[0]?.name ?? '');
  const [funding, setFunding] = useState<FundingSelection>(() =>
    defaultAccount ? { accountId: defaultAccount.id, paymentMethod: defaultAccount.name } : {}
  );
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingTx, setDeletingTx] = useState<TransactionRecord | null>(null);
  const [viewingTx, setViewingTx] = useState<TransactionRecord | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!category && typeCategories[0]) setCategory(typeCategories[0].name);
  }, [typeCategories, category]);

  useEffect(() => {
    if (!funding.accountId && !funding.liabilityId && defaultAccount) {
      setFunding({ accountId: defaultAccount.id, paymentMethod: defaultAccount.name });
    }
  }, [defaultAccount, funding.accountId, funding.liabilityId]);

  useEffect(() => {
    const id = `${kind}-inline-form`;
    registerAmountTarget({
      id,
      label: kind === 'income' ? 'Income Form Amount' : 'Expense Form Amount',
      priority: 1,
      setAmount: (val) => setAmountInput(val),
    });
    return () => unregisterAmountTarget(id);
  }, [kind, registerAmountTarget, unregisterAmountTarget]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => {
        if (t.type !== kind) return false;
        if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
        if (q && !`${t.description} ${t.category} ${t.paymentMethod ?? ''} ${t.notes}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [transactions, kind, categoryFilter, search]);

  const totalCentavos = useMemo(
    () =>
      filtered
        .filter((t) => t.txSubtype !== 'loan_proceeds')
        .reduce((acc, t) => acc + t.amountCentavos, 0),
    [filtered]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      setError('Description is required.');
      return;
    }
    const centavos = parsePesoToCentavos(amountInput);
    if (!centavos) {
      setError('Enter a valid amount greater than ₱0.00.');
      return;
    }
    if (!category) {
      setError('Please select a category.');
      return;
    }
    if (!funding.accountId && !funding.liabilityId) {
      setError(kind === 'income' ? 'Select a receiving account.' : 'Select a payment method / funding source.');
      return;
    }
    setSubmitting(true);
    try {
      await addTransaction({
        type: kind,
        description: trimmedDesc,
        amountCentavos: centavos,
        date,
        category,
        notes,
        paymentMethod: funding.paymentMethod,
        accountId: funding.accountId,
        liabilityId: funding.liabilityId,
      });
      setDescription('');
      setAmountInput('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const titleLabel = kind === 'income' ? 'Income' : 'Expense';

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Add {titleLabel}
        </h2>
        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
          <div className="lg:col-span-2">
            <label htmlFor={`${kind}-desc`} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Description
            </label>
            <input
              id={`${kind}-desc`}
              type="text"
              required
              maxLength={160}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={kind === 'income' ? 'e.g. Salary Payout' : 'e.g. Lunch & Coffee'}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            />
          </div>

          <div>
            <label htmlFor={`${kind}-amt`} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Amount (₱)
            </label>
            <input
              id={`${kind}-amt`}
              type="text"
              inputMode="decimal"
              required
              value={amountInput}
              onFocus={() => focusAmountTarget(`${kind}-inline-form`)}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor={`${kind}-date`} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Date
            </label>
            <input
              id={`${kind}-date`}
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-mono-num"
            />
          </div>

          <div>
            <label htmlFor={`${kind}-cat`} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Category
            </label>
            <select
              id={`${kind}-cat`}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            >
              {typeCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <FundingSourceSelect
            id={`${kind}-funding`}
            label={kind === 'income' ? 'Receiving Account' : 'Payment Method'}
            type={kind}
            accountId={funding.accountId}
            liabilityId={funding.liabilityId}
            paymentMethod={funding.paymentMethod}
            required
            onChange={setFunding}
          />

          <div className="sm:col-span-2 lg:col-span-5">
            <label htmlFor={`${kind}-notes`} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notes <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id={`${kind}-notes`}
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional reference or details"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{submitting ? 'Saving...' : `Add ${titleLabel}`}</span>
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </section>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recorded {titleLabel}s
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'} · Total{' '}
              <strong
                className={
                  kind === 'income'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }
              >
                {formatCentavos(totalCentavos)}
              </strong>
              {kind === 'income' && transactions.some((t) => t.txSubtype === 'loan_proceeds') && (
                <span className="ml-1 text-slate-400">(excludes Loan Proceeds)</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label={`Search ${titleLabel.toLowerCase()} entries`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="w-full sm:w-48 pl-8 pr-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              />
            </div>
            <select
              aria-label={`Filter ${titleLabel.toLowerCase()} by category`}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
            >
              <option value="ALL">All Categories</option>
              {categories
                .filter((c) => c.type === kind)
                .map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No matching {titleLabel.toLowerCase()} records yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((tx) => {
              const isManaged = tx.txSubtype === 'loan_proceeds' || tx.txSubtype === 'repayment_interest';
              const attachmentSrc = tx.attachmentUrl || tx.attachmentDataUrl;
              const thumbBroken = failedThumbIds[tx.id];

              return (
                <div key={tx.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-3">
                    <CategoryBadge category={tx.category} categories={categories} showLabel={false} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {tx.description}
                        {tx.txSubtype === 'loan_proceeds' && (
                          <span className="ml-2 text-xs font-normal text-sky-700 dark:text-sky-400">
                            (Loan Proceeds — Excluded from Income)
                          </span>
                        )}
                        {tx.txSubtype === 'repayment_interest' && (
                          <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">
                            (Repayment Interest &amp; Fees)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatDateDisplay(tx.date)} · {tx.category} · {tx.paymentMethod || 'Not Specified'}
                        {tx.notes ? ` · ${tx.notes}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 shrink-0">
                    {attachmentSrc && (
                      <button
                        type="button"
                        onClick={() => setViewingTx(tx)}
                        aria-label={`View receipt for ${tx.description}`}
                        title="View attached receipt"
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        {!thumbBroken ? (
                          <img
                            src={attachmentSrc}
                            alt=""
                            onError={() => setFailedThumbIds((prev) => ({ ...prev, [tx.id]: true }))}
                            className="w-5 h-5 rounded object-cover border border-slate-200 dark:border-slate-600"
                          />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        )}
                        <span>Receipt</span>
                      </button>
                    )}

                    <span
                      className={`font-mono-num text-sm font-semibold ${
                        tx.txSubtype === 'loan_proceeds'
                          ? 'text-sky-700 dark:text-sky-400'
                          : kind === 'income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {formatCentavos(tx.amountCentavos)}
                    </span>
                    {isManaged ? (
                      onNavigateAccounts ? (
                        <button
                          type="button"
                          onClick={onNavigateAccounts}
                          title="Managed in Accounts & Financing"
                          className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Landmark className="w-3 h-3" />
                          <span>Accounts</span>
                        </button>
                      ) : null
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label={`Edit ${tx.description}`}
                          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:text-teal-400 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTx(tx)}
                          aria-label={`Delete ${tx.description}`}
                          className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={deletingTx !== null}
        title={`Delete ${titleLabel}`}
        message={
          deletingTx
            ? `Delete "${deletingTx.description}" (${formatCentavos(deletingTx.amountCentavos)})? This will reconcile your account balance and update your cloud ledger.`
            : ''
        }
        onClose={() => setDeletingTx(null)}
        actions={[
          { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingTx(null) },
          {
            label: 'Delete',
            variant: 'danger',
            onClick: async () => {
              if (!deletingTx) return;
              const id = deletingTx.id;
              setDeletingTx(null);
              await deleteTransaction(id);
            },
          },
        ]}
      />

      <ImageViewerModal
        isOpen={viewingTx !== null}
        imageUrl={viewingTx ? viewingTx.attachmentUrl || viewingTx.attachmentDataUrl || null : null}
        title={viewingTx?.description ?? 'Receipt'}
        subtitle={
          viewingTx
            ? `${formatDateDisplay(viewingTx.date)} · ${formatCentavos(viewingTx.amountCentavos)}`
            : undefined
        }
        onClose={() => setViewingTx(null)}
      />
    </div>
  );
}

export function IncomeView({
  onEditTransaction,
  onNavigateAccounts,
}: {
  onEditTransaction: (tx: TransactionRecord) => void;
  onNavigateAccounts?: () => void;
}) {
  return (
    <TransactionLedgerView
      kind="income"
      onEditTransaction={onEditTransaction}
      onNavigateAccounts={onNavigateAccounts}
    />
  );
}

export function ExpensesView({
  onEditTransaction,
  onNavigateAccounts,
}: {
  onEditTransaction: (tx: TransactionRecord) => void;
  onNavigateAccounts?: () => void;
}) {
  return (
    <TransactionLedgerView
      kind="expense"
      onEditTransaction={onEditTransaction}
      onNavigateAccounts={onNavigateAccounts}
    />
  );
}
