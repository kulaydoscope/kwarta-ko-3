import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
  getManilaTodayIso,
  normalizeLedgerSnapshot,
} from '../lib/financeMath';
import { applyLedgerOperations, LedgerConflictError } from '../lib/ledgerReconciler';
import { deleteStorageObjectByPath } from '../services/firebaseStorage';
import {
  commitLedgerOperationsToFirestore,
  fetchFirestoreLedgerSnapshot,
  isOfflineOrTransientSyncError,
  subscribeFirestoreLedger,
} from '../services/firestoreSync';
import {
  clearPendingOpsForUser,
  inspectLegacyLocalData,
  loadPendingOpsForUser,
  readThemeCache,
  removePendingOp,
  savePendingOp,
  saveThemeCache,
} from '../services/localLegacyStorage';
import type {
  BalanceAdjustmentRecord,
  CalcMode,
  CategoryRecord,
  ConflictRecordItem,
  DeliveryRecord,
  DeliveryStatus,
  ExpenseLinkMode,
  FinancialAccountKind,
  FinancialAccountRecord,
  FundTransferRecord,
  FutureExpenseRecord,
  InstitutionKey,
  LedgerSnapshot,
  LegacyLocalBundle,
  LiabilityAccountRecord,
  LiabilityKind,
  OrderPaymentStatus,
  PendingSyncOperation,
  RecordKind,
  RepaymentRecord,
  ShoppingPlatformRecord,
  SyncStatus,
  ThemeMode,
  TrackerPreferences,
  TransactionRecord,
  TransactionType,
  DashboardWidgetId,
} from '../types/finance';
import { DEFAULT_DASHBOARD_WIDGETS } from '../types/finance';
import { useAuth } from './AuthContext';

const CALC_MODE_KEY = 'peso_ledger_calc_mode';

function readCalcMode(): CalcMode {
  try {
    const val = localStorage.getItem(CALC_MODE_KEY);
    if (val === 'expanded' || val === 'hidden' || val === 'minimized') return val;
  } catch {
    // ignore
  }
  return 'minimized';
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getDeliveryLinkMode(d: { expenseLinkMode?: ExpenseLinkMode; linkToExpense?: boolean }): ExpenseLinkMode {
  if (d.expenseLinkMode) return d.expenseLinkMode;
  return d.linkToExpense ? 'actual' : 'none';
}

function buildDeliveryExpenseTx(
  delivery: DeliveryRecord,
  txId: string,
  existing?: TransactionRecord
): TransactionRecord {
  const now = new Date().toISOString();
  const parts = [`${delivery.platform || 'Online'} Order`];
  if (delivery.trackingNumber) parts.push(`Tracking: ${delivery.trackingNumber}`);
  if (delivery.notes.trim()) parts.push(delivery.notes.trim());
  return {
    id: txId,
    type: 'expense',
    txSubtype: 'standard',
    description: delivery.itemName.trim(),
    amountCentavos: delivery.amountCentavos,
    date: delivery.orderDate,
    category: delivery.category || existing?.category || 'Shopping',
    notes: parts.join(' · '),
    paymentMethod: delivery.paymentMethod ?? existing?.paymentMethod,
    accountId: delivery.accountId ?? existing?.accountId,
    liabilityId: delivery.liabilityId ?? existing?.liabilityId,
    linkedDeliveryId: delivery.id,
    version: existing?.version ?? 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

function buildDeliveryFutureExpense(
  delivery: DeliveryRecord,
  feId: string,
  existing?: FutureExpenseRecord
): FutureExpenseRecord {
  const now = new Date().toISOString();
  const parts = [`${delivery.platform || 'Online'} Order`];
  if (delivery.trackingNumber) parts.push(`Tracking: ${delivery.trackingNumber}`);
  if (delivery.notes.trim()) parts.push(delivery.notes.trim());
  return {
    id: feId,
    description: delivery.itemName.trim(),
    expectedAmountCentavos: delivery.amountCentavos,
    expectedPaymentDate: delivery.expectedDeliveryDate,
    category: delivery.category || existing?.category || 'Shopping',
    notes: parts.join(' · '),
    paymentMethod: delivery.paymentMethod ?? existing?.paymentMethod,
    accountId: delivery.accountId ?? existing?.accountId,
    liabilityId: delivery.liabilityId ?? existing?.liabilityId,
    status: existing?.status ?? 'Pending',
    actualAmountCentavos: existing?.actualAmountCentavos,
    actualPaymentDate: existing?.actualPaymentDate,
    linkedExpenseId: existing?.linkedExpenseId,
    linkedDeliveryId: delivery.id,
    version: existing?.version ?? 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export interface AmountTarget {
  id: string;
  label: string;
  priority: number;
  setAmount: (val: string) => void;
}

interface SyncOpInput {
  kind: RecordKind;
  action: 'upsert' | 'delete';
  recordId: string;
  payload: unknown;
  expectedVersion?: number;
}

interface FinanceContextValue {
  isLoading: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  pendingCount: number;
  conflicts: ConflictRecordItem[];
  legacyLocalData: LegacyLocalBundle | null;
  refreshLegacyLocalData: () => Promise<LegacyLocalBundle | null>;
  todayIso: string;
  transactions: TransactionRecord[];
  deliveries: DeliveryRecord[];
  futureExpenses: FutureExpenseRecord[];
  categories: CategoryRecord[];
  accounts: FinancialAccountRecord[];
  activeAccounts: FinancialAccountRecord[];
  liabilities: LiabilityAccountRecord[];
  activeLiabilities: LiabilityAccountRecord[];
  transfers: FundTransferRecord[];
  adjustments: BalanceAdjustmentRecord[];
  repayments: RepaymentRecord[];
  platforms: ShoppingPlatformRecord[];
  preferences: TrackerPreferences;
  expenseCategories: CategoryRecord[];
  incomeCategories: CategoryRecord[];
  activeExpenseCategories: CategoryRecord[];
  activeIncomeCategories: CategoryRecord[];
  calcMode: CalcMode;
  setCalcMode: (mode: CalcMode) => void;
  registerAmountTarget: (target: AmountTarget) => void;
  unregisterAmountTarget: (id: string) => void;
  focusAmountTarget: (id: string) => void;
  applyCalculatorResultToTarget: (val: string) => { ok: boolean; message?: string; targetLabel?: string };
  addTransaction: (input: {
    id?: string;
    type: TransactionType;
    description: string;
    amountCentavos: number;
    date: string;
    category: string;
    notes: string;
    paymentMethod?: string;
    accountId?: string;
    liabilityId?: string;
    attachmentDataUrl?: string;
    attachmentUrl?: string;
    attachmentStoragePath?: string;
  }) => Promise<TransactionRecord>;
  updateTransaction: (
    id: string,
    patch: Partial<
      Pick<
        TransactionRecord,
        | 'type'
        | 'description'
        | 'amountCentavos'
        | 'date'
        | 'category'
        | 'notes'
        | 'paymentMethod'
        | 'accountId'
        | 'liabilityId'
        | 'attachmentDataUrl'
        | 'attachmentUrl'
        | 'attachmentStoragePath'
      >
    >
  ) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  addFutureExpense: (input: {
    description: string;
    expectedAmountCentavos: number;
    expectedPaymentDate: string;
    category: string;
    notes: string;
    paymentMethod?: string;
    accountId?: string;
    liabilityId?: string;
  }) => Promise<FutureExpenseRecord>;
  updateFutureExpense: (
    id: string,
    patch: Partial<
      Pick<
        FutureExpenseRecord,
        'description' | 'expectedAmountCentavos' | 'expectedPaymentDate' | 'category' | 'notes' | 'paymentMethod' | 'accountId' | 'liabilityId'
      >
    >
  ) => Promise<void>;
  markFutureExpenseAsPaid: (
    id: string,
    actualAmountCentavos: number,
    actualPaymentDate: string,
    funding?: { paymentMethod?: string; accountId?: string; liabilityId?: string }
  ) => Promise<void>;
  markFutureExpenseAsUnpaid: (id: string, removeLinkedExpense?: boolean) => Promise<void>;
  cancelFutureExpense: (id: string) => Promise<void>;
  reopenFutureExpense: (id: string) => Promise<void>;
  deleteFutureExpense: (id: string, deleteLinkedExpense?: boolean) => Promise<void>;
  addDelivery: (input: {
    itemName: string;
    amountCentavos: number;
    orderDate: string;
    expectedDeliveryDate: string;
    actualDeliveryDate?: string;
    status: DeliveryStatus;
    platform?: string;
    category?: string;
    paymentMethod?: string;
    accountId?: string;
    liabilityId?: string;
    orderPaymentStatus?: OrderPaymentStatus;
    trackingNumber?: string;
    notes: string;
    linkToExpense?: boolean;
    expenseLinkMode?: ExpenseLinkMode;
  }) => Promise<DeliveryRecord>;
  updateDelivery: (
    id: string,
    patch: Partial<
      Pick<
        DeliveryRecord,
        | 'itemName'
        | 'amountCentavos'
        | 'orderDate'
        | 'expectedDeliveryDate'
        | 'actualDeliveryDate'
        | 'status'
        | 'platform'
        | 'category'
        | 'paymentMethod'
        | 'accountId'
        | 'liabilityId'
        | 'orderPaymentStatus'
        | 'trackingNumber'
        | 'notes'
        | 'linkToExpense'
        | 'expenseLinkMode'
      >
    >
  ) => Promise<void>;
  updateDeliveryStatus: (id: string, status: DeliveryStatus) => Promise<void>;
  recordOrderAsExpense: (
    deliveryId: string,
    input: {
      description: string;
      amountCentavos: number;
      date: string;
      category: string;
      paymentMethod: string;
      accountId?: string;
      liabilityId?: string;
      notes?: string;
    }
  ) => Promise<TransactionRecord>;
  deleteDelivery: (id: string, deleteLinkedRecord?: boolean) => Promise<void>;
  addCustomCategory: (
    name: string,
    type: TransactionType,
    style?: { icon?: string; color?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  updateCategory: (
    id: string,
    patch: Partial<Pick<CategoryRecord, 'name' | 'icon' | 'color' | 'archived'>>
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteCustomCategory: (id: string) => Promise<void>;
  addAccount: (input: {
    id?: string;
    name: string;
    kind: FinancialAccountKind;
    institutionKey?: InstitutionKey;
    balanceCentavos: number;
    iconKey?: string;
    color?: string;
    customImageDataUrl?: string;
    customImageUrl?: string;
    customImageStoragePath?: string;
  }) => Promise<FinancialAccountRecord>;
  updateAccount: (
    id: string,
    patch: Partial<
      Pick<
        FinancialAccountRecord,
        | 'name'
        | 'kind'
        | 'institutionKey'
        | 'iconKey'
        | 'color'
        | 'customImageDataUrl'
        | 'customImageUrl'
        | 'customImageStoragePath'
        | 'archived'
      >
    >
  ) => Promise<void>;
  adjustAccountBalance: (input: {
    accountId: string;
    newBalanceCentavos: number;
    date: string;
    reason: string;
  }) => Promise<void>;
  addTransfer: (input: {
    id?: string;
    fromAccountId: string;
    toAccountId: string;
    amountCentavos: number;
    date: string;
    notes: string;
    attachmentDataUrl?: string;
    attachmentUrl?: string;
    attachmentStoragePath?: string;
  }) => Promise<void>;
  deleteTransfer: (id: string) => Promise<void>;
  addLiability: (input: {
    name: string;
    kind: LiabilityKind;
    institutionKey?: InstitutionKey;
    creditLimitCentavos?: number | null;
    originalPrincipalCentavos: number;
    depositAccountId?: string;
    proceedsDate?: string;
    dueDate?: string;
    installmentSummary?: string;
    notes: string;
  }) => Promise<LiabilityAccountRecord>;
  updateLiability: (
    id: string,
    patch: Partial<
      Pick<LiabilityAccountRecord, 'name' | 'creditLimitCentavos' | 'dueDate' | 'installmentSummary' | 'notes' | 'archived'>
    >
  ) => Promise<void>;
  deleteLiability: (id: string) => Promise<void>;
  recordRepayment: (input: {
    liabilityId: string;
    sourceAccountId: string;
    principalCentavos: number;
    interestFeeCentavos: number;
    date: string;
    referenceNumber?: string;
    notes: string;
  }) => Promise<RepaymentRecord>;
  updateRepayment: (
    id: string,
    patch: {
      liabilityId: string;
      sourceAccountId: string;
      principalCentavos: number;
      interestFeeCentavos: number;
      date: string;
      referenceNumber?: string;
      notes: string;
    }
  ) => Promise<void>;
  deleteRepayment: (id: string) => Promise<void>;
  addPlatform: (name: string) => Promise<{ ok: boolean; error?: string }>;
  deletePlatform: (id: string) => Promise<void>;
  toggleTheme: () => Promise<void>;
  setTheme: (theme: ThemeMode) => Promise<void>;
  setMonthlyBudget: (budgetCentavos: number | null) => Promise<void>;
  hideAmounts: boolean;
  toggleHideAmounts: () => Promise<void>;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => Promise<void>;
  dashboardWidgets: DashboardWidgetId[];
  updateDashboardWidgets: (widgets: DashboardWidgetId[]) => Promise<void>;
  resetDashboardWidgets: () => Promise<void>;
  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  retryPendingSync: () => Promise<boolean>;
  discardPendingSyncAndReload: () => Promise<void>;
  resolveConflict: (conflictId: string, strategy: 'keep_server' | 'overwrite_server' | 'save_copy') => Promise<void>;
  reloadFromCloud: () => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, user, setAuthenticatedUser } = useAuth();
  const activeUserId = authStatus === 'authenticated' && user ? user.id : null;

  const clientIdRef = useRef<string>(generateId('client'));
  const sessionGenerationRef = useRef<number>(0);
  const activeUserIdRef = useRef<string | null>(null);
  const userRef = useRef(user);
  userRef.current = user;
  const unsubscribeLedgerRef = useRef<(() => void) | null>(null);
  const lastCommittedSnapshotRef = useRef<LedgerSnapshot | null>(null);
  const pendingOpsRef = useRef<PendingSyncOperation[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('loading');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState<PendingSyncOperation[]>([]);
  pendingOpsRef.current = pendingOps;
  const [conflicts, setConflicts] = useState<ConflictRecordItem[]>([]);
  const [legacyLocalData, setLegacyLocalData] = useState<LegacyLocalBundle | null>(null);

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [futureExpenses, setFutureExpenses] = useState<FutureExpenseRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>(() => buildDefaultCategories());
  const [accounts, setAccounts] = useState<FinancialAccountRecord[]>(() => buildDefaultAccounts());
  const [liabilities, setLiabilities] = useState<LiabilityAccountRecord[]>(() => buildDefaultLiabilities());
  const [transfers, setTransfers] = useState<FundTransferRecord[]>([]);
  const [adjustments, setAdjustments] = useState<BalanceAdjustmentRecord[]>([]);
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [platforms, setPlatforms] = useState<ShoppingPlatformRecord[]>(() => buildDefaultPlatforms());
  const [preferences, setPreferences] = useState<TrackerPreferences>(() => ({
    theme: readThemeCache(),
    monthlyBudgetCentavos: null,
    version: 1,
  }));

  const [calcMode, setCalcModeState] = useState<CalcMode>(() => readCalcMode());
  const [todayIso, setTodayIso] = useState<string>(() => getManilaTodayIso());

  const targetsRef = useRef(new Map<string, AmountTarget>());
  const focusedTargetRef = useRef<string | null>(null);
  const inFlightSaveCountRef = useRef(0);

  const registerAmountTarget = useCallback((t: AmountTarget) => {
    targetsRef.current.set(t.id, t);
  }, []);
  const unregisterAmountTarget = useCallback((id: string) => {
    targetsRef.current.delete(id);
    if (focusedTargetRef.current === id) focusedTargetRef.current = null;
  }, []);
  const focusAmountTarget = useCallback((id: string) => {
    if (targetsRef.current.has(id)) focusedTargetRef.current = id;
  }, []);
  const applyCalculatorResultToTarget = useCallback((val: string) => {
    const all = Array.from(targetsRef.current.values());
    if (all.length === 0) {
      return { ok: false, message: 'Open an Income, Expense, or Future Expense form to insert this amount.' };
    }
    const maxPriority = Math.max(...all.map((t) => t.priority));
    const candidates = all.filter((t) => t.priority === maxPriority);
    const chosen = candidates.find((t) => t.id === focusedTargetRef.current) ?? candidates[candidates.length - 1];
    chosen.setAmount(val);
    return { ok: true, targetLabel: chosen.label };
  }, []);

  const setCalcMode = useCallback((mode: CalcMode) => {
    setCalcModeState(mode);
    try {
      localStorage.setItem(CALC_MODE_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    saveThemeCache(preferences.theme);
  }, [preferences.theme]);

  useEffect(() => {
    const timer = setInterval(() => {
      const next = getManilaTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const refreshLegacyLocalData = useCallback(async () => {
    const found = await inspectLegacyLocalData();
    setLegacyLocalData(found);
    return found;
  }, []);

  const clearInMemoryLedger = useCallback(() => {
    lastCommittedSnapshotRef.current = null;
    setTransactions([]);
    setDeliveries([]);
    setFutureExpenses([]);
    setCategories(buildDefaultCategories());
    setAccounts(buildDefaultAccounts());
    setLiabilities(buildDefaultLiabilities());
    setTransfers([]);
    setAdjustments([]);
    setRepayments([]);
    setPlatforms(buildDefaultPlatforms());
    setPreferences({ theme: readThemeCache(), monthlyBudgetCentavos: null, version: 1 });
    setPendingOps([]);
    setConflicts([]);
    setSyncError(null);
    setLastSyncedAt(null);
    inFlightSaveCountRef.current = 0;
  }, []);

  const applySnapshot = useCallback(
    (snapshot: LedgerSnapshot, gen: number, expectedUserId: string, overlayPending = true) => {
      if (sessionGenerationRef.current !== gen || activeUserIdRef.current !== expectedUserId) return;
      const currentUser = userRef.current;
      const baseSafe = normalizeLedgerSnapshot(snapshot, currentUser);
      lastCommittedSnapshotRef.current = baseSafe;

      let displaySnapshot = baseSafe;
      const queued = overlayPending ? pendingOpsRef.current.filter((o) => o.userId === expectedUserId) : [];
      if (queued.length > 0) {
        try {
          displaySnapshot = applyLedgerOperations(
            baseSafe,
            queued.map((o) => ({
              kind: o.kind,
              action: o.action,
              recordId: o.recordId,
              payload: o.payload,
            })),
            { skipVersionCheck: true }
          ).snapshot;
        } catch {
          displaySnapshot = baseSafe;
        }
      }

      setTransactions(displaySnapshot.transactions);
      setDeliveries(displaySnapshot.deliveries);
      setFutureExpenses(displaySnapshot.futureExpenses);
      setCategories(displaySnapshot.categories);
      setAccounts(displaySnapshot.accounts);
      setLiabilities(displaySnapshot.liabilities);
      setTransfers(displaySnapshot.transfers);
      setAdjustments(displaySnapshot.adjustments);
      setRepayments(displaySnapshot.repayments);
      setPlatforms(displaySnapshot.platforms);
      setPreferences(displaySnapshot.preferences);
      saveThemeCache(displaySnapshot.preferences.theme);
      if (
        snapshot?.user?.id &&
        (!currentUser ||
          currentUser.id !== baseSafe.user.id ||
          currentUser.username !== baseSafe.user.username ||
          currentUser.trackerOwnerName !== baseSafe.user.trackerOwnerName ||
          currentUser.updatedAt !== baseSafe.user.updatedAt)
      ) {
        setAuthenticatedUser(baseSafe.user);
      }
    },
    [setAuthenticatedUser]
  );

  const getBaseSnapshotForUser = useCallback(
    (uid: string): LedgerSnapshot => {
      if (lastCommittedSnapshotRef.current && lastCommittedSnapshotRef.current.user.id === uid) {
        return lastCommittedSnapshotRef.current;
      }
      const now = new Date().toISOString();
      return normalizeLedgerSnapshot(
        {
          user: userRef.current ?? {
            id: uid,
            username: 'KwartaKo User',
            usernameNormalized: 'kwartako_user',
            trackerOwnerName: 'KwartaKo User',
            createdAt: now,
            updatedAt: now,
          },
          transactions,
          futureExpenses,
          deliveries,
          categories,
          accounts,
          liabilities,
          transfers,
          adjustments,
          repayments,
          platforms,
          preferences,
          serverSeq: 1,
        },
        userRef.current
      );
    },
    [
      accounts,
      adjustments,
      categories,
      deliveries,
      futureExpenses,
      liabilities,
      platforms,
      preferences,
      repayments,
      transactions,
      transfers,
    ]
  );

  const flushPendingOpsForActiveUser = useCallback(
    async (userId: string, gen: number, opsOverride?: PendingSyncOperation[]): Promise<boolean> => {
      const ops = opsOverride ?? (await loadPendingOpsForUser(userId));
      const ownedOps = ops.filter((o) => o.userId === userId);
      if (ownedOps.length === 0) return true;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline_pending');
        return false;
      }

      setSyncStatus('saving');
      let allSucceeded = true;
      let latestSnap = getBaseSnapshotForUser(userId);

      for (const op of ownedOps) {
        if (sessionGenerationRef.current !== gen || activeUserIdRef.current !== userId) {
          return false;
        }
        try {
          const res = await commitLedgerOperationsToFirestore({
            uid: userId,
            currentSnapshot: latestSnap,
            operations: [
              {
                kind: op.kind,
                action: op.action,
                recordId: op.recordId,
                payload: op.payload,
                expectedVersion: op.expectedVersion,
              },
            ],
          });
          latestSnap = res.snapshot;
          lastCommittedSnapshotRef.current = latestSnap;
          await removePendingOp(op.opId);
          setPendingOps((prev) => prev.filter((p) => p.opId !== op.opId));
        } catch (err) {
          allSucceeded = false;
          if (err instanceof LedgerConflictError) {
            await removePendingOp(op.opId);
            setPendingOps((prev) => prev.filter((p) => p.opId !== op.opId));
            setConflicts((prev) => [
              ...prev,
              {
                id: generateId('conflict'),
                opId: op.opId,
                detectedAt: new Date().toISOString(),
                ...err.conflict,
              },
            ]);
            setSyncStatus('failed');
            setSyncError('A record was edited on another device. Review the conflict to continue.');
          } else if (isOfflineOrTransientSyncError(err)) {
            setSyncStatus('offline_pending');
            setSyncError('Offline — changes queued safely and will sync when reconnected.');
            return false;
          } else {
            setSyncStatus('failed');
            setSyncError(err instanceof Error ? err.message : 'Synchronization failed.');
            return false;
          }
        }
      }

      if (allSucceeded && sessionGenerationRef.current === gen) {
        const freshSnap = await fetchFirestoreLedgerSnapshot(userId, userRef.current ?? undefined);
        applySnapshot(freshSnap, gen, userId, false);
        setSyncError(null);
        setLastSyncedAt(new Date().toISOString());
        setSyncStatus('saved');
      }
      return allSucceeded;
    },
    [applySnapshot, getBaseSnapshotForUser]
  );

  const reloadFromCloud = useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    const gen = sessionGenerationRef.current;
    try {
      const snap = await fetchFirestoreLedgerSnapshot(uid, userRef.current ?? undefined);
      if (sessionGenerationRef.current !== gen) return;
      const remaining = await loadPendingOpsForUser(uid);
      if (sessionGenerationRef.current !== gen) return;
      setPendingOps(remaining);
      pendingOpsRef.current = remaining;
      applySnapshot(snap, gen, uid, true);
      if (remaining.length > 0) {
        await flushPendingOpsForActiveUser(uid, gen, remaining);
      } else {
        setSyncStatus('saved');
        setLastSyncedAt(new Date().toISOString());
        setSyncError(null);
      }
    } catch (err) {
      if (isOfflineOrTransientSyncError(err)) {
        setSyncStatus('offline_pending');
        setSyncError('Offline — showing cached local records.');
      } else {
        setSyncStatus('failed');
        setSyncError(err instanceof Error ? err.message : 'Failed to load cloud records.');
      }
    }
  }, [applySnapshot, flushPendingOpsForActiveUser]);

  useEffect(() => {
    sessionGenerationRef.current += 1;
    const gen = sessionGenerationRef.current;
    activeUserIdRef.current = activeUserId;

    if (unsubscribeLedgerRef.current) {
      unsubscribeLedgerRef.current();
      unsubscribeLedgerRef.current = null;
    }

    if (!activeUserId) {
      clearInMemoryLedger();
      setIsLoading(false);
      setSyncStatus('loading');
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setSyncStatus('loading');
    setSyncError(null);
    setConflicts([]);

    Promise.all([
      fetchFirestoreLedgerSnapshot(activeUserId, userRef.current ?? undefined),
      loadPendingOpsForUser(activeUserId),
      inspectLegacyLocalData(),
    ])
      .then(async ([snapshot, userPending, legacy]) => {
        if (cancelled || sessionGenerationRef.current !== gen || activeUserIdRef.current !== activeUserId) return;
        setPendingOps(userPending);
        pendingOpsRef.current = userPending;
        applySnapshot(snapshot, gen, activeUserId, true);
        setLegacyLocalData(legacy);
        setIsLoading(false);

        if (userPending.length > 0) {
          await flushPendingOpsForActiveUser(activeUserId, gen, userPending);
        } else {
          setLastSyncedAt(new Date().toISOString());
          setSyncStatus('saved');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setIsLoading(false);
        setSyncStatus(isOfflineOrTransientSyncError(err) ? 'offline_pending' : 'failed');
        setSyncError(err instanceof Error ? err.message : 'Failed to load cloud records.');
      });

    const fallbackUser = userRef.current ?? {
      id: activeUserId,
      username: 'KwartaKo User',
      usernameNormalized: 'kwartako_user',
      trackerOwnerName: 'KwartaKo User',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const unsub = subscribeFirestoreLedger({
      uid: activeUserId,
      fallbackUser,
      onUpdate: (liveSnapshot) => {
        if (cancelled || sessionGenerationRef.current !== gen || activeUserIdRef.current !== activeUserId) return;
        if (inFlightSaveCountRef.current > 0) return;
        applySnapshot(liveSnapshot, gen, activeUserId, true);
        setIsLoading(false);
        if (pendingOpsRef.current.length === 0) {
          setLastSyncedAt(new Date().toISOString());
          setSyncStatus((curr) => (curr === 'failed' ? curr : 'saved'));
        }
      },
      onError: (err) => {
        if (cancelled || sessionGenerationRef.current !== gen) return;
        if (isOfflineOrTransientSyncError(err)) {
          setSyncStatus('offline_pending');
          setSyncError('Offline — changes queued safely until reconnected.');
        } else {
          setSyncStatus('failed');
          setSyncError(err.message || 'Real-time cloud listener encountered an error.');
        }
      },
    });
    unsubscribeLedgerRef.current = unsub;

    const handleOnline = () => {
      if (sessionGenerationRef.current === gen && activeUserIdRef.current === activeUserId) {
        flushPendingOpsForActiveUser(activeUserId, gen);
      }
    };
    const handleOffline = () => {
      if (sessionGenerationRef.current === gen) {
        setSyncStatus((prev) => (prev === 'saved' || prev === 'saving' ? 'offline_pending' : prev));
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      if (unsubscribeLedgerRef.current) {
        unsubscribeLedgerRef.current();
        unsubscribeLedgerRef.current = null;
      }
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [
    activeUserId,
    applySnapshot,
    clearInMemoryLedger,
    flushPendingOpsForActiveUser,
  ]);

  const sendAtomicMutation = useCallback(
    async (operations: SyncOpInput[]) => {
      const uid = activeUserIdRef.current;
      if (!uid) throw new Error('You must be signed in to save records.');
      const gen = sessionGenerationRef.current;
      const opId = generateId('op');

      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline) {
        for (const op of operations) {
          const queued: PendingSyncOperation = {
            opId: operations.length === 1 ? opId : generateId('op'),
            userId: uid,
            clientId: clientIdRef.current,
            kind: op.kind,
            action: op.action,
            recordId: op.recordId,
            payload: op.payload,
            expectedVersion: op.expectedVersion,
            createdAt: new Date().toISOString(),
          };
          await savePendingOp(queued);
          if (sessionGenerationRef.current === gen) {
            setPendingOps((prev) => {
              const next = [...prev, queued];
              pendingOpsRef.current = next;
              return next;
            });
          }
        }
        setSyncStatus('offline_pending');
        setSyncError('Offline — changes retained safely and queued for sync.');
        return;
      }

      inFlightSaveCountRef.current += 1;
      setSyncStatus('saving');
      setSyncError(null);

      try {
        const baseSnapshot = getBaseSnapshotForUser(uid);
        const res = await commitLedgerOperationsToFirestore({
          uid,
          currentSnapshot: baseSnapshot,
          operations,
        });
        if (sessionGenerationRef.current !== gen || activeUserIdRef.current !== uid) return;
        applySnapshot(res.snapshot, gen, uid, true);
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        if (sessionGenerationRef.current !== gen || activeUserIdRef.current !== uid) return;

        if (err instanceof LedgerConflictError) {
          setConflicts((prev) => [
            ...prev,
            {
              id: generateId('conflict'),
              opId,
              detectedAt: new Date().toISOString(),
              ...err.conflict,
            },
          ]);
          setSyncStatus('failed');
          setSyncError('Conflict detected: this record was changed on another device.');
          fetchFirestoreLedgerSnapshot(uid, userRef.current ?? undefined)
            .then((snap) => applySnapshot(snap, gen, uid, true))
            .catch(() => {});
          throw err;
        }

        if (isOfflineOrTransientSyncError(err)) {
          for (const op of operations) {
            const queued: PendingSyncOperation = {
              opId: operations.length === 1 ? opId : generateId('op'),
              userId: uid,
              clientId: clientIdRef.current,
              kind: op.kind,
              action: op.action,
              recordId: op.recordId,
              payload: op.payload,
              expectedVersion: op.expectedVersion,
              createdAt: new Date().toISOString(),
            };
            await savePendingOp(queued);
            setPendingOps((prev) => {
              const next = [...prev, queued];
              pendingOpsRef.current = next;
              return next;
            });
          }
          setSyncStatus('offline_pending');
          setSyncError('Connection lost — changes queued safely for sync.');
          return;
        }

        setSyncStatus('failed');
        setSyncError(err instanceof Error ? err.message : 'Synchronization failed.');
        fetchFirestoreLedgerSnapshot(uid, userRef.current ?? undefined)
          .then((snap) => applySnapshot(snap, gen, uid, true))
          .catch(() => {});
        throw err;
      } finally {
        inFlightSaveCountRef.current = Math.max(0, inFlightSaveCountRef.current - 1);
        if (sessionGenerationRef.current === gen && inFlightSaveCountRef.current === 0) {
          setSyncStatus((curr) => (curr === 'saving' ? 'saved' : curr));
        }
      }
    },
    [applySnapshot, getBaseSnapshotForUser]
  );

  // Transactions
  const addTransaction = useCallback(
    async (input: {
      id?: string;
      type: TransactionType;
      description: string;
      amountCentavos: number;
      date: string;
      category: string;
      notes: string;
      paymentMethod?: string;
      accountId?: string;
      liabilityId?: string;
      attachmentDataUrl?: string;
      attachmentUrl?: string;
      attachmentStoragePath?: string;
    }) => {
      const now = new Date().toISOString();
      const rec: TransactionRecord = {
        id: input.id || generateId(input.type === 'income' ? 'inc' : 'exp'),
        type: input.type,
        txSubtype: 'standard',
        description: input.description.trim(),
        amountCentavos: input.amountCentavos,
        date: input.date,
        category: input.category.trim(),
        notes: input.notes.trim(),
        paymentMethod: input.paymentMethod,
        accountId: input.accountId,
        liabilityId: input.liabilityId,
        attachmentDataUrl: input.attachmentDataUrl,
        attachmentUrl: input.attachmentUrl,
        attachmentStoragePath: input.attachmentStoragePath,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setTransactions((prev) => [rec, ...prev]);
      await sendAtomicMutation([{ kind: 'transaction', action: 'upsert', recordId: rec.id, payload: rec }]);
      return rec;
    },
    [sendAtomicMutation]
  );

  const updateTransaction = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          TransactionRecord,
          | 'type'
          | 'description'
          | 'amountCentavos'
          | 'date'
          | 'category'
          | 'notes'
          | 'paymentMethod'
          | 'accountId'
          | 'liabilityId'
          | 'attachmentDataUrl'
          | 'attachmentUrl'
          | 'attachmentStoragePath'
        >
      >
    ) => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const oldStoragePath = existing.attachmentStoragePath;
      const nextStoragePath =
        'attachmentStoragePath' in patch ? patch.attachmentStoragePath : existing.attachmentStoragePath;

      const updated: TransactionRecord = {
        ...existing,
        ...patch,
        description: patch.description !== undefined ? patch.description.trim() : existing.description,
        category: patch.category !== undefined ? patch.category.trim() : existing.category,
        notes: patch.notes !== undefined ? patch.notes.trim() : existing.notes,
        updatedAt: now,
      };
      setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
      await sendAtomicMutation([
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: id,
          payload: updated,
          expectedVersion: existing.version,
        },
      ]);

      if (oldStoragePath && oldStoragePath !== nextStoragePath) {
        deleteStorageObjectByPath(oldStoragePath).catch(() => {});
      }
    },
    [transactions, sendAtomicMutation]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const ops: SyncOpInput[] = [
        {
          kind: 'transaction',
          action: 'delete',
          recordId: id,
          payload: existing,
          expectedVersion: existing.version,
        },
      ];

      setTransactions((prev) => prev.filter((t) => t.id !== id));

      if (existing.linkedDeliveryId) {
        const linkedDel = deliveries.find((d) => d.id === existing.linkedDeliveryId);
        if (linkedDel) {
          const nextDel: DeliveryRecord = {
            ...linkedDel,
            linkToExpense: false,
            expenseLinkMode: linkedDel.linkedFutureExpenseId ? 'future' : 'none',
            linkedExpenseId: undefined,
            orderPaymentStatus: 'Unpaid',
            updatedAt: now,
          };
          setDeliveries((prev) => prev.map((d) => (d.id === linkedDel.id ? nextDel : d)));
          ops.push({
            kind: 'delivery',
            action: 'upsert',
            recordId: linkedDel.id,
            payload: nextDel,
            expectedVersion: linkedDel.version,
          });
        }
      }

      if (existing.linkedFutureExpenseId) {
        const linkedFe = futureExpenses.find((f) => f.id === existing.linkedFutureExpenseId);
        if (linkedFe) {
          const nextFe: FutureExpenseRecord = {
            ...linkedFe,
            linkedExpenseId: undefined,
            updatedAt: now,
          };
          setFutureExpenses((prev) => prev.map((f) => (f.id === linkedFe.id ? nextFe : f)));
          ops.push({
            kind: 'futureExpense',
            action: 'upsert',
            recordId: linkedFe.id,
            payload: nextFe,
            expectedVersion: linkedFe.version,
          });
        }
      }

      await sendAtomicMutation(ops);
      if (existing.attachmentStoragePath) {
        deleteStorageObjectByPath(existing.attachmentStoragePath).catch(() => {});
      }
    },
    [transactions, deliveries, futureExpenses, sendAtomicMutation]
  );

  // Future Expenses
  const addFutureExpense = useCallback(
    async (input: {
      description: string;
      expectedAmountCentavos: number;
      expectedPaymentDate: string;
      category: string;
      notes: string;
      paymentMethod?: string;
      accountId?: string;
      liabilityId?: string;
    }) => {
      const now = new Date().toISOString();
      const rec: FutureExpenseRecord = {
        id: generateId('fexp'),
        description: input.description.trim(),
        expectedAmountCentavos: input.expectedAmountCentavos,
        expectedPaymentDate: input.expectedPaymentDate,
        category: input.category.trim(),
        notes: input.notes.trim(),
        paymentMethod: input.paymentMethod,
        accountId: input.accountId,
        liabilityId: input.liabilityId,
        status: 'Pending',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setFutureExpenses((prev) => [rec, ...prev]);
      await sendAtomicMutation([{ kind: 'futureExpense', action: 'upsert', recordId: rec.id, payload: rec }]);
      return rec;
    },
    [sendAtomicMutation]
  );

  const updateFutureExpense = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          FutureExpenseRecord,
          'description' | 'expectedAmountCentavos' | 'expectedPaymentDate' | 'category' | 'notes' | 'paymentMethod' | 'accountId' | 'liabilityId'
        >
      >
    ) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const updated: FutureExpenseRecord = {
        ...existing,
        ...patch,
        description: patch.description !== undefined ? patch.description.trim() : existing.description,
        category: patch.category !== undefined ? patch.category.trim() : existing.category,
        notes: patch.notes !== undefined ? patch.notes.trim() : existing.notes,
        updatedAt: now,
      };
      setFutureExpenses((prev) => prev.map((f) => (f.id === id ? updated : f)));
      await sendAtomicMutation([
        {
          kind: 'futureExpense',
          action: 'upsert',
          recordId: id,
          payload: updated,
          expectedVersion: existing.version,
        },
      ]);
    },
    [futureExpenses, sendAtomicMutation]
  );

  const markFutureExpenseAsPaid = useCallback(
    async (
      id: string,
      actualAmountCentavos: number,
      actualPaymentDate: string,
      funding?: { paymentMethod?: string; accountId?: string; liabilityId?: string }
    ) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const linkedTx = existing.linkedExpenseId
        ? transactions.find((t) => t.id === existing.linkedExpenseId)
        : undefined;
      const txId = linkedTx?.id ?? generateId('exp');

      const accountId = funding?.accountId ?? existing.accountId;
      const liabilityId = funding?.liabilityId ?? existing.liabilityId;
      const paymentMethod = funding?.paymentMethod ?? existing.paymentMethod;

      const nextTx: TransactionRecord = {
        id: txId,
        type: 'expense',
        txSubtype: 'standard',
        description: existing.description.trim(),
        amountCentavos: actualAmountCentavos,
        date: actualPaymentDate,
        category: existing.category,
        notes: existing.notes.trim(),
        paymentMethod,
        accountId,
        liabilityId,
        linkedDeliveryId: existing.linkedDeliveryId,
        linkedFutureExpenseId: existing.id,
        version: linkedTx?.version ?? 1,
        createdAt: linkedTx?.createdAt ?? now,
        updatedAt: now,
      };

      const nextFe: FutureExpenseRecord = {
        ...existing,
        paymentMethod,
        accountId,
        liabilityId,
        status: 'Paid',
        actualAmountCentavos,
        actualPaymentDate,
        linkedExpenseId: txId,
        updatedAt: now,
      };

      const ops: SyncOpInput[] = [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: txId,
          payload: nextTx,
          expectedVersion: linkedTx?.version,
        },
        {
          kind: 'futureExpense',
          action: 'upsert',
          recordId: id,
          payload: nextFe,
          expectedVersion: existing.version,
        },
      ];

      setTransactions((prev) => (linkedTx ? prev.map((t) => (t.id === txId ? nextTx : t)) : [nextTx, ...prev]));
      setFutureExpenses((prev) => prev.map((f) => (f.id === id ? nextFe : f)));

      if (existing.linkedDeliveryId) {
        const del = deliveries.find((d) => d.id === existing.linkedDeliveryId);
        if (del) {
          const nextDel: DeliveryRecord = {
            ...del,
            linkedExpenseId: txId,
            linkToExpense: true,
            orderPaymentStatus: 'Paid',
            paymentMethod: paymentMethod ?? del.paymentMethod,
            accountId: accountId ?? del.accountId,
            liabilityId: liabilityId ?? del.liabilityId,
            updatedAt: now,
          };
          setDeliveries((prev) => prev.map((d) => (d.id === del.id ? nextDel : d)));
          ops.push({
            kind: 'delivery',
            action: 'upsert',
            recordId: del.id,
            payload: nextDel,
            expectedVersion: del.version,
          });
        }
      }

      await sendAtomicMutation(ops);
    },
    [futureExpenses, transactions, deliveries, sendAtomicMutation]
  );

  const markFutureExpenseAsUnpaid = useCallback(
    async (id: string, removeLinkedExpense = true) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const nextFe: FutureExpenseRecord = {
        ...existing,
        status: 'Pending',
        actualAmountCentavos: undefined,
        actualPaymentDate: undefined,
        linkedExpenseId: removeLinkedExpense ? undefined : existing.linkedExpenseId,
        updatedAt: now,
      };

      const ops: SyncOpInput[] = [
        {
          kind: 'futureExpense',
          action: 'upsert',
          recordId: id,
          payload: nextFe,
          expectedVersion: existing.version,
        },
      ];

      setFutureExpenses((prev) => prev.map((f) => (f.id === id ? nextFe : f)));

      if (removeLinkedExpense && existing.linkedExpenseId) {
        const linkedTx = transactions.find((t) => t.id === existing.linkedExpenseId);
        setTransactions((prev) => prev.filter((t) => t.id !== existing.linkedExpenseId));
        if (linkedTx) {
          ops.push({
            kind: 'transaction',
            action: 'delete',
            recordId: linkedTx.id,
            payload: linkedTx,
            expectedVersion: linkedTx.version,
          });
        }
        if (existing.linkedDeliveryId) {
          const del = deliveries.find((d) => d.id === existing.linkedDeliveryId);
          if (del) {
            const nextDel: DeliveryRecord = {
              ...del,
              linkedExpenseId: undefined,
              linkToExpense: false,
              orderPaymentStatus: 'Unpaid',
              updatedAt: now,
            };
            setDeliveries((prev) => prev.map((d) => (d.id === del.id ? nextDel : d)));
            ops.push({
              kind: 'delivery',
              action: 'upsert',
              recordId: del.id,
              payload: nextDel,
              expectedVersion: del.version,
            });
          }
        }
      }

      await sendAtomicMutation(ops);
    },
    [futureExpenses, transactions, deliveries, sendAtomicMutation]
  );

  const cancelFutureExpense = useCallback(
    async (id: string) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const nextFe: FutureExpenseRecord = {
        ...existing,
        status: 'Cancelled',
        actualAmountCentavos: undefined,
        actualPaymentDate: undefined,
        linkedExpenseId: undefined,
        updatedAt: now,
      };
      const ops: SyncOpInput[] = [
        {
          kind: 'futureExpense',
          action: 'upsert',
          recordId: id,
          payload: nextFe,
          expectedVersion: existing.version,
        },
      ];
      setFutureExpenses((prev) => prev.map((f) => (f.id === id ? nextFe : f)));
      if (existing.linkedExpenseId) {
        const linkedTx = transactions.find((t) => t.id === existing.linkedExpenseId);
        setTransactions((prev) => prev.filter((t) => t.id !== existing.linkedExpenseId));
        if (linkedTx) {
          ops.push({
            kind: 'transaction',
            action: 'delete',
            recordId: linkedTx.id,
            payload: linkedTx,
            expectedVersion: linkedTx.version,
          });
        }
      }
      await sendAtomicMutation(ops);
    },
    [futureExpenses, transactions, sendAtomicMutation]
  );

  const reopenFutureExpense = useCallback(
    async (id: string) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const nextFe: FutureExpenseRecord = { ...existing, status: 'Pending', updatedAt: now };
      setFutureExpenses((prev) => prev.map((f) => (f.id === id ? nextFe : f)));
      await sendAtomicMutation([
        {
          kind: 'futureExpense',
          action: 'upsert',
          recordId: id,
          payload: nextFe,
          expectedVersion: existing.version,
        },
      ]);
    },
    [futureExpenses, sendAtomicMutation]
  );

  const deleteFutureExpense = useCallback(
    async (id: string, deleteLinkedExpense = true) => {
      const existing = futureExpenses.find((f) => f.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const ops: SyncOpInput[] = [
        {
          kind: 'futureExpense',
          action: 'delete',
          recordId: id,
          payload: existing,
          expectedVersion: existing.version,
        },
      ];
      setFutureExpenses((prev) => prev.filter((f) => f.id !== id));

      if (existing.linkedExpenseId) {
        const linkedTx = transactions.find((t) => t.id === existing.linkedExpenseId);
        if (deleteLinkedExpense) {
          setTransactions((prev) => prev.filter((t) => t.id !== existing.linkedExpenseId && t.linkedFutureExpenseId !== id));
          if (linkedTx) {
            ops.push({
              kind: 'transaction',
              action: 'delete',
              recordId: linkedTx.id,
              payload: linkedTx,
              expectedVersion: linkedTx.version,
            });
          }
        } else if (linkedTx) {
          const unlinked: TransactionRecord = { ...linkedTx, linkedFutureExpenseId: undefined, updatedAt: now };
          setTransactions((prev) => prev.map((t) => (t.id === linkedTx.id ? unlinked : t)));
          ops.push({
            kind: 'transaction',
            action: 'upsert',
            recordId: linkedTx.id,
            payload: unlinked,
            expectedVersion: linkedTx.version,
          });
        }
      }

      if (existing.linkedDeliveryId) {
        const del = deliveries.find((d) => d.id === existing.linkedDeliveryId);
        if (del) {
          const nextDel: DeliveryRecord = {
            ...del,
            expenseLinkMode: del.linkedExpenseId && !deleteLinkedExpense ? 'actual' : 'none',
            linkToExpense: Boolean(del.linkedExpenseId && !deleteLinkedExpense),
            linkedFutureExpenseId: undefined,
            linkedExpenseId: deleteLinkedExpense ? undefined : del.linkedExpenseId,
            updatedAt: now,
          };
          setDeliveries((prev) => prev.map((d) => (d.id === del.id ? nextDel : d)));
          ops.push({
            kind: 'delivery',
            action: 'upsert',
            recordId: del.id,
            payload: nextDel,
            expectedVersion: del.version,
          });
        }
      }

      await sendAtomicMutation(ops);
    },
    [futureExpenses, transactions, deliveries, sendAtomicMutation]
  );

  // Orders & Deliveries
  const addDelivery = useCallback(
    async (input: {
      itemName: string;
      amountCentavos: number;
      orderDate: string;
      expectedDeliveryDate: string;
      actualDeliveryDate?: string;
      status: DeliveryStatus;
      platform?: string;
      category?: string;
      paymentMethod?: string;
      accountId?: string;
      liabilityId?: string;
      orderPaymentStatus?: OrderPaymentStatus;
      trackingNumber?: string;
      notes: string;
      linkToExpense?: boolean;
      expenseLinkMode?: ExpenseLinkMode;
    }) => {
      const now = new Date().toISOString();
      const delId = generateId('del');
      const mode = getDeliveryLinkMode(input);
      const linkedExpenseId = mode === 'actual' ? generateId('exp') : undefined;
      const linkedFutureExpenseId = mode === 'future' ? generateId('fexp') : undefined;

      const delivery: DeliveryRecord = {
        id: delId,
        itemName: input.itemName.trim(),
        amountCentavos: input.amountCentavos,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate,
        actualDeliveryDate: input.actualDeliveryDate || undefined,
        status: input.status,
        platform: input.platform?.trim() || 'Shopee',
        category: input.category?.trim() || 'Shopping',
        paymentMethod: input.paymentMethod,
        accountId: input.accountId,
        liabilityId: input.liabilityId,
        orderPaymentStatus: input.orderPaymentStatus ?? (mode === 'actual' ? 'Paid' : 'Unpaid'),
        trackingNumber: input.trackingNumber?.trim() || undefined,
        notes: input.notes.trim(),
        linkToExpense: mode === 'actual',
        expenseLinkMode: mode,
        linkedExpenseId,
        linkedFutureExpenseId,
        provider: 'manual',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      const ops: SyncOpInput[] = [{ kind: 'delivery', action: 'upsert', recordId: delId, payload: delivery }];
      setDeliveries((prev) => [delivery, ...prev]);

      if (mode === 'actual' && linkedExpenseId) {
        const tx = buildDeliveryExpenseTx(delivery, linkedExpenseId);
        setTransactions((prev) => [tx, ...prev]);
        ops.push({ kind: 'transaction', action: 'upsert', recordId: tx.id, payload: tx });
      } else if (mode === 'future' && linkedFutureExpenseId) {
        const fe = buildDeliveryFutureExpense(delivery, linkedFutureExpenseId);
        setFutureExpenses((prev) => [fe, ...prev]);
        ops.push({ kind: 'futureExpense', action: 'upsert', recordId: fe.id, payload: fe });
      }

      await sendAtomicMutation(ops);
      return delivery;
    },
    [sendAtomicMutation]
  );

  const updateDelivery = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          DeliveryRecord,
          | 'itemName'
          | 'amountCentavos'
          | 'orderDate'
          | 'expectedDeliveryDate'
          | 'actualDeliveryDate'
          | 'status'
          | 'platform'
          | 'category'
          | 'paymentMethod'
          | 'accountId'
          | 'liabilityId'
          | 'orderPaymentStatus'
          | 'trackingNumber'
          | 'notes'
          | 'linkToExpense'
          | 'expenseLinkMode'
        >
      >
    ) => {
      const existing = deliveries.find((d) => d.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const prevMode = existing.expenseLinkMode ?? (existing.linkToExpense ? 'actual' : 'none');
      const nextMode: ExpenseLinkMode =
        patch.expenseLinkMode !== undefined
          ? patch.expenseLinkMode
          : patch.linkToExpense !== undefined
            ? patch.linkToExpense
              ? 'actual'
              : 'none'
            : prevMode;

      let linkedExpId = existing.linkedExpenseId;
      let linkedFeId = existing.linkedFutureExpenseId;
      const ops: SyncOpInput[] = [];

      const draft: DeliveryRecord = {
        ...existing,
        ...patch,
        itemName: patch.itemName === undefined ? existing.itemName : patch.itemName.trim(),
        platform: patch.platform === undefined ? existing.platform : patch.platform.trim() || 'Shopee',
        category: patch.category === undefined ? existing.category : patch.category.trim() || 'Shopping',
        trackingNumber:
          patch.trackingNumber === undefined ? existing.trackingNumber : patch.trackingNumber.trim() || undefined,
        notes: patch.notes === undefined ? existing.notes : patch.notes.trim(),
        actualDeliveryDate:
          patch.actualDeliveryDate === undefined ? existing.actualDeliveryDate : patch.actualDeliveryDate || undefined,
        linkToExpense: nextMode === 'actual',
        expenseLinkMode: nextMode,
        updatedAt: now,
      };

      if (nextMode === 'actual') {
        if (linkedFeId) {
          const oldFe = futureExpenses.find((f) => f.id === linkedFeId);
          setFutureExpenses((prev) => prev.filter((f) => f.id !== linkedFeId));
          if (oldFe) {
            if (oldFe.linkedExpenseId) linkedExpId = oldFe.linkedExpenseId;
            ops.push({
              kind: 'futureExpense',
              action: 'delete',
              recordId: oldFe.id,
              payload: oldFe,
              expectedVersion: oldFe.version,
            });
          }
          linkedFeId = undefined;
        }
        const matchTx =
          (linkedExpId ? transactions.find((t) => t.id === linkedExpId) : undefined) ??
          transactions.find((t) => t.linkedDeliveryId === id);
        if (matchTx) {
          linkedExpId = matchTx.id;
          const updatedTx: TransactionRecord = {
            ...buildDeliveryExpenseTx(draft, matchTx.id, matchTx),
            linkedFutureExpenseId: undefined,
          };
          setTransactions((prev) => prev.map((t) => (t.id === matchTx.id ? updatedTx : t)));
          ops.push({
            kind: 'transaction',
            action: 'upsert',
            recordId: matchTx.id,
            payload: updatedTx,
            expectedVersion: matchTx.version,
          });
        } else {
          linkedExpId = generateId('exp');
          const newTx = buildDeliveryExpenseTx(draft, linkedExpId);
          setTransactions((prev) => [newTx, ...prev]);
          ops.push({ kind: 'transaction', action: 'upsert', recordId: linkedExpId, payload: newTx });
        }
      } else if (nextMode === 'future') {
        if (prevMode === 'actual' && linkedExpId) {
          const oldTx = transactions.find((t) => t.id === linkedExpId);
          setTransactions((prev) => prev.filter((t) => t.id !== linkedExpId));
          if (oldTx) {
            ops.push({
              kind: 'transaction',
              action: 'delete',
              recordId: oldTx.id,
              payload: oldTx,
              expectedVersion: oldTx.version,
            });
          }
          linkedExpId = undefined;
        }
        const matchFe =
          (linkedFeId ? futureExpenses.find((f) => f.id === linkedFeId) : undefined) ??
          futureExpenses.find((f) => f.linkedDeliveryId === id);
        if (matchFe) {
          linkedFeId = matchFe.id;
          const updatedFe = buildDeliveryFutureExpense(draft, matchFe.id, matchFe);
          setFutureExpenses((prev) => prev.map((f) => (f.id === matchFe.id ? updatedFe : f)));
          ops.push({
            kind: 'futureExpense',
            action: 'upsert',
            recordId: matchFe.id,
            payload: updatedFe,
            expectedVersion: matchFe.version,
          });
          if (matchFe.status === 'Paid' && matchFe.linkedExpenseId) {
            linkedExpId = matchFe.linkedExpenseId;
            const paidTx = transactions.find((t) => t.id === matchFe.linkedExpenseId);
            if (paidTx) {
              const updatedPaidTx = {
                ...paidTx,
                description: updatedFe.description,
                notes: updatedFe.notes,
                updatedAt: now,
              };
              setTransactions((prev) => prev.map((t) => (t.id === paidTx.id ? updatedPaidTx : t)));
              ops.push({
                kind: 'transaction',
                action: 'upsert',
                recordId: paidTx.id,
                payload: updatedPaidTx,
                expectedVersion: paidTx.version,
              });
            }
          }
        } else {
          linkedFeId = generateId('fexp');
          const newFe = buildDeliveryFutureExpense(draft, linkedFeId);
          setFutureExpenses((prev) => [newFe, ...prev]);
          ops.push({ kind: 'futureExpense', action: 'upsert', recordId: linkedFeId, payload: newFe });
        }
      } else {
        if (linkedExpId) {
          const oldTx = transactions.find((t) => t.id === linkedExpId);
          setTransactions((prev) => prev.filter((t) => t.id !== linkedExpId));
          if (oldTx) {
            ops.push({
              kind: 'transaction',
              action: 'delete',
              recordId: oldTx.id,
              payload: oldTx,
              expectedVersion: oldTx.version,
            });
          }
          linkedExpId = undefined;
        }
        if (linkedFeId) {
          const oldFe = futureExpenses.find((f) => f.id === linkedFeId);
          if (oldFe?.linkedExpenseId) {
            const paidTx = transactions.find((t) => t.id === oldFe.linkedExpenseId);
            setTransactions((prev) => prev.filter((t) => t.id !== oldFe.linkedExpenseId));
            if (paidTx) {
              ops.push({
                kind: 'transaction',
                action: 'delete',
                recordId: paidTx.id,
                payload: paidTx,
                expectedVersion: paidTx.version,
              });
            }
          }
          setFutureExpenses((prev) => prev.filter((f) => f.id !== linkedFeId));
          if (oldFe) {
            ops.push({
              kind: 'futureExpense',
              action: 'delete',
              recordId: oldFe.id,
              payload: oldFe,
              expectedVersion: oldFe.version,
            });
          }
          linkedFeId = undefined;
        }
      }

      const finalDelivery: DeliveryRecord = {
        ...draft,
        linkedExpenseId: linkedExpId,
        linkedFutureExpenseId: linkedFeId,
      };
      setDeliveries((prev) => prev.map((d) => (d.id === id ? finalDelivery : d)));
      ops.unshift({
        kind: 'delivery',
        action: 'upsert',
        recordId: id,
        payload: finalDelivery,
        expectedVersion: existing.version,
      });

      await sendAtomicMutation(ops);
    },
    [deliveries, transactions, futureExpenses, sendAtomicMutation]
  );

  const updateDeliveryStatus = useCallback(
    async (id: string, status: DeliveryStatus) => {
      const existing = deliveries.find((d) => d.id === id);
      if (!existing) return;
      const actualDeliveryDate =
        status === 'Delivered' ? existing.actualDeliveryDate || todayIso : existing.actualDeliveryDate;
      await updateDelivery(id, { status, actualDeliveryDate });
    },
    [deliveries, todayIso, updateDelivery]
  );

  const recordOrderAsExpense = useCallback(
    async (
      deliveryId: string,
      input: {
        description: string;
        amountCentavos: number;
        date: string;
        category: string;
        paymentMethod: string;
        accountId?: string;
        liabilityId?: string;
        notes?: string;
      }
    ) => {
      const existing = deliveries.find((d) => d.id === deliveryId);
      if (!existing) throw new Error('Order record not found.');
      if (existing.linkedExpenseId) {
        const alreadyTx = transactions.find((t) => t.id === existing.linkedExpenseId);
        if (alreadyTx) return alreadyTx;
      }
      const existingLinkedByRef = transactions.find((t) => t.linkedDeliveryId === deliveryId);
      if (existingLinkedByRef) return existingLinkedByRef;

      const now = new Date().toISOString();
      const txId = generateId('exp');
      const newTx: TransactionRecord = {
        id: txId,
        type: 'expense',
        txSubtype: 'standard',
        description: input.description.trim() || existing.itemName,
        amountCentavos: input.amountCentavos,
        date: input.date,
        category: input.category.trim() || existing.category || 'Shopping',
        notes: (input.notes ?? existing.notes).trim(),
        paymentMethod: input.paymentMethod,
        accountId: input.accountId,
        liabilityId: input.liabilityId,
        linkedDeliveryId: existing.id,
        linkedFutureExpenseId: existing.linkedFutureExpenseId,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };

      const nextDel: DeliveryRecord = {
        ...existing,
        category: newTx.category,
        paymentMethod: input.paymentMethod,
        accountId: input.accountId,
        liabilityId: input.liabilityId,
        orderPaymentStatus: 'Paid',
        linkToExpense: true,
        expenseLinkMode: 'actual',
        linkedExpenseId: txId,
        updatedAt: now,
      };

      const ops: SyncOpInput[] = [
        { kind: 'transaction', action: 'upsert', recordId: txId, payload: newTx },
        { kind: 'delivery', action: 'upsert', recordId: existing.id, payload: nextDel, expectedVersion: existing.version },
      ];

      setTransactions((prev) => [newTx, ...prev]);
      setDeliveries((prev) => prev.map((d) => (d.id === existing.id ? nextDel : d)));

      if (existing.linkedFutureExpenseId) {
        const fe = futureExpenses.find((f) => f.id === existing.linkedFutureExpenseId);
        if (fe) {
          const nextFe: FutureExpenseRecord = {
            ...fe,
            status: 'Paid',
            actualAmountCentavos: input.amountCentavos,
            actualPaymentDate: input.date,
            paymentMethod: input.paymentMethod,
            accountId: input.accountId,
            liabilityId: input.liabilityId,
            linkedExpenseId: txId,
            updatedAt: now,
          };
          setFutureExpenses((prev) => prev.map((f) => (f.id === fe.id ? nextFe : f)));
          ops.push({ kind: 'futureExpense', action: 'upsert', recordId: fe.id, payload: nextFe, expectedVersion: fe.version });
        }
      }

      await sendAtomicMutation(ops);
      return newTx;
    },
    [deliveries, transactions, futureExpenses, sendAtomicMutation]
  );

  const deleteDelivery = useCallback(
    async (id: string, deleteLinkedRecord = true) => {
      const existing = deliveries.find((d) => d.id === id);
      if (!existing) return;
      const now = new Date().toISOString();
      const ops: SyncOpInput[] = [
        {
          kind: 'delivery',
          action: 'delete',
          recordId: id,
          payload: existing,
          expectedVersion: existing.version,
        },
      ];
      setDeliveries((prev) => prev.filter((d) => d.id !== id));

      if (existing.linkedFutureExpenseId) {
        const linkedFe = futureExpenses.find((f) => f.id === existing.linkedFutureExpenseId);
        if (deleteLinkedRecord) {
          setFutureExpenses((prev) => prev.filter((f) => f.id !== existing.linkedFutureExpenseId));
          if (linkedFe) {
            ops.push({
              kind: 'futureExpense',
              action: 'delete',
              recordId: linkedFe.id,
              payload: linkedFe,
              expectedVersion: linkedFe.version,
            });
          }
          const linkedTxIds = new Set(
            [linkedFe?.linkedExpenseId, existing.linkedExpenseId].filter(Boolean) as string[]
          );
          for (const txId of linkedTxIds) {
            const tx = transactions.find((t) => t.id === txId);
            if (tx) {
              ops.push({
                kind: 'transaction',
                action: 'delete',
                recordId: tx.id,
                payload: tx,
                expectedVersion: tx.version,
              });
            }
          }
          setTransactions((prev) => prev.filter((t) => !linkedTxIds.has(t.id) && t.linkedDeliveryId !== id));
        } else {
          if (linkedFe) {
            const unlinkedFe: FutureExpenseRecord = { ...linkedFe, linkedDeliveryId: undefined, updatedAt: now };
            setFutureExpenses((prev) => prev.map((f) => (f.id === linkedFe.id ? unlinkedFe : f)));
            ops.push({
              kind: 'futureExpense',
              action: 'upsert',
              recordId: linkedFe.id,
              payload: unlinkedFe,
              expectedVersion: linkedFe.version,
            });
          }
          if (existing.linkedExpenseId) {
            const tx = transactions.find((t) => t.id === existing.linkedExpenseId);
            if (tx) {
              const unlinkedTx: TransactionRecord = { ...tx, linkedDeliveryId: undefined, updatedAt: now };
              setTransactions((prev) => prev.map((t) => (t.id === tx.id ? unlinkedTx : t)));
              ops.push({
                kind: 'transaction',
                action: 'upsert',
                recordId: tx.id,
                payload: unlinkedTx,
                expectedVersion: tx.version,
              });
            }
          }
        }
      } else if (existing.linkedExpenseId) {
        const tx = transactions.find((t) => t.id === existing.linkedExpenseId);
        if (deleteLinkedRecord) {
          setTransactions((prev) => prev.filter((t) => t.id !== existing.linkedExpenseId));
          if (tx) {
            ops.push({
              kind: 'transaction',
              action: 'delete',
              recordId: tx.id,
              payload: tx,
              expectedVersion: tx.version,
            });
          }
        } else if (tx) {
          const unlinkedTx: TransactionRecord = { ...tx, linkedDeliveryId: undefined, updatedAt: now };
          setTransactions((prev) => prev.map((t) => (t.id === tx.id ? unlinkedTx : t)));
          ops.push({
            kind: 'transaction',
            action: 'upsert',
            recordId: tx.id,
            payload: unlinkedTx,
            expectedVersion: tx.version,
          });
        }
      }

      await sendAtomicMutation(ops);
    },
    [deliveries, futureExpenses, transactions, sendAtomicMutation]
  );

  // Categories
  const addCustomCategory = useCallback(
    async (
      name: string,
      type: TransactionType,
      style?: { icon?: string; color?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: 'Category name is required.' };
      if (categories.some((c) => c.type === type && c.name.toLowerCase() === trimmed.toLowerCase())) {
        return { ok: false, error: 'This category already exists.' };
      }
      const now = new Date().toISOString();
      const cat: CategoryRecord = {
        id: generateId('cat'),
        name: trimmed,
        type,
        isDefault: false,
        icon: style?.icon || 'tag',
        color: style?.color || '#0F766E',
        archived: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setCategories((prev) => [...prev, cat]);
      try {
        await sendAtomicMutation([{ kind: 'category', action: 'upsert', recordId: cat.id, payload: cat }]);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to save category.' };
      }
    },
    [categories, sendAtomicMutation]
  );

  const updateCategory = useCallback(
    async (
      id: string,
      patch: Partial<Pick<CategoryRecord, 'name' | 'icon' | 'color' | 'archived'>>
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = categories.find((c) => c.id === id);
      if (!target) return { ok: false, error: 'Category not found.' };
      const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
      if (!nextName) return { ok: false, error: 'Category name is required.' };
      if (categories.some((c) => c.id !== id && c.type === target.type && c.name.toLowerCase() === nextName.toLowerCase())) {
        return { ok: false, error: 'Another category with this name already exists.' };
      }
      const nextCat: CategoryRecord = {
        ...target,
        ...patch,
        name: nextName,
        updatedAt: new Date().toISOString(),
      };
      setCategories((prev) => prev.map((c) => (c.id === id ? nextCat : c)));
      try {
        await sendAtomicMutation([
          { kind: 'category', action: 'upsert', recordId: id, payload: nextCat, expectedVersion: target.version },
        ]);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to update category.' };
      }
    },
    [categories, sendAtomicMutation]
  );

  const deleteCustomCategory = useCallback(
    async (id: string) => {
      const target = categories.find((c) => c.id === id);
      if (!target || target.isDefault) return;
      setCategories((prev) => prev.filter((c) => c.id !== id));
      await sendAtomicMutation([
        { kind: 'category', action: 'delete', recordId: id, payload: target, expectedVersion: target.version },
      ]);
    },
    [categories, sendAtomicMutation]
  );

  // Accounts, Transfers & Balance Adjustments
  const addAccount = useCallback(
    async (input: {
      id?: string;
      name: string;
      kind: FinancialAccountKind;
      institutionKey?: InstitutionKey;
      balanceCentavos: number;
      iconKey?: string;
      color?: string;
      customImageDataUrl?: string;
      customImageUrl?: string;
      customImageStoragePath?: string;
    }) => {
      const now = new Date().toISOString();
      const acc: FinancialAccountRecord = {
        id: input.id || generateId('acc'),
        name: input.name.trim(),
        kind: input.kind,
        institutionKey: input.institutionKey || 'custom',
        balanceCentavos: input.balanceCentavos,
        iconKey: input.iconKey || 'wallet',
        color: input.color || '#0F766E',
        customImageDataUrl: input.customImageDataUrl,
        customImageUrl: input.customImageUrl,
        customImageStoragePath: input.customImageStoragePath,
        archived: false,
        sortOrder: accounts.length + 10,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setAccounts((prev) => [...prev, acc]);
      await sendAtomicMutation([{ kind: 'account', action: 'upsert', recordId: acc.id, payload: acc }]);
      return acc;
    },
    [accounts.length, sendAtomicMutation]
  );

  const updateAccount = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          FinancialAccountRecord,
          | 'name'
          | 'kind'
          | 'institutionKey'
          | 'iconKey'
          | 'color'
          | 'customImageDataUrl'
          | 'customImageUrl'
          | 'customImageStoragePath'
          | 'archived'
        >
      >
    ) => {
      const existing = accounts.find((a) => a.id === id);
      if (!existing) return;
      const oldStoragePath = existing.customImageStoragePath;
      const nextStoragePath =
        'customImageStoragePath' in patch ? patch.customImageStoragePath : existing.customImageStoragePath;

      const nextAcc: FinancialAccountRecord = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        updatedAt: new Date().toISOString(),
      };
      setAccounts((prev) => prev.map((a) => (a.id === id ? nextAcc : a)));
      await sendAtomicMutation([
        { kind: 'account', action: 'upsert', recordId: id, payload: nextAcc, expectedVersion: existing.version },
      ]);

      if (oldStoragePath && oldStoragePath !== nextStoragePath) {
        deleteStorageObjectByPath(oldStoragePath).catch(() => {});
      }
    },
    [accounts, sendAtomicMutation]
  );

  const adjustAccountBalance = useCallback(
    async (input: { accountId: string; newBalanceCentavos: number; date: string; reason: string }) => {
      const acc = accounts.find((a) => a.id === input.accountId);
      if (!acc) return;
      const now = new Date().toISOString();
      const adj: BalanceAdjustmentRecord = {
        id: generateId('adj'),
        accountId: input.accountId,
        previousBalanceCentavos: acc.balanceCentavos,
        newBalanceCentavos: input.newBalanceCentavos,
        deltaCentavos: input.newBalanceCentavos - acc.balanceCentavos,
        date: input.date,
        reason: input.reason.trim() || 'Manual balance reconciliation',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setAdjustments((prev) => [adj, ...prev]);
      setAccounts((prev) =>
        prev.map((a) => (a.id === input.accountId ? { ...a, balanceCentavos: input.newBalanceCentavos } : a))
      );
      await sendAtomicMutation([{ kind: 'adjustment', action: 'upsert', recordId: adj.id, payload: adj }]);
    },
    [accounts, sendAtomicMutation]
  );

  const addTransfer = useCallback(
    async (input: {
      id?: string;
      fromAccountId: string;
      toAccountId: string;
      amountCentavos: number;
      date: string;
      notes: string;
      attachmentDataUrl?: string;
      attachmentUrl?: string;
      attachmentStoragePath?: string;
    }) => {
      const now = new Date().toISOString();
      const tr: FundTransferRecord = {
        id: input.id || generateId('trf'),
        fromAccountId: input.fromAccountId,
        toAccountId: input.toAccountId,
        amountCentavos: input.amountCentavos,
        date: input.date,
        notes: input.notes.trim(),
        attachmentDataUrl: input.attachmentDataUrl,
        attachmentUrl: input.attachmentUrl,
        attachmentStoragePath: input.attachmentStoragePath,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setTransfers((prev) => [tr, ...prev]);
      await sendAtomicMutation([{ kind: 'transfer', action: 'upsert', recordId: tr.id, payload: tr }]);
    },
    [sendAtomicMutation]
  );

  const deleteTransfer = useCallback(
    async (id: string) => {
      const existing = transfers.find((t) => t.id === id);
      if (!existing) return;
      setTransfers((prev) => prev.filter((t) => t.id !== id));
      await sendAtomicMutation([
        { kind: 'transfer', action: 'delete', recordId: id, payload: existing, expectedVersion: existing.version },
      ]);
      if (existing.attachmentStoragePath) {
        deleteStorageObjectByPath(existing.attachmentStoragePath).catch(() => {});
      }
    },
    [transfers, sendAtomicMutation]
  );

  // Liabilities & Repayments
  const addLiability = useCallback(
    async (input: {
      name: string;
      kind: LiabilityKind;
      institutionKey?: InstitutionKey;
      creditLimitCentavos?: number | null;
      originalPrincipalCentavos: number;
      depositAccountId?: string;
      proceedsDate?: string;
      dueDate?: string;
      installmentSummary?: string;
      notes: string;
    }) => {
      const now = new Date().toISOString();
      const liab: LiabilityAccountRecord = {
        id: generateId(input.kind === 'loan' ? 'loan' : 'liab'),
        name: input.name.trim(),
        kind: input.kind,
        institutionKey: input.institutionKey || (input.kind === 'loan' ? 'loan' : 'custom'),
        creditLimitCentavos: input.creditLimitCentavos ?? null,
        originalPrincipalCentavos: input.originalPrincipalCentavos,
        outstandingCentavos: input.originalPrincipalCentavos,
        repaidCentavos: 0,
        dueDate: input.dueDate || undefined,
        installmentSummary: input.installmentSummary?.trim() || undefined,
        depositAccountId: input.depositAccountId,
        notes: input.notes.trim(),
        archived: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setLiabilities((prev) => [...prev, liab]);
      await sendAtomicMutation([
        {
          kind: 'liability',
          action: 'upsert',
          recordId: liab.id,
          payload: { ...liab, proceedsDate: input.proceedsDate || todayIso },
        },
      ]);
      return liab;
    },
    [todayIso, sendAtomicMutation]
  );

  const updateLiability = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          LiabilityAccountRecord,
          'name' | 'creditLimitCentavos' | 'dueDate' | 'installmentSummary' | 'notes' | 'archived'
        >
      >
    ) => {
      const existing = liabilities.find((l) => l.id === id);
      if (!existing) return;
      const next: LiabilityAccountRecord = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        updatedAt: new Date().toISOString(),
      };
      setLiabilities((prev) => prev.map((l) => (l.id === id ? next : l)));
      await sendAtomicMutation([
        { kind: 'liability', action: 'upsert', recordId: id, payload: next, expectedVersion: existing.version },
      ]);
    },
    [liabilities, sendAtomicMutation]
  );

  const deleteLiability = useCallback(
    async (id: string) => {
      const existing = liabilities.find((l) => l.id === id);
      if (!existing) return;
      setLiabilities((prev) => prev.filter((l) => l.id !== id));
      await sendAtomicMutation([
        { kind: 'liability', action: 'delete', recordId: id, payload: existing, expectedVersion: existing.version },
      ]);
    },
    [liabilities, sendAtomicMutation]
  );

  const recordRepayment = useCallback(
    async (input: {
      liabilityId: string;
      sourceAccountId: string;
      principalCentavos: number;
      interestFeeCentavos: number;
      date: string;
      referenceNumber?: string;
      notes: string;
    }) => {
      const now = new Date().toISOString();
      const rep: RepaymentRecord = {
        id: generateId('rep'),
        liabilityId: input.liabilityId,
        sourceAccountId: input.sourceAccountId,
        principalCentavos: input.principalCentavos,
        interestFeeCentavos: input.interestFeeCentavos,
        totalCentavos: input.principalCentavos + input.interestFeeCentavos,
        date: input.date,
        referenceNumber: input.referenceNumber?.trim() || undefined,
        notes: input.notes.trim(),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setRepayments((prev) => [rep, ...prev]);
      await sendAtomicMutation([{ kind: 'repayment', action: 'upsert', recordId: rep.id, payload: rep }]);
      return rep;
    },
    [sendAtomicMutation]
  );

  const updateRepayment = useCallback(
    async (
      id: string,
      patch: {
        liabilityId: string;
        sourceAccountId: string;
        principalCentavos: number;
        interestFeeCentavos: number;
        date: string;
        referenceNumber?: string;
        notes: string;
      }
    ) => {
      const existing = repayments.find((r) => r.id === id);
      if (!existing) return;
      const next: RepaymentRecord = {
        ...existing,
        ...patch,
        totalCentavos: patch.principalCentavos + patch.interestFeeCentavos,
        referenceNumber: patch.referenceNumber?.trim() || undefined,
        notes: patch.notes.trim(),
        updatedAt: new Date().toISOString(),
      };
      setRepayments((prev) => prev.map((r) => (r.id === id ? next : r)));
      await sendAtomicMutation([
        { kind: 'repayment', action: 'upsert', recordId: id, payload: next, expectedVersion: existing.version },
      ]);
    },
    [repayments, sendAtomicMutation]
  );

  const deleteRepayment = useCallback(
    async (id: string) => {
      const existing = repayments.find((r) => r.id === id);
      if (!existing) return;
      setRepayments((prev) => prev.filter((r) => r.id !== id));
      await sendAtomicMutation([
        { kind: 'repayment', action: 'delete', recordId: id, payload: existing, expectedVersion: existing.version },
      ]);
    },
    [repayments, sendAtomicMutation]
  );

  // Shopping Platforms
  const addPlatform = useCallback(
    async (name: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: 'Platform name is required.' };
      if (platforms.some((p) => p.name.toLowerCase() === trimmed.toLowerCase())) {
        return { ok: false, error: 'This platform already exists.' };
      }
      const now = new Date().toISOString();
      const plat: ShoppingPlatformRecord = {
        id: generateId('plat'),
        name: trimmed,
        institutionKey: 'custom',
        isDefault: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      setPlatforms((prev) => [...prev, plat]);
      try {
        await sendAtomicMutation([{ kind: 'platform', action: 'upsert', recordId: plat.id, payload: plat }]);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to save platform.' };
      }
    },
    [platforms, sendAtomicMutation]
  );

  const deletePlatform = useCallback(
    async (id: string) => {
      const target = platforms.find((p) => p.id === id);
      if (!target || target.isDefault) return;
      setPlatforms((prev) => prev.filter((p) => p.id !== id));
      await sendAtomicMutation([
        { kind: 'platform', action: 'delete', recordId: id, payload: target, expectedVersion: target.version },
      ]);
    },
    [platforms, sendAtomicMutation]
  );

  // Preferences
  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      const next: TrackerPreferences = { ...preferences, theme };
      setPreferences(next);
      saveThemeCache(theme);
      if (!activeUserIdRef.current) return;
      await sendAtomicMutation([
        {
          kind: 'preferences',
          action: 'upsert',
          recordId: 'preferences',
          payload: next,
          expectedVersion: preferences.version,
        },
      ]);
    },
    [preferences, sendAtomicMutation]
  );

  const toggleTheme = useCallback(async () => {
    await setTheme(preferences.theme === 'dark' || preferences.theme === 'black' ? 'light' : 'dark');
  }, [preferences.theme, setTheme]);

  const setMonthlyBudget = useCallback(
    async (budgetCentavos: number | null) => {
      const next: TrackerPreferences = { ...preferences, monthlyBudgetCentavos: budgetCentavos };
      setPreferences(next);
      await sendAtomicMutation([
        {
          kind: 'preferences',
          action: 'upsert',
          recordId: 'preferences',
          payload: next,
          expectedVersion: preferences.version,
        },
      ]);
    },
    [preferences, sendAtomicMutation]
  );

  const hideAmounts = Boolean(preferences.hideAmounts);
  const toggleHideAmounts = useCallback(async () => {
    const next: TrackerPreferences = { ...preferences, hideAmounts: !preferences.hideAmounts };
    setPreferences(next);
    await sendAtomicMutation([
      {
        kind: 'preferences',
        action: 'upsert',
        recordId: 'preferences',
        payload: next,
        expectedVersion: preferences.version,
      },
    ]);
  }, [preferences, sendAtomicMutation]);

  const sidebarCollapsed = Boolean(preferences.sidebarCollapsed);
  const setSidebarCollapsed = useCallback(
    async (collapsed: boolean) => {
      const next: TrackerPreferences = { ...preferences, sidebarCollapsed: collapsed };
      setPreferences(next);
      await sendAtomicMutation([
        {
          kind: 'preferences',
          action: 'upsert',
          recordId: 'preferences',
          payload: next,
          expectedVersion: preferences.version,
        },
      ]);
    },
    [preferences, sendAtomicMutation]
  );

  const dashboardWidgets =
    preferences.dashboardWidgets && preferences.dashboardWidgets.length > 0
      ? preferences.dashboardWidgets
      : DEFAULT_DASHBOARD_WIDGETS;

  const updateDashboardWidgets = useCallback(
    async (widgets: DashboardWidgetId[]) => {
      const next: TrackerPreferences = { ...preferences, dashboardWidgets: widgets };
      setPreferences(next);
      await sendAtomicMutation([
        {
          kind: 'preferences',
          action: 'upsert',
          recordId: 'preferences',
          payload: next,
          expectedVersion: preferences.version,
        },
      ]);
    },
    [preferences, sendAtomicMutation]
  );

  const resetDashboardWidgets = useCallback(async () => {
    await updateDashboardWidgets(DEFAULT_DASHBOARD_WIDGETS);
  }, [updateDashboardWidgets]);

  const notificationsEnabled = Boolean(preferences.notificationsEnabled);
  const setNotificationsEnabled = useCallback(
    async (enabled: boolean) => {
      const next: TrackerPreferences = { ...preferences, notificationsEnabled: enabled };
      setPreferences(next);
      await sendAtomicMutation([
        {
          kind: 'preferences',
          action: 'upsert',
          recordId: 'preferences',
          payload: next,
          expectedVersion: preferences.version,
        },
      ]);
    },
    [preferences, sendAtomicMutation]
  );

  const retryPendingSync = useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return false;
    return flushPendingOpsForActiveUser(uid, sessionGenerationRef.current);
  }, [flushPendingOpsForActiveUser]);

  const discardPendingSyncAndReload = useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    await clearPendingOpsForUser(uid);
    setPendingOps([]);
    setConflicts([]);
    await reloadFromCloud();
  }, [reloadFromCloud]);

  const resolveConflict = useCallback(
    async (conflictId: string, strategy: 'keep_server' | 'overwrite_server' | 'save_copy') => {
      const item = conflicts.find((c) => c.id === conflictId);
      if (!item) return;

      if (strategy === 'keep_server') {
        setConflicts((prev) => prev.filter((c) => c.id !== conflictId));
        await reloadFromCloud();
        return;
      }

      if (strategy === 'overwrite_server') {
        const latestVersion =
          item.serverRecord && typeof item.serverRecord.version === 'number'
            ? item.serverRecord.version
            : undefined;
        await sendAtomicMutation([
          {
            kind: item.kind,
            action: item.action,
            recordId: item.recordId,
            payload: item.clientDraft,
            expectedVersion: item.serverDeleted ? undefined : latestVersion,
          },
        ]);
        setConflicts((prev) => prev.filter((c) => c.id !== conflictId));
        await reloadFromCloud();
        return;
      }

      if (strategy === 'save_copy') {
        const prefix =
          item.kind === 'futureExpense'
            ? 'fexp'
            : item.kind === 'delivery'
              ? 'del'
              : item.clientDraft.type === 'income'
                ? 'inc'
                : 'exp';
        const newId = generateId(prefix);
        const now = new Date().toISOString();
        const copyPayload = {
          ...item.clientDraft,
          id: newId,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
        await sendAtomicMutation([
          {
            kind: item.kind,
            action: 'upsert',
            recordId: newId,
            payload: copyPayload,
          },
        ]);
        setConflicts((prev) => prev.filter((c) => c.id !== conflictId));
        await reloadFromCloud();
      }
    },
    [conflicts, reloadFromCloud, sendAtomicMutation]
  );

  const expenseCategories = useMemo(() => categories.filter((c) => c.type === 'expense'), [categories]);
  const incomeCategories = useMemo(() => categories.filter((c) => c.type === 'income'), [categories]);
  const activeExpenseCategories = useMemo(
    () => expenseCategories.filter((c) => !c.archived),
    [expenseCategories]
  );
  const activeIncomeCategories = useMemo(
    () => incomeCategories.filter((c) => !c.archived),
    [incomeCategories]
  );
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  const activeLiabilities = useMemo(() => liabilities.filter((l) => !l.archived), [liabilities]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      isLoading,
      syncStatus,
      syncError,
      lastSyncedAt,
      pendingCount: pendingOps.length,
      conflicts,
      legacyLocalData,
      refreshLegacyLocalData,
      todayIso,
      transactions,
      deliveries,
      futureExpenses,
      categories,
      accounts,
      activeAccounts,
      liabilities,
      activeLiabilities,
      transfers,
      adjustments,
      repayments,
      platforms,
      preferences,
      expenseCategories,
      incomeCategories,
      activeExpenseCategories,
      activeIncomeCategories,
      calcMode,
      setCalcMode,
      registerAmountTarget,
      unregisterAmountTarget,
      focusAmountTarget,
      applyCalculatorResultToTarget,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addFutureExpense,
      updateFutureExpense,
      markFutureExpenseAsPaid,
      markFutureExpenseAsUnpaid,
      cancelFutureExpense,
      reopenFutureExpense,
      deleteFutureExpense,
      addDelivery,
      updateDelivery,
      updateDeliveryStatus,
      recordOrderAsExpense,
      deleteDelivery,
      addCustomCategory,
      updateCategory,
      deleteCustomCategory,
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
      addPlatform,
      deletePlatform,
      toggleTheme,
      setTheme,
      setMonthlyBudget,
      hideAmounts,
      toggleHideAmounts,
      sidebarCollapsed,
      setSidebarCollapsed,
      dashboardWidgets,
      updateDashboardWidgets,
      resetDashboardWidgets,
      notificationsEnabled,
      setNotificationsEnabled,
      retryPendingSync,
      discardPendingSyncAndReload,
      resolveConflict,
      reloadFromCloud,
    }),
    [
      isLoading,
      syncStatus,
      syncError,
      lastSyncedAt,
      pendingOps.length,
      conflicts,
      legacyLocalData,
      refreshLegacyLocalData,
      todayIso,
      transactions,
      deliveries,
      futureExpenses,
      categories,
      accounts,
      activeAccounts,
      liabilities,
      activeLiabilities,
      transfers,
      adjustments,
      repayments,
      platforms,
      preferences,
      expenseCategories,
      incomeCategories,
      activeExpenseCategories,
      activeIncomeCategories,
      calcMode,
      setCalcMode,
      registerAmountTarget,
      unregisterAmountTarget,
      focusAmountTarget,
      applyCalculatorResultToTarget,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addFutureExpense,
      updateFutureExpense,
      markFutureExpenseAsPaid,
      markFutureExpenseAsUnpaid,
      cancelFutureExpense,
      reopenFutureExpense,
      deleteFutureExpense,
      addDelivery,
      updateDelivery,
      updateDeliveryStatus,
      recordOrderAsExpense,
      deleteDelivery,
      addCustomCategory,
      updateCategory,
      deleteCustomCategory,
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
      addPlatform,
      deletePlatform,
      toggleTheme,
      setTheme,
      setMonthlyBudget,
      hideAmounts,
      toggleHideAmounts,
      sidebarCollapsed,
      setSidebarCollapsed,
      dashboardWidgets,
      updateDashboardWidgets,
      resetDashboardWidgets,
      notificationsEnabled,
      setNotificationsEnabled,
      retryPendingSync,
      discardPendingSyncAndReload,
      resolveConflict,
      reloadFromCloud,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
