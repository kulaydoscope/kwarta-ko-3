import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { generateId, useFinance } from '../context/FinanceContext';
import { formatCentavos } from '../lib/financeMath';
import {
  analyzeBundleAgainstFirestoreSnapshot,
  fetchFirestoreLedgerSnapshot,
  importBundleToFirestore,
} from '../services/firestoreSync';
import {
  clearLegacyLocalDataAfterVerification,
  savePreMigrationRecoveryCopy,
} from '../services/localLegacyStorage';
import type { AmbiguousMatch, LegacyLocalBundle, MigrationVerificationReport } from '../types/finance';

interface MigrationModalProps {
  isOpen: boolean;
  sourceBundle: LegacyLocalBundle | null;
  onClose: () => void;
}

export function MigrationModal({ isOpen, sourceBundle, onClose }: MigrationModalProps) {
  const { user } = useAuth();
  const { reloadFromCloud, refreshLegacyLocalData } = useFinance();

  const [step, setStep] = useState<'review' | 'importing' | 'verified'>('review');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [cloudCounts, setCloudCounts] = useState<{
    transactions: number;
    futureExpenses: number;
    deliveries: number;
    categories: number;
  } | null>(null);
  const [sourceTotals, setSourceTotals] = useState<{
    incomeCentavos: number;
    expenseCentavos: number;
    futureExpectedCentavos: number;
    deliveryCentavos: number;
  } | null>(null);
  const [alreadyByIdCount, setAlreadyByIdCount] = useState(0);
  const [ambiguousMatches, setAmbiguousMatches] = useState<AmbiguousMatch[]>([]);
  const [decisions, setDecisions] = useState<Record<string, 'skip' | 'import_as_new'>>({});
  const [importBudget, setImportBudget] = useState(true);
  const [confirmedOwnership, setConfirmedOwnership] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string>(() => generateId('mig'));
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [report, setReport] = useState<MigrationVerificationReport | null>(null);
  const [cleanupDone, setCleanupDone] = useState(false);

  useEffect(() => {
    if (!isOpen || !sourceBundle || !user) return;
    let active = true;
    setStep('review');
    setAnalyzing(true);
    setAnalysisError(null);
    setConfirmedOwnership(false);
    setReport(null);
    setCleanupDone(false);
    setActiveBatchId(generateId('mig'));

    fetchFirestoreLedgerSnapshot(user.id, user)
      .then((snap) => {
        if (!active) return;
        const analysis = analyzeBundleAgainstFirestoreSnapshot(sourceBundle, snap);
        setCloudCounts({
          transactions: snap.transactions.length,
          futureExpenses: snap.futureExpenses.length,
          deliveries: snap.deliveries.length,
          categories: snap.categories.length,
        });
        setSourceTotals({
          incomeCentavos: sourceBundle.transactions
            .filter((t) => t.type === 'income')
            .reduce((acc, t) => acc + t.amountCentavos, 0),
          expenseCentavos: sourceBundle.transactions
            .filter((t) => t.type === 'expense')
            .reduce((acc, t) => acc + t.amountCentavos, 0),
          futureExpectedCentavos: sourceBundle.futureExpenses.reduce(
            (acc, f) => acc + f.expectedAmountCentavos,
            0
          ),
          deliveryCentavos: sourceBundle.deliveries.reduce((acc, d) => acc + d.amountCentavos, 0),
        });
        setAlreadyByIdCount(
          analysis.alreadyInCloudById.transactions +
            analysis.alreadyInCloudById.futureExpenses +
            analysis.alreadyInCloudById.deliveries +
            analysis.alreadyInCloudById.categories
        );
        setAmbiguousMatches(analysis.ambiguousMatches);
        const initDecisions: Record<string, 'skip' | 'import_as_new'> = {};
        for (const m of analysis.ambiguousMatches) {
          const id = String((m.localRecord as { id: string }).id);
          initDecisions[`${m.localKind}:${id}`] = 'skip';
        }
        setDecisions(initDecisions);
      })
      .catch((err) => {
        if (!active) return;
        setAnalysisError(err instanceof Error ? err.message : 'Unable to analyze local records.');
      })
      .finally(() => {
        if (active) setAnalyzing(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, sourceBundle, user]);

  if (!isOpen || !sourceBundle || !user) return null;

  const totalCloudExisting = cloudCounts
    ? cloudCounts.transactions + cloudCounts.futureExpenses + cloudCounts.deliveries
    : 0;

  const handleStartMigration = async () => {
    if (!confirmedOwnership) return;
    setAnalysisError(null);
    setStep('importing');

    const savedKey = savePreMigrationRecoveryCopy(sourceBundle, activeBatchId);
    setRecoveryKey(savedKey);

    try {
      const latestSnap = await fetchFirestoreLedgerSnapshot(user.id, user);
      const skipAmbiguousKeys = Object.entries(decisions)
        .filter(([, choice]) => choice === 'skip')
        .map(([key]) => key);

      const { report: verified } = await importBundleToFirestore({
        uid: user.id,
        currentSnapshot: latestSnap,
        bundle: sourceBundle,
        batchId: activeBatchId,
        skipAmbiguousKeys,
        importBudgetPreference: importBudget,
      });

      setReport(verified);
      setStep('verified');
      await reloadFromCloud();
    } catch (err) {
      setStep('review');
      setAnalysisError(
        err instanceof Error
          ? `${err.message} You can safely retry; previously imported records will not be duplicated.`
          : 'Migration interrupted. Retry safely to resume.'
      );
    }
  };

  const handleCleanupLegacy = async () => {
    await clearLegacyLocalDataAfterVerification();
    await refreshLegacyLocalData();
    setCleanupDone(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 id="migration-modal-title" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Controlled Cloud Migration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Safely import records from {sourceBundle.sourceName === 'json' ? 'JSON backup' : 'this browser'} into your Firebase cloud account.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close migration wizard"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'review' && (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">Destination Workspace</p>
              <p className="text-slate-600 dark:text-slate-300">
                Profile Name: <strong>{user.trackerOwnerName}</strong>
              </p>
              {cloudCounts && (
                <p className="text-slate-700 dark:text-slate-200 pt-1">
                  {totalCloudExisting === 0
                    ? 'This cloud account currently has 0 existing records.'
                    : `This cloud account already contains ${cloudCounts.transactions} transactions, ${cloudCounts.futureExpenses} future expenses, and ${cloudCounts.deliveries} deliveries. Existing cloud records will be preserved and merged without overwriting.`}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">Source Records Available to Import</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 font-mono-num">
                <div>
                  <p className="text-slate-500">Transactions</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{sourceBundle.transactions.length}</p>
                </div>
                <div>
                  <p className="text-slate-500">Future Expenses</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{sourceBundle.futureExpenses.length}</p>
                </div>
                <div>
                  <p className="text-slate-500">Deliveries</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{sourceBundle.deliveries.length}</p>
                </div>
                <div>
                  <p className="text-slate-500">Already Synced (ID)</p>
                  <p className="text-sm font-bold text-teal-700 dark:text-teal-400">{alreadyByIdCount}</p>
                </div>
              </div>
              {sourceTotals && (
                <p className="text-slate-600 dark:text-slate-300 font-mono-num pt-2 border-t border-slate-100 dark:border-slate-800">
                  Income: {formatCentavos(sourceTotals.incomeCentavos)} · Expenses:{' '}
                  {formatCentavos(sourceTotals.expenseCentavos)} · Planned:{' '}
                  {formatCentavos(sourceTotals.futureExpectedCentavos)}
                </p>
              )}
            </div>

            {ambiguousMatches.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {ambiguousMatches.length} potential duplicate {ambiguousMatches.length === 1 ? 'match' : 'matches'} flagged
                    </p>
                    <p className="opacity-90 mt-0.5">
                      These records have different IDs from existing cloud entries but share the same date, amount, and description. Choose how to handle each one:
                    </p>
                  </div>
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {ambiguousMatches.map((m) => {
                    const id = String((m.localRecord as { id: string }).id);
                    const key = `${m.localKind}:${id}`;
                    return (
                      <div
                        key={key}
                        className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <p className="text-slate-700 dark:text-slate-200">{m.reason}</p>
                        <select
                          aria-label={`Resolution for ${key}`}
                          value={decisions[key] ?? 'skip'}
                          onChange={(e) =>
                            setDecisions((prev) => ({
                              ...prev,
                              [key]: e.target.value as 'skip' | 'import_as_new',
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 shrink-0"
                        >
                          <option value="skip">Skip (Already in Cloud)</option>
                          <option value="import_as_new">Keep Both (Legitimate Repeat)</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {sourceBundle.preferences.monthlyBudgetCentavos != null && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={importBudget}
                  onChange={(e) => setImportBudget(e.target.checked)}
                />
                <span>
                  Import monthly budget ({formatCentavos(sourceBundle.preferences.monthlyBudgetCentavos)})
                </span>
              </label>
            )}

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={confirmedOwnership}
                onChange={(e) => setConfirmedOwnership(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm these local records belong to <strong>{user.trackerOwnerName}</strong>. A recoverable backup copy will be preserved locally before uploading, and original browser data will not be automatically deleted.
              </span>
            </label>

            {analysisError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {analysisError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium min-h-[44px]"
              >
                Not Now
              </button>
              <button
                type="button"
                disabled={analyzing || !confirmedOwnership}
                onClick={handleStartMigration}
                className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold disabled:opacity-50 min-h-[44px]"
              >
                {analyzing ? 'Analyzing...' : 'Import Into This Account'}
              </button>
            </div>
          </div>
        )}

        {step === 'importing' && (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Importing and verifying cloud records...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Original browser data remains preserved while cloud verification runs.
            </p>
          </div>
        )}

        {step === 'verified' && report && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="font-semibold text-sm">
                  {report.verified
                    ? 'Migration verified against Firebase cloud database'
                    : 'Migration finished — review summary below'}
                </p>
                <p>
                  Imported {report.importedCounts.transactions} transactions, {report.importedCounts.futureExpenses}{' '}
                  future expenses, {report.importedCounts.deliveries} deliveries, and{' '}
                  {report.importedCounts.categories} categories.
                  {report.skippedByIdCount > 0 ? ` Skipped ${report.skippedByIdCount} already-synced IDs.` : ''}
                  {report.ambiguousSkippedCount > 0 ? ` Skipped ${report.ambiguousSkippedCount} flagged duplicates.` : ''}
                </p>
                <p className="font-mono-num">
                  Verified cloud totals for batch — Income:{' '}
                  {formatCentavos(report.cloudTotalsForBatch.incomeCentavos)} · Expenses:{' '}
                  {formatCentavos(report.cloudTotalsForBatch.expenseCentavos)} · Relationships intact:{' '}
                  {report.relationshipsIntact ? 'Yes' : 'Check needed'}
                </p>
                {recoveryKey && (
                  <p className="opacity-80">Pre-migration recovery snapshot saved under {recoveryKey}.</p>
                )}
              </div>
            </div>

            {sourceBundle.sourceName !== 'json' && !cleanupDone && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">Original Local Copy Preserved</p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Your legacy browser storage was kept intact. You can clear it manually now that cloud verification passed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCleanupLegacy}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Clear Legacy Browser Copy
                </button>
              </div>
            )}

            {cleanupDone && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Legacy browser copy cleared. Pre-migration snapshot remains available if needed.
              </p>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold min-h-[44px]"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
