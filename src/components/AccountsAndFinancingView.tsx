import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Image as ImageIcon,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { generateId, useFinance } from '../context/FinanceContext';
import { CATEGORY_ICON_MAP, SELECTABLE_CATEGORY_ICONS, SUBTLE_CATEGORY_COLORS } from '../lib/categoryIcons';
import {
  centavosToInputString,
  computeNetFinancialPosition,
  computeOutstandingLiabilitiesSummary,
  computeTotalAvailableFundsCentavos,
  formatCentavos,
  formatDateDisplay,
  parsePesoToCentavos,
} from '../lib/financeMath';
import {
  deleteStorageObjectByPath,
  uploadImageToStorage,
  validateImageFile,
} from '../services/firebaseStorage';
import type {
  FinancialAccountKind,
  FinancialAccountRecord,
  FundTransferRecord,
  LiabilityAccountRecord,
  RepaymentRecord,
} from '../types/finance';
import { ConfirmModal } from './ConfirmModal';
import { ImageViewerModal } from './ImageViewerModal';
import { InstitutionLogo } from './InstitutionLogo';

export function AccountsAndFinancingView() {
  const { user } = useAuth();
  const {
    todayIso,
    accounts,
    activeAccounts,
    liabilities,
    transfers,
    adjustments,
    repayments,
    addAccount,
    updateAccount,
    adjustAccountBalance,
    addTransfer,
    deleteTransfer,
    addLiability,
    updateLiability,
    deleteLiability,
    recordRepayment,
    updateRepayment,
    deleteRepayment,
  } = useFinance();

  const [showArchivedAccounts, setShowArchivedAccounts] = useState(false);

  // Add/Edit Account modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccountRecord | null>(null);
  const [draftAccId, setDraftAccId] = useState('');
  const [accName, setAccName] = useState('');
  const [accKind, setAccKind] = useState<FinancialAccountKind>('bank');
  const [accStartBalance, setAccStartBalance] = useState('0.00');
  const [accIconKey, setAccIconKey] = useState('wallet');
  const [accColor, setAccColor] = useState<string>(SUBTLE_CATEGORY_COLORS[1]);
  const [accCustomImgUrl, setAccCustomImgUrl] = useState<string>('');
  const [accCustomImgPath, setAccCustomImgPath] = useState<string>('');
  const [accCustomImgDataUrl, setAccCustomImgDataUrl] = useState<string>('');
  const [accCustomImgRemoved, setAccCustomImgRemoved] = useState(false);
  const [accUploadingLogo, setAccUploadingLogo] = useState(false);
  const [accLogoProgress, setAccLogoProgress] = useState(0);
  const [accLastFailedLogo, setAccLastFailedLogo] = useState<File | null>(null);
  const [accError, setAccError] = useState<string | null>(null);
  const [accSaving, setAccSaving] = useState(false);
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const sessionAccLogoPathsRef = useRef<string[]>([]);

  // Image lightbox state (transfer receipts or custom logos)
  const [viewingTransfer, setViewingTransfer] = useState<FundTransferRecord | null>(null);
  const [failedTransferThumbs, setFailedTransferThumbs] = useState<Record<string, boolean>>({});

  // Adjust Balance modal
  const [adjustingAccount, setAdjustingAccount] = useState<FinancialAccountRecord | null>(null);
  const [adjBalanceInput, setAdjBalanceInput] = useState('');
  const [adjDate, setAdjDate] = useState(todayIso);
  const [adjReason, setAdjReason] = useState('Manual balance reconciliation');
  const [adjErr, setAdjErr] = useState<string | null>(null);

  // Transfer form
  const [trFromId, setTrFromId] = useState(() => activeAccounts[0]?.id ?? 'acc-cash');
  const [trToId, setTrToId] = useState(() => activeAccounts[1]?.id ?? activeAccounts[0]?.id ?? 'acc-bpi');
  const [trAmountInput, setTrAmountInput] = useState('');
  const [trDate, setTrDate] = useState(todayIso);
  const [trNotes, setTrNotes] = useState('');
  const [trErr, setTrErr] = useState<string | null>(null);
  const [trSaving, setTrSaving] = useState(false);

  // Add/Edit Liability (Loan or PayLater)
  const [liabModalMode, setLiabModalMode] = useState<'loan' | 'paylater' | null>(null);
  const [editingLiab, setEditingLiab] = useState<LiabilityAccountRecord | null>(null);
  const [liabName, setLiabName] = useState('');
  const [liabPrincipalInput, setLiabPrincipalInput] = useState('');
  const [liabDepositAccId, setLiabDepositAccId] = useState(() => activeAccounts[0]?.id ?? 'acc-bpi');
  const [liabProceedsDate, setLiabProceedsDate] = useState(todayIso);
  const [liabDueDate, setLiabDueDate] = useState('');
  const [liabInstallment, setLiabInstallment] = useState('');
  const [liabCreditLimitInput, setLiabCreditLimitInput] = useState('');
  const [liabNotes, setLiabNotes] = useState('');
  const [liabErr, setLiabErr] = useState<string | null>(null);
  const [liabSaving, setLiabSaving] = useState(false);

  // Repayment modal (new or edit)
  const [repayModalOpen, setRepayModalOpen] = useState(false);
  const [editingRepayment, setEditingRepayment] = useState<RepaymentRecord | null>(null);
  const [repLiabId, setRepLiabId] = useState('');
  const [repSourceId, setRepSourceId] = useState(() => activeAccounts[0]?.id ?? 'acc-cash');
  const [repPrincipalInput, setRepPrincipalInput] = useState('');
  const [repInterestInput, setRepInterestInput] = useState('0.00');
  const [repDate, setRepDate] = useState(todayIso);
  const [repRef, setRepRef] = useState('');
  const [repNotes, setRepNotes] = useState('');
  const [repErr, setRepErr] = useState<string | null>(null);
  const [repSaving, setRepSaving] = useState(false);

  // Delete confirms
  const [deletingTransferId, setDeletingTransferId] = useState<string | null>(null);
  const [deletingLiab, setDeletingLiab] = useState<LiabilityAccountRecord | null>(null);
  const [deletingRepay, setDeletingRepay] = useState<RepaymentRecord | null>(null);

  const totalFunds = useMemo(() => computeTotalAvailableFundsCentavos(accounts), [accounts]);
  const liabSummary = useMemo(() => computeOutstandingLiabilitiesSummary(liabilities), [liabilities]);
  const netPosition = useMemo(
    () => computeNetFinancialPosition(accounts, liabilities),
    [accounts, liabilities]
  );

  const visibleAccounts = useMemo(
    () =>
      accounts
        .filter((a) => (showArchivedAccounts ? true : !a.archived))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [accounts, showArchivedAccounts]
  );

  const accountNameById = useMemo(() => {
    const map = new Map<string, FinancialAccountRecord>();
    for (const a of accounts) map.set(a.id, a);
    return map;
  }, [accounts]);

  const liabById = useMemo(() => {
    const map = new Map<string, LiabilityAccountRecord>();
    for (const l of liabilities) map.set(l.id, l);
    return map;
  }, [liabilities]);

  const cleanupAbandonedAccLogos = async (keepPath?: string) => {
    const paths = sessionAccLogoPathsRef.current.filter((p) => p && p !== keepPath);
    sessionAccLogoPathsRef.current = [];
    for (const p of paths) {
      await deleteStorageObjectByPath(p);
    }
  };

  const closeAccountModal = () => {
    if (accSaving) return;
    void cleanupAbandonedAccLogos(editingAccount?.customImageStoragePath);
    setAccountModalOpen(false);
  };

  const openNewAccountModal = () => {
    setEditingAccount(null);
    setDraftAccId(generateId('acc'));
    setAccName('');
    setAccKind('bank');
    setAccStartBalance('0.00');
    setAccIconKey('wallet');
    setAccColor(SUBTLE_CATEGORY_COLORS[1]);
    setAccCustomImgUrl('');
    setAccCustomImgPath('');
    setAccCustomImgDataUrl('');
    setAccCustomImgRemoved(false);
    setAccUploadingLogo(false);
    setAccLogoProgress(0);
    setAccLastFailedLogo(null);
    sessionAccLogoPathsRef.current = [];
    setAccError(null);
    setAccountModalOpen(true);
  };

  const openEditAccountModal = (acc: FinancialAccountRecord) => {
    setEditingAccount(acc);
    setDraftAccId(acc.id);
    setAccName(acc.name);
    setAccKind(acc.kind);
    setAccStartBalance(centavosToInputString(acc.balanceCentavos));
    setAccIconKey(acc.iconKey || 'wallet');
    setAccColor(acc.color || SUBTLE_CATEGORY_COLORS[1]);
    setAccCustomImgUrl(acc.customImageUrl ?? '');
    setAccCustomImgPath(acc.customImageStoragePath ?? '');
    setAccCustomImgDataUrl(acc.customImageDataUrl ?? '');
    setAccCustomImgRemoved(false);
    setAccUploadingLogo(false);
    setAccLogoProgress(0);
    setAccLastFailedLogo(null);
    sessionAccLogoPathsRef.current = [];
    setAccError(null);
    setAccountModalOpen(true);
  };

  const processLogoUpload = async (file: File) => {
    setAccError(null);
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setAccError(validationErr);
      setAccLastFailedLogo(null);
      return;
    }
    if (!user?.id) {
      setAccError('Please sign in again before uploading an account logo.');
      return;
    }
    const recordId = draftAccId || generateId('acc');
    if (!draftAccId) setDraftAccId(recordId);

    setAccUploadingLogo(true);
    setAccLogoProgress(5);
    setAccLastFailedLogo(file);
    try {
      const result = await uploadImageToStorage({
        uid: user.id,
        scope: 'accounts',
        recordId,
        file,
        onProgress: (pct) => setAccLogoProgress(pct),
      });
      if (
        accCustomImgPath &&
        sessionAccLogoPathsRef.current.includes(accCustomImgPath) &&
        accCustomImgPath !== result.storagePath
      ) {
        void deleteStorageObjectByPath(accCustomImgPath);
      }
      sessionAccLogoPathsRef.current.push(result.storagePath);
      setAccCustomImgUrl(result.url);
      setAccCustomImgPath(result.storagePath);
      setAccCustomImgDataUrl('');
      setAccCustomImgRemoved(false);
      setLastFailedLogoCleanup();
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Unable to upload account logo.');
    } finally {
      setAccUploadingLogo(false);
    }
  };

  const setLastFailedLogoCleanup = () => {
    setAccLastFailedLogo(null);
  };

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLogoUpload(file);
  };

  const handleRemoveLogo = () => {
    if (accCustomImgPath && sessionAccLogoPathsRef.current.includes(accCustomImgPath)) {
      void deleteStorageObjectByPath(accCustomImgPath);
      sessionAccLogoPathsRef.current = sessionAccLogoPathsRef.current.filter(
        (p) => p !== accCustomImgPath
      );
    }
    setAccCustomImgUrl('');
    setAccCustomImgPath('');
    setAccCustomImgDataUrl('');
    setAccCustomImgRemoved(true);
    setAccLastFailedLogo(null);
  };

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAccError(null);
    if (accUploadingLogo) {
      setAccError('Please wait for the account logo upload to complete.');
      return;
    }
    const trimmed = accName.trim();
    if (!trimmed) {
      setAccError('Account name is required.');
      return;
    }
    setAccSaving(true);
    try {
      if (editingAccount) {
        await updateAccount(editingAccount.id, {
          name: trimmed,
          kind: accKind,
          iconKey: accIconKey,
          color: accColor,
          ...(accCustomImgRemoved && !accCustomImgUrl && !accCustomImgDataUrl
            ? { customImageUrl: '', customImageStoragePath: '', customImageDataUrl: '' }
            : accCustomImgUrl
              ? {
                  customImageUrl: accCustomImgUrl,
                  customImageStoragePath: accCustomImgPath,
                  customImageDataUrl: '',
                }
              : accCustomImgDataUrl
                ? { customImageDataUrl: accCustomImgDataUrl }
                : {}),
        });
        await cleanupAbandonedAccLogos(accCustomImgPath || editingAccount.customImageStoragePath);
      } else {
        const cleaned = accStartBalance.replace(/[₱,\s]/g, '').trim();
        let balanceCentavos = 0;
        if (cleaned !== '' && cleaned !== '0' && cleaned !== '0.00') {
          const parsed = parsePesoToCentavos(cleaned.startsWith('-') ? cleaned.slice(1) : cleaned);
          if (parsed === null) {
            setAccError('Enter a valid starting balance.');
            setAccSaving(false);
            return;
          }
          balanceCentavos = cleaned.startsWith('-') ? -parsed : parsed;
        }
        await addAccount({
          id: draftAccId || undefined,
          name: trimmed,
          kind: accKind,
          institutionKey: 'custom',
          balanceCentavos,
          iconKey: accIconKey,
          color: accColor,
          customImageUrl: accCustomImgUrl || undefined,
          customImageStoragePath: accCustomImgPath || undefined,
          customImageDataUrl: accCustomImgDataUrl || undefined,
        });
        await cleanupAbandonedAccLogos(accCustomImgPath || undefined);
      }
      setAccountModalOpen(false);
    } catch (err) {
      setAccError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setAccSaving(false);
    }
  };

  const handleSaveAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustingAccount) return;
    setAdjErr(null);
    const cleaned = adjBalanceInput.replace(/[₱,\s]/g, '').trim();
    let newCentavos = 0;
    if (cleaned === '' || !/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
      setAdjErr('Enter a valid reconciled balance (e.g. 12500.00).');
      return;
    }
    const neg = cleaned.startsWith('-');
    const [whole, frac = ''] = (neg ? cleaned.slice(1) : cleaned).split('.');
    newCentavos = (Number(whole) * 100 + Number(frac.padEnd(2, '0'))) * (neg ? -1 : 1);
    try {
      await adjustAccountBalance({
        accountId: adjustingAccount.id,
        newBalanceCentavos: newCentavos,
        date: adjDate || todayIso,
        reason: adjReason,
      });
      setAdjustingAccount(null);
    } catch (err) {
      setAdjErr(err instanceof Error ? err.message : 'Unable to adjust balance.');
    }
  };

  const handleCreateTransfer = async (e: FormEvent) => {
    e.preventDefault();
    setTrErr(null);
    if (!trFromId || !trToId) {
      setTrErr('Select both source and destination accounts.');
      return;
    }
    if (trFromId === trToId) {
      setTrErr('Source and destination accounts must be different.');
      return;
    }
    const centavos = parsePesoToCentavos(trAmountInput);
    if (!centavos) {
      setTrErr('Enter a valid transfer amount greater than ₱0.00.');
      return;
    }
    setTrSaving(true);
    try {
      await addTransfer({
        fromAccountId: trFromId,
        toAccountId: trToId,
        amountCentavos: centavos,
        date: trDate || todayIso,
        notes: trNotes,
      });
      setTrAmountInput('');
      setTrNotes('');
    } catch (err) {
      setTrErr(err instanceof Error ? err.message : 'Unable to record transfer.');
    } finally {
      setTrSaving(false);
    }
  };

  const openAddLiabilityModal = (mode: 'loan' | 'paylater') => {
    setEditingLiab(null);
    setLiabModalMode(mode);
    setLiabName('');
    setLiabPrincipalInput('');
    setLiabDepositAccId(activeAccounts.find((a) => a.id === 'acc-bpi')?.id ?? activeAccounts[0]?.id ?? 'acc-cash');
    setLiabProceedsDate(todayIso);
    setLiabDueDate('');
    setLiabInstallment('');
    setLiabCreditLimitInput('');
    setLiabNotes('');
    setLiabErr(null);
  };

  const openEditLiabilityModal = (liab: LiabilityAccountRecord) => {
    setEditingLiab(liab);
    setLiabModalMode(liab.kind);
    setLiabName(liab.name);
    setLiabPrincipalInput(centavosToInputString(liab.originalPrincipalCentavos));
    setLiabDepositAccId(liab.depositAccountId ?? activeAccounts[0]?.id ?? 'acc-cash');
    setLiabProceedsDate(todayIso);
    setLiabDueDate(liab.dueDate ?? '');
    setLiabInstallment(liab.installmentSummary ?? '');
    setLiabCreditLimitInput(liab.creditLimitCentavos ? centavosToInputString(liab.creditLimitCentavos) : '');
    setLiabNotes(liab.notes);
    setLiabErr(null);
  };

  const handleSaveLiability = async (e: FormEvent) => {
    e.preventDefault();
    if (!liabModalMode) return;
    setLiabErr(null);
    const trimmed = liabName.trim();
    if (!trimmed) {
      setLiabErr('Name is required.');
      return;
    }
    const creditLimitCentavos = liabCreditLimitInput.trim()
      ? parsePesoToCentavos(liabCreditLimitInput)
      : null;

    setLiabSaving(true);
    try {
      if (editingLiab) {
        await updateLiability(editingLiab.id, {
          name: trimmed,
          creditLimitCentavos,
          dueDate: liabDueDate || undefined,
          installmentSummary: liabInstallment.trim() || undefined,
          notes: liabNotes,
        });
      } else {
        let originalPrincipalCentavos = 0;
        if (liabModalMode === 'loan') {
          const parsed = parsePesoToCentavos(liabPrincipalInput);
          if (!parsed) {
            setLiabErr('Enter a valid loan principal greater than ₱0.00.');
            setLiabSaving(false);
            return;
          }
          originalPrincipalCentavos = parsed;
        }
        await addLiability({
          name: trimmed,
          kind: liabModalMode,
          institutionKey: liabModalMode === 'loan' ? 'loan' : 'custom',
          creditLimitCentavos,
          originalPrincipalCentavos,
          depositAccountId: liabModalMode === 'loan' ? liabDepositAccId : undefined,
          proceedsDate: liabModalMode === 'loan' ? liabProceedsDate : undefined,
          dueDate: liabDueDate || undefined,
          installmentSummary: liabInstallment.trim() || undefined,
          notes: liabNotes,
        });
      }
      setLiabModalMode(null);
      setEditingLiab(null);
    } catch (err) {
      setLiabErr(err instanceof Error ? err.message : 'Unable to save financing facility.');
    } finally {
      setLiabSaving(false);
    }
  };

  const openRepayModal = (liab?: LiabilityAccountRecord, existingRepay?: RepaymentRecord) => {
    setRepErr(null);
    if (existingRepay) {
      setEditingRepayment(existingRepay);
      setRepLiabId(existingRepay.liabilityId);
      setRepSourceId(existingRepay.sourceAccountId);
      setRepPrincipalInput(centavosToInputString(existingRepay.principalCentavos));
      setRepInterestInput(centavosToInputString(existingRepay.interestFeeCentavos));
      setRepDate(existingRepay.date);
      setRepRef(existingRepay.referenceNumber ?? '');
      setRepNotes(existingRepay.notes);
    } else {
      setEditingRepayment(null);
      setRepLiabId(liab?.id ?? liabilities[0]?.id ?? '');
      setRepSourceId(activeAccounts[0]?.id ?? 'acc-cash');
      setRepPrincipalInput(liab && liab.outstandingCentavos > 0 ? centavosToInputString(liab.outstandingCentavos) : '');
      setRepInterestInput('0.00');
      setRepDate(todayIso);
      setRepRef('');
      setRepNotes('');
    }
    setRepayModalOpen(true);
  };

  const handleSaveRepayment = async (e: FormEvent) => {
    e.preventDefault();
    setRepErr(null);
    if (!repLiabId || !repSourceId) {
      setRepErr('Select both the financing account and the source payment account.');
      return;
    }
    const principalCentavos = repPrincipalInput.trim() === '' || repPrincipalInput.trim() === '0' || repPrincipalInput.trim() === '0.00'
      ? 0
      : parsePesoToCentavos(repPrincipalInput) ?? -1;
    const interestFeeCentavos = repInterestInput.trim() === '' || repInterestInput.trim() === '0' || repInterestInput.trim() === '0.00'
      ? 0
      : parsePesoToCentavos(repInterestInput) ?? -1;

    if (principalCentavos < 0 || interestFeeCentavos < 0 || principalCentavos + interestFeeCentavos <= 0) {
      setRepErr('Enter a valid principal or interest/fee amount greater than ₱0.00.');
      return;
    }

    setRepSaving(true);
    try {
      if (editingRepayment) {
        await updateRepayment(editingRepayment.id, {
          liabilityId: repLiabId,
          sourceAccountId: repSourceId,
          principalCentavos,
          interestFeeCentavos,
          date: repDate || todayIso,
          referenceNumber: repRef,
          notes: repNotes,
        });
      } else {
        await recordRepayment({
          liabilityId: repLiabId,
          sourceAccountId: repSourceId,
          principalCentavos,
          interestFeeCentavos,
          date: repDate || todayIso,
          referenceNumber: repRef,
          notes: repNotes,
        });
      }
      setRepayModalOpen(false);
    } catch (err) {
      setRepErr(err instanceof Error ? err.message : 'Unable to record repayment.');
    } finally {
      setRepSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Position Summary */}
      <section aria-label="Account & Financing Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Available Funds</p>
          <p
            data-testid="accounts-total-funds"
            className="mt-2 font-mono-num text-2xl font-bold text-emerald-700 dark:text-emerald-400"
          >
            {formatCentavos(totalFunds)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Across {activeAccounts.length} active {activeAccounts.length === 1 ? 'account' : 'accounts'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding PayLater</p>
          <p
            data-testid="accounts-total-paylater"
            className="mt-2 font-mono-num text-2xl font-bold text-amber-600 dark:text-amber-400"
          >
            {formatCentavos(liabSummary.payLaterCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">SPayLater &amp; PayLater balances</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Loans</p>
          <p
            data-testid="accounts-total-loans"
            className="mt-2 font-mono-num text-2xl font-bold text-rose-700 dark:text-rose-400"
          >
            {formatCentavos(liabSummary.loanCentavos)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Unpaid loan principal</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Financial Position</p>
          <p
            data-testid="accounts-net-position"
            className={`mt-2 font-mono-num text-2xl font-bold ${
              netPosition < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-teal-700 dark:text-teal-400'
            }`}
          >
            {formatCentavos(netPosition)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Available funds minus liabilities</p>
        </div>
      </section>

      {/* Cash, Banks & E-Wallets */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Cash, Bank &amp; E-Wallet Accounts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Balances reconcile automatically with income, paid expenses, transfers, loan proceeds, and repayments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowArchivedAccounts((v) => !v)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {showArchivedAccounts ? 'Hide Archived' : 'Show Archived'}
            </button>
            <button
              type="button"
              onClick={openNewAccountModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Add Custom Account</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleAccounts.map((acc) => (
            <div
              key={acc.id}
              data-testid={`account-card-${acc.id}`}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-4 ${
                acc.archived
                  ? 'border-dashed border-slate-300 dark:border-slate-700 opacity-70 bg-slate-50/50 dark:bg-slate-950/30'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <InstitutionLogo
                    institutionKey={acc.institutionKey}
                    name={acc.name}
                    iconKey={acc.iconKey}
                    color={acc.color}
                    customImageUrl={acc.customImageUrl}
                    customImageDataUrl={acc.customImageDataUrl}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{acc.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {acc.kind === 'ewallet' ? 'E-Wallet' : acc.kind}
                      {acc.archived ? ' · Archived' : ''}
                    </p>
                  </div>
                </div>
                <p
                  data-testid={`account-balance-${acc.id}`}
                  className={`font-mono-num text-lg font-bold shrink-0 ${
                    acc.balanceCentavos < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatCentavos(acc.balanceCentavos)}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustingAccount(acc);
                    setAdjBalanceInput(centavosToInputString(acc.balanceCentavos));
                    setAdjDate(todayIso);
                    setAdjReason('Manual balance reconciliation');
                    setAdjErr(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Adjust Balance</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditAccountModal(acc)}
                  aria-label={`Edit account ${acc.name}`}
                  className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-white dark:hover:bg-slate-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateAccount(acc.id, { archived: !acc.archived })}
                  aria-label={acc.archived ? `Restore ${acc.name}` : `Archive ${acc.name}`}
                  title={acc.archived ? 'Restore account' : 'Archive account'}
                  className="p-2 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-white dark:hover:bg-slate-800"
                >
                  {acc.archived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Internal Fund Transfers */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Internal Fund Transfer
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Move funds between your own accounts (e.g. Cash in to GCash or BPI). Transfers are excluded from Total Income and Total Expenses.
          </p>

          <form onSubmit={handleCreateTransfer} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tr-from" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  From Account
                </label>
                <select
                  id="tr-from"
                  value={trFromId}
                  onChange={(e) => setTrFromId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tr-to" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  To Account
                </label>
                <select
                  id="tr-to"
                  value={trToId}
                  onChange={(e) => setTrToId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="tr-amt" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Amount (₱)
                </label>
                <input
                  id="tr-amt"
                  type="text"
                  inputMode="decimal"
                  required
                  value={trAmountInput}
                  onChange={(e) => setTrAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="tr-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Transfer Date
                </label>
                <input
                  id="tr-date"
                  type="date"
                  required
                  value={trDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tr-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="tr-notes"
                type="text"
                maxLength={240}
                value={trNotes}
                onChange={(e) => setTrNotes(e.target.value)}
                placeholder="e.g. Cash-in to GCash via BPI"
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            {trErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{trErr}</p>}

            <button
              type="submit"
              disabled={trSaving}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold disabled:opacity-60"
            >
              {trSaving ? 'Transferring...' : 'Record Transfer'}
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Transfer &amp; Balance Adjustment History
          </h2>

          {transfers.length === 0 && adjustments.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No internal fund transfers or balance reconciliations recorded yet.
            </p>
          ) : (
            <div className="space-y-4 max-h-[360px] overflow-y-auto pr-1">
              {transfers.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transfers.map((tr) => {
                    const fromName = accountNameById.get(tr.fromAccountId)?.name ?? tr.fromAccountId;
                    const toName = accountNameById.get(tr.toAccountId)?.name ?? tr.toAccountId;
                    const trImgSrc = tr.attachmentUrl || tr.attachmentDataUrl;
                    const thumbBroken = failedTransferThumbs[tr.id];
                    return (
                      <div key={tr.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {fromName} → {toName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDateDisplay(tr.date)} · Internal Transfer{tr.notes ? ` · ${tr.notes}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {trImgSrc && (
                            <button
                              type="button"
                              onClick={() => setViewingTransfer(tr)}
                              aria-label={`View transfer receipt ${fromName} to ${toName}`}
                              className="inline-flex items-center gap-1 min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                            >
                              {!thumbBroken ? (
                                <img
                                  src={trImgSrc}
                                  alt=""
                                  onError={() =>
                                    setFailedTransferThumbs((prev) => ({ ...prev, [tr.id]: true }))
                                  }
                                  className="w-4 h-4 rounded object-cover"
                                />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                              )}
                              <span>Receipt</span>
                            </button>
                          )}
                          <span className="font-mono-num text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {formatCentavos(tr.amountCentavos)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDeletingTransferId(tr.id)}
                            aria-label={`Reverse transfer from ${fromName} to ${toName}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {adjustments.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Recent Balance Adjustments</p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adjustments.slice(0, 8).map((adj) => {
                      const accName = accountNameById.get(adj.accountId)?.name ?? adj.accountId;
                      return (
                        <div key={adj.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {accName} reconciled to {formatCentavos(adj.newBalanceCentavos)}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400 truncate">
                              {formatDateDisplay(adj.date)} · {adj.reason}
                            </p>
                          </div>
                          <span
                            className={`font-mono-num font-semibold shrink-0 ${
                              adj.deltaCentavos >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {formatCentavos(adj.deltaCentavos, { showSign: true })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* PayLater & Loans Financing */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              PayLater Credit &amp; Loans
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Loan proceeds increase your chosen account without counting as Total Income. Repayments split Principal (debt reduction) and Interest &amp; Fees (recorded as expense).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openAddLiabilityModal('paylater')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add PayLater</span>
            </button>
            <button
              type="button"
              onClick={() => openAddLiabilityModal('loan')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>Record Loan Proceeds</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {liabilities.map((liab) => (
            <div
              key={liab.id}
              data-testid={`liability-card-${liab.id}`}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <InstitutionLogo institutionKey={liab.institutionKey} name={liab.name} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{liab.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {liab.kind === 'paylater' ? 'PayLater Credit' : 'Loan Facility'}
                      {liab.dueDate ? ` · Due ${formatDateDisplay(liab.dueDate)}` : ''}
                      {liab.installmentSummary ? ` · ${liab.installmentSummary}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Remaining</p>
                  <p
                    data-testid={`liability-outstanding-${liab.id}`}
                    className="font-mono-num text-base font-bold text-rose-700 dark:text-rose-400"
                  >
                    {formatCentavos(liab.outstandingCentavos)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-lg p-2.5 font-mono-num">
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    {liab.kind === 'loan' ? 'Original Principal' : 'Credit Limit'}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {liab.kind === 'loan'
                      ? formatCentavos(liab.originalPrincipalCentavos)
                      : liab.creditLimitCentavos
                        ? formatCentavos(liab.creditLimitCentavos)
                        : 'No Limit'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Repaid</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatCentavos(liab.repaidCentavos)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Status</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {liab.outstandingCentavos === 0 ? 'Settled' : 'Active'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => openRepayModal(liab)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold whitespace-nowrap"
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  <span>Record Repayment</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditLiabilityModal(liab)}
                  aria-label={`Edit ${liab.name}`}
                  className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-white dark:hover:bg-slate-800"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                {liab.id !== 'liab-spaylater' && liab.id !== 'liab-tiktok-paylater' && (
                  <button
                    type="button"
                    onClick={() => setDeletingLiab(liab)}
                    aria-label={`Delete ${liab.name}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {repayments.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Repayment History</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {repayments.map((rep) => {
                const liabName = liabById.get(rep.liabilityId)?.name ?? rep.liabilityId;
                const srcName = accountNameById.get(rep.sourceAccountId)?.name ?? rep.sourceAccountId;
                return (
                  <div key={rep.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {srcName} → {liabName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        {formatDateDisplay(rep.date)} · Principal {formatCentavos(rep.principalCentavos)}
                        {rep.interestFeeCentavos > 0 ? ` + Interest/Fees ${formatCentavos(rep.interestFeeCentavos)}` : ''}
                        {rep.referenceNumber ? ` · Ref: ${rep.referenceNumber}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-num text-sm font-semibold text-slate-900 dark:text-white">
                        {formatCentavos(rep.totalCentavos)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openRepayModal(undefined, rep)}
                        aria-label={`Edit repayment to ${liabName}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingRepay(rep)}
                        aria-label={`Delete repayment to ${liabName}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Add / Edit Account Modal */}
      {accountModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="acc-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="acc-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {editingAccount ? `Edit ${editingAccount.name}` : 'Add Financial Account'}
              </h3>
              <button
                type="button"
                onClick={closeAccountModal}
                aria-label="Close account modal"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAccount} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="acc-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Name
                  </label>
                  <input
                    id="acc-name"
                    type="text"
                    required
                    maxLength={60}
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="e.g. Maya or UnionBank"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="acc-kind" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Type
                  </label>
                  <select
                    id="acc-kind"
                    value={accKind}
                    onChange={(e) => setAccKind(e.target.value as FinancialAccountKind)}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  >
                    <option value="bank">Bank</option>
                    <option value="ewallet">E-Wallet</option>
                    <option value="cash">Cash</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              {!editingAccount && (
                <div>
                  <label htmlFor="acc-start" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Starting Balance (₱)
                  </label>
                  <input
                    id="acc-start"
                    type="text"
                    inputMode="decimal"
                    value={accStartBalance}
                    onChange={(e) => setAccStartBalance(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-mono-num"
                  />
                </div>
              )}

              {(!editingAccount || editingAccount.institutionKey === 'custom') && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Icon or Custom Account Image
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        ref={logoFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadLogo}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={accUploadingLogo}
                        onClick={() => logoFileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium disabled:opacity-50"
                      >
                        {accUploadingLogo ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A651]" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {accUploadingLogo
                            ? `Uploading ${accLogoProgress}%`
                            : accCustomImgUrl || accCustomImgDataUrl
                              ? 'Change Logo'
                              : 'Upload Logo'}
                        </span>
                      </button>
                      {(accCustomImgUrl || accCustomImgDataUrl) && !accUploadingLogo && (
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          className="min-h-[38px] px-2 text-xs text-rose-600 hover:underline"
                        >
                          Remove Image
                        </button>
                      )}
                    </div>
                  </div>

                  {(accCustomImgUrl || accCustomImgDataUrl) && (
                    <div className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40">
                      <img
                        src={accCustomImgUrl || accCustomImgDataUrl}
                        alt="Custom logo preview"
                        className="w-10 h-10 rounded-lg object-contain bg-white border border-slate-200 dark:border-slate-700 p-1"
                      />
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Custom logo ready for cloud sync
                      </p>
                    </div>
                  )}

                  {!accCustomImgUrl && !accCustomImgDataUrl && (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {SELECTABLE_CATEGORY_ICONS.slice(0, 14).map((item) => {
                          const IconComp = CATEGORY_ICON_MAP[item.key];
                          const selected = accIconKey === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => setAccIconKey(item.key)}
                              title={item.label}
                              className={`p-2 rounded-lg border ${
                                selected
                                  ? 'border-[#00A651] bg-emerald-50 dark:bg-emerald-950/40'
                                  : 'border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <IconComp className="w-4 h-4" />
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {SUBTLE_CATEGORY_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setAccColor(c)}
                            aria-label={`Select color ${c}`}
                            className={`w-6 h-6 rounded-full border-2 ${
                              accColor === c ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {accError && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
                  <span>{accError}</span>
                  {accLastFailedLogo && (
                    <button
                      type="button"
                      onClick={() => void processLogoUpload(accLastFailedLogo)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 text-white font-semibold shrink-0"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeAccountModal}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={accSaving || accUploadingLogo}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {accSaving
                    ? 'Saving...'
                    : accUploadingLogo
                      ? 'Uploading logo...'
                      : editingAccount
                        ? 'Save Changes'
                        : 'Add Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Balance Modal */}
      {adjustingAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adj-modal-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="adj-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Adjust {adjustingAccount.name} Balance
              </h3>
              <button
                type="button"
                onClick={() => setAdjustingAccount(null)}
                aria-label="Close adjustment modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjustment} className="mt-4 space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Current Balance: <strong className="font-mono-num">{formatCentavos(adjustingAccount.balanceCentavos)}</strong>
              </p>
              <div>
                <label htmlFor="adj-bal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Reconciled Balance (₱)
                </label>
                <input
                  id="adj-bal"
                  type="text"
                  inputMode="decimal"
                  required
                  value={adjBalanceInput}
                  onChange={(e) => setAdjBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="adj-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Date
                </label>
                <input
                  id="adj-date"
                  type="date"
                  required
                  value={adjDate}
                  onChange={(e) => setAdjDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="adj-reason" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason
                </label>
                <input
                  id="adj-reason"
                  type="text"
                  maxLength={240}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              {adjErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{adjErr}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustingAccount(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold"
                >
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Loan / PayLater Modal */}
      {liabModalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="liab-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="liab-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {editingLiab
                  ? `Edit ${editingLiab.name}`
                  : liabModalMode === 'loan'
                    ? 'Record Loan Proceeds'
                    : 'Add PayLater Facility'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setLiabModalMode(null);
                  setEditingLiab(null);
                }}
                aria-label="Close financing modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLiability} className="mt-4 space-y-4">
              {!editingLiab && liabModalMode === 'loan' && (
                <div className="rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200">
                  Loan proceeds are credited to the receiving account and logged as <strong>Loan Proceeds (excluded from Total Income)</strong>.
                </div>
              )}

              <div>
                <label htmlFor="liab-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {liabModalMode === 'loan' ? 'Loan / Lender Name' : 'PayLater Provider Name'}
                </label>
                <input
                  id="liab-name"
                  type="text"
                  required
                  maxLength={60}
                  value={liabName}
                  onChange={(e) => setLiabName(e.target.value)}
                  placeholder={liabModalMode === 'loan' ? 'e.g. BPI Personal Loan or SLoan' : 'e.g. LazPayLater'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              {!editingLiab && liabModalMode === 'loan' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="liab-principal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Loan Principal Proceeds (₱)
                    </label>
                    <input
                      id="liab-principal"
                      type="text"
                      inputMode="decimal"
                      required
                      value={liabPrincipalInput}
                      onChange={(e) => setLiabPrincipalInput(e.target.value)}
                      placeholder="10000.00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label htmlFor="liab-deposit" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Deposit Proceeds To Account
                    </label>
                    <select
                      id="liab-deposit"
                      value={liabDepositAccId}
                      onChange={(e) => setLiabDepositAccId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    >
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!editingLiab && liabModalMode === 'loan' && (
                  <div>
                    <label htmlFor="liab-proceeds-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Proceeds Date
                    </label>
                    <input
                      id="liab-proceeds-date"
                      type="date"
                      value={liabProceedsDate}
                      onChange={(e) => setLiabProceedsDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="liab-due-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Due Date <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="liab-due-date"
                    type="date"
                    value={liabDueDate}
                    onChange={(e) => setLiabDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
                {liabModalMode === 'paylater' && (
                  <div>
                    <label htmlFor="liab-limit" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Credit Limit (₱, optional)
                    </label>
                    <input
                      id="liab-limit"
                      type="text"
                      inputMode="decimal"
                      value={liabCreditLimitInput}
                      onChange={(e) => setLiabCreditLimitInput(e.target.value)}
                      placeholder="15000.00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="liab-inst" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Installment Terms <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="liab-inst"
                  type="text"
                  maxLength={120}
                  value={liabInstallment}
                  onChange={(e) => setLiabInstallment(e.target.value)}
                  placeholder="e.g. 6 months @ ₱1,950/mo"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div>
                <label htmlFor="liab-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="liab-notes"
                  type="text"
                  maxLength={300}
                  value={liabNotes}
                  onChange={(e) => setLiabNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              {liabErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{liabErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setLiabModalMode(null);
                    setEditingLiab(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={liabSaving}
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {liabSaving ? 'Saving...' : editingLiab ? 'Save Changes' : liabModalMode === 'loan' ? 'Record Loan' : 'Add PayLater'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Repayment Modal */}
      {repayModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="repay-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 id="repay-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {editingRepayment ? 'Edit Repayment' : 'Record PayLater / Loan Repayment'}
              </h3>
              <button
                type="button"
                onClick={() => setRepayModalOpen(false)}
                aria-label="Close repayment modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRepayment} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rep-liab" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    PayLater / Loan Account
                  </label>
                  <select
                    id="rep-liab"
                    value={repLiabId}
                    onChange={(e) => setRepLiabId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {liabilities.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({formatCentavos(l.outstandingCentavos)} left)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="rep-source" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Paid From Account
                  </label>
                  <select
                    id="rep-source"
                    value={repSourceId}
                    onChange={(e) => setRepSourceId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rep-principal" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Principal Portion (₱)
                  </label>
                  <input
                    id="rep-principal"
                    type="text"
                    inputMode="decimal"
                    required
                    value={repPrincipalInput}
                    onChange={(e) => setRepPrincipalInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="rep-interest" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Interest &amp; Fees (₱, optional)
                  </label>
                  <input
                    id="rep-interest"
                    type="text"
                    inputMode="decimal"
                    value={repInterestInput}
                    onChange={(e) => setRepInterestInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Principal reduces debt without double-counting expenses. Interest &amp; fees are recorded as an expense under <strong>Interest &amp; Fees</strong>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rep-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payment Date
                  </label>
                  <input
                    id="rep-date"
                    type="date"
                    required
                    value={repDate}
                    onChange={(e) => setRepDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="rep-ref" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Reference No. <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="rep-ref"
                    type="text"
                    maxLength={80}
                    value={repRef}
                    onChange={(e) => setRepRef(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rep-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="rep-notes"
                  type="text"
                  maxLength={240}
                  value={repNotes}
                  onChange={(e) => setRepNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              {repErr && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{repErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRepayModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={repSaving}
                  className="px-4 py-2 rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {repSaving ? 'Saving...' : editingRepayment ? 'Save Changes' : 'Confirm Repayment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={deletingTransferId !== null}
        title="Reverse Fund Transfer"
        message="Reverse and delete this internal transfer? Both account balances will be restored."
        onClose={() => setDeletingTransferId(null)}
        actions={[
          { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingTransferId(null) },
          {
            label: 'Reverse Transfer',
            variant: 'danger',
            onClick: async () => {
              const id = deletingTransferId;
              setDeletingTransferId(null);
              if (id) await deleteTransfer(id);
            },
          },
        ]}
      />

      <ConfirmModal
        isOpen={deletingLiab !== null}
        title={`Delete ${deletingLiab?.name ?? 'Financing Facility'}`}
        message={`Delete "${deletingLiab?.name ?? ''}"? Any recorded loan proceeds or repayment transactions stay in your history unless reversed individually.`}
        onClose={() => setDeletingLiab(null)}
        actions={[
          { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingLiab(null) },
          {
            label: 'Delete',
            variant: 'danger',
            onClick: async () => {
              const id = deletingLiab?.id;
              setDeletingLiab(null);
              if (id) await deleteLiability(id);
            },
          },
        ]}
      />

      <ConfirmModal
        isOpen={deletingRepay !== null}
        title="Reverse Repayment"
        message="Delete this repayment? Your source account balance, remaining liability principal, and any linked interest/fee expense will be restored."
        onClose={() => setDeletingRepay(null)}
        actions={[
          { label: 'Cancel', variant: 'secondary', onClick: () => setDeletingRepay(null) },
          {
            label: 'Reverse Repayment',
            variant: 'danger',
            onClick: async () => {
              const id = deletingRepay?.id;
              setDeletingRepay(null);
              if (id) await deleteRepayment(id);
            },
          },
        ]}
      />

      <ImageViewerModal
        isOpen={viewingTransfer !== null}
        imageUrl={
          viewingTransfer
            ? viewingTransfer.attachmentUrl || viewingTransfer.attachmentDataUrl || null
            : null
        }
        title={
          viewingTransfer
            ? `${accountNameById.get(viewingTransfer.fromAccountId)?.name ?? viewingTransfer.fromAccountId} → ${accountNameById.get(viewingTransfer.toAccountId)?.name ?? viewingTransfer.toAccountId}`
            : 'Transfer Receipt'
        }
        subtitle={
          viewingTransfer
            ? `${formatDateDisplay(viewingTransfer.date)} · ${formatCentavos(viewingTransfer.amountCentavos)}`
            : undefined
        }
        onClose={() => setViewingTransfer(null)}
      />
    </div>
  );
}
