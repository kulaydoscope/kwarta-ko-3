import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCentavos } from '../lib/financeMath';

interface ConflictModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function summarizeRecord(rec: Record<string, unknown> | null): string {
  if (!rec) return 'Deleted on another device';
  const desc = (rec.description as string) || (rec.itemName as string) || 'Record';
  const amt =
    typeof rec.amountCentavos === 'number'
      ? formatCentavos(rec.amountCentavos)
      : typeof rec.expectedAmountCentavos === 'number'
        ? formatCentavos(rec.expectedAmountCentavos)
        : '';
  const date = (rec.date as string) || (rec.expectedPaymentDate as string) || (rec.expectedDeliveryDate as string) || '';
  const status = (rec.status as string) || '';
  return [desc, amt, date, status].filter(Boolean).join(' · ');
}

export function ConflictModal({ isOpen, onClose }: ConflictModalProps) {
  const { conflicts, resolveConflict } = useFinance();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || conflicts.length === 0) return null;

  const active = conflicts[0];

  const handleResolve = async (strategy: 'keep_server' | 'overwrite_server' | 'save_copy') => {
    setError(null);
    setBusyId(active.id);
    try {
      await resolveConflict(active.id, strategy);
      if (conflicts.length <= 1) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve conflict.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <h2 id="conflict-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Resolve Simultaneous Edit Conflict ({conflicts.length} remaining)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Another session modified this {active.kind} before your edit reached the cloud.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close conflict dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-slate-950">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Your Local Edit</p>
            <p className="mt-2 text-sm text-slate-900 dark:text-white break-words">
              {active.action === 'delete' ? 'Delete record' : summarizeRecord(active.clientDraft)}
            </p>
          </div>

          <div className="rounded-lg border border-teal-200 dark:border-teal-900 p-4 bg-teal-50/50 dark:bg-teal-950/30">
            <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">Latest Cloud Version</p>
            <p className="mt-2 text-sm text-slate-900 dark:text-white break-words">
              {active.serverDeleted ? 'Deleted on another device' : summarizeRecord(active.serverRecord)}
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => handleResolve('keep_server')}
            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Keep Cloud Version
          </button>
          {active.action !== 'delete' && (active.kind === 'transaction' || active.kind === 'futureExpense' || active.kind === 'delivery') && (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => handleResolve('save_copy')}
              className="px-3.5 py-2 rounded-lg border border-teal-600 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50"
            >
              Save Both (Keep Both Entries)
            </button>
          )}
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => handleResolve('overwrite_server')}
            className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
          >
            Overwrite with My Edit
          </button>
        </div>
      </div>
    </div>
  );
}
