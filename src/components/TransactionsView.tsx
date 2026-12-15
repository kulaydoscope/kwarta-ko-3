import { useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Landmark, Pencil, Search, Trash2 } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCentavos, formatDateDisplay, transactionsToCsv } from '../lib/financeMath';
import type { TransactionRecord } from '../types/finance';
import { CategoryBadge } from './CategoryBadge';
import { ConfirmModal } from './ConfirmModal';
import { ImageViewerModal } from './ImageViewerModal';

export function TransactionsView({
  onEditTransaction,
  onNavigateAccounts,
}: {
  onEditTransaction: (tx: TransactionRecord) => void;
  onNavigateAccounts?: () => void;
}) {
  const { transactions, categories, accounts, liabilities, deleteTransaction } = useFinance();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'income' | 'expense'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [deletingTx, setDeletingTx] = useState<TransactionRecord | null>(null);
  const [viewingTx, setViewingTx] = useState<TransactionRecord | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const paymentOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: 'UNSPECIFIED', label: 'Not Specified (Legacy)' },
    ];
    for (const a of accounts) opts.push({ value: `acc:${a.id}`, label: a.name });
    for (const l of liabilities) opts.push({ value: `liab:${l.id}`, label: l.name });
    return opts;
  }, [accounts, liabilities]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => {
        if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
        if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
        if (paymentFilter === 'UNSPECIFIED') {
          if (t.accountId || t.liabilityId) return false;
        } else if (paymentFilter.startsWith('acc:')) {
          if (t.accountId !== paymentFilter.slice(4)) return false;
        } else if (paymentFilter.startsWith('liab:')) {
          if (t.liabilityId !== paymentFilter.slice(5)) return false;
        }
        if (
          q &&
          !`${t.description} ${t.category} ${t.paymentMethod ?? ''} ${t.notes}`.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [transactions, typeFilter, categoryFilter, paymentFilter, search]);

  const handleExportCsv = () => {
    const csv = transactionsToCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kwartako-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderAttachmentButton = (tx: TransactionRecord) => {
    const src = tx.attachmentUrl || tx.attachmentDataUrl;
    if (!src) return null;
    const thumbBroken = failedThumbIds[tx.id];
    return (
      <button
        type="button"
        onClick={() => setViewingTx(tx)}
        aria-label={`View receipt for ${tx.description}`}
        title="View attached receipt"
        className="inline-flex items-center gap-1.5 min-h-[36px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors shrink-0"
      >
        {!thumbBroken ? (
          <img
            src={src}
            alt=""
            onError={() => setFailedThumbIds((prev) => ({ ...prev, [tx.id]: true }))}
            className="w-5 h-5 rounded object-cover border border-slate-200 dark:border-slate-600"
          />
        ) : (
          <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
        )}
        <span>Receipt</span>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              All Recorded Transactions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              {filtered.length} {filtered.length === 1 ? 'record' : 'records'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
            <div className="relative sm:w-auto">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search transactions"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search description, notes..."
                className="w-full sm:w-56 pl-8 pr-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex gap-2">
              <select
                aria-label="Filter by transaction type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'income' | 'expense')}
                className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              >
                <option value="ALL">All Types</option>
                <option value="income">Income Only</option>
                <option value="expense">Expenses Only</option>
              </select>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filter by payment method"
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="flex-1 sm:flex-none px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
              >
                <option value="ALL">All Payment Methods</option>
                {paymentOptions.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No transactions found.
          </div>
        ) : (
          <>
            {/* Mobile iPhone card layout */}
            <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tx) => {
                const isManaged = tx.txSubtype === 'loan_proceeds' || tx.txSubtype === 'repayment_interest';
                const attachmentBtn = renderAttachmentButton(tx);
                return (
                  <div key={tx.id} className="py-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white break-words">
                          {tx.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className="font-mono-num">{formatDateDisplay(tx.date)}</span> ·{' '}
                          {tx.paymentMethod || 'Not Specified'}
                        </p>
                      </div>
                      <span
                        className={`font-mono-num text-sm font-bold shrink-0 ${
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

                    {tx.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{tx.notes}</p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <CategoryBadge category={tx.category} categories={categories} />
                        {attachmentBtn}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isManaged ? (
                          onNavigateAccounts ? (
                            <button
                              type="button"
                              onClick={onNavigateAccounts}
                              className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                            >
                              <Landmark className="w-3.5 h-3.5" />
                              <span>Accounts</span>
                            </button>
                          ) : null
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              aria-label={`Edit ${tx.description}`}
                              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-slate-500 hover:text-teal-700 dark:hover:text-teal-400"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTx(tx)}
                              aria-label={`Delete ${tx.description}`}
                              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop & tablet table layout */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Description</th>
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 pr-4 font-medium">Method</th>
                    <th className="py-2.5 pr-4 font-medium">Receipt</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((tx) => {
                    const isManaged = tx.txSubtype === 'loan_proceeds' || tx.txSubtype === 'repayment_interest';
                    const attachmentBtn = renderAttachmentButton(tx);
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-4 font-mono-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatDateDisplay(tx.date)}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-900 dark:text-white">
                            {tx.description}
                            {tx.txSubtype === 'loan_proceeds' && (
                              <span className="ml-2 text-xs font-normal text-sky-700 dark:text-sky-400">
                                · Loan Proceeds (Excluded from Income)
                              </span>
                            )}
                            {tx.txSubtype === 'repayment_interest' && (
                              <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">
                                · Interest &amp; Fees
                              </span>
                            )}
                          </p>
                          {tx.notes && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-md">{tx.notes}</p>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-xs whitespace-nowrap">
                          <CategoryBadge category={tx.category} categories={categories} />
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {tx.paymentMethod || 'Not Specified'}
                        </td>
                        <td className="py-3 pr-4 text-xs whitespace-nowrap">
                          {attachmentBtn ?? <span className="text-slate-300 dark:text-slate-600">—</span>}
                        </td>
                        <td
                          className={`py-3 pr-4 font-mono-num font-semibold text-right whitespace-nowrap ${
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
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {isManaged ? (
                            onNavigateAccounts ? (
                              <button
                                type="button"
                                onClick={onNavigateAccounts}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Landmark className="w-3 h-3" />
                                <span>Managed in Accounts</span>
                              </button>
                            ) : null
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onEditTransaction(tx)}
                                aria-label={`Edit ${tx.description}`}
                                className="p-2 rounded-md text-slate-400 hover:text-teal-700 dark:hover:text-teal-400"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingTx(tx)}
                                aria-label={`Delete ${tx.description}`}
                                className="p-2 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <ConfirmModal
        isOpen={deletingTx !== null}
        title="Delete Transaction"
        message={
          deletingTx
            ? `Delete "${deletingTx.description}" (${formatCentavos(deletingTx.amountCentavos)})?`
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
