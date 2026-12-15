import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
  normalizeLedgerSnapshot,
} from '../lib/financeMath';
import {
  applyLedgerOperations,
  createEmptyLedgerSnapshot,
  type ReconcileOpInput,
} from '../lib/ledgerReconciler';
import { detectAmbiguousMigrationMatches, verifyRelationshipIntegrity } from '../lib/conflictAndMigration';
import type {
  BalanceAdjustmentRecord,
  CategoryRecord,
  DeliveryRecord,
  FinancialAccountRecord,
  FundTransferRecord,
  FutureExpenseRecord,
  LedgerSnapshot,
  LegacyLocalBundle,
  LiabilityAccountRecord,
  MigrationVerificationReport,
  RecordKind,
  RepaymentRecord,
  ShoppingPlatformRecord,
  TrackerPreferences,
  TransactionRecord,
  UserProfile,
} from '../types/finance';

const SUBCOLLECTIONS = [
  'accounts',
  'liabilities',
  'transactions',
  'futureExpenses',
  'deliveries',
  'categories',
  'transfers',
  'adjustments',
  'repayments',
  'platforms',
] as const;

type SubcollectionName = (typeof SUBCOLLECTIONS)[number];

const KIND_TO_SUBCOLLECTION: Partial<Record<RecordKind, SubcollectionName>> = {
  account: 'accounts',
  liability: 'liabilities',
  transaction: 'transactions',
  futureExpense: 'futureExpenses',
  delivery: 'deliveries',
  category: 'categories',
  transfer: 'transfers',
  adjustment: 'adjustments',
  repayment: 'repayments',
  platform: 'platforms',
};

const QUERY_LIMIT = 500;

function toIsoString(val: unknown, fallback: string): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return fallback;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) out[key] = val;
  }
  return out;
}

function docToClientRecord<T>(data: DocumentData): T {
  const now = new Date().toISOString();
  const copy: Record<string, unknown> = { ...data };
  if ('createdAt' in copy) copy.createdAt = toIsoString(copy.createdAt, now);
  if ('updatedAt' in copy) copy.updatedAt = toIsoString(copy.updatedAt, now);
  delete copy.userId;
  return copy as T;
}

function buildUserProfileFromFirebaseUser(firebaseUser: FirebaseUser, now = new Date().toISOString()): UserProfile {
  const rawName =
    firebaseUser.displayName?.trim() ||
    firebaseUser.email?.split('@')[0]?.trim() ||
    'KwartaKo User';
  const safeName = rawName.slice(0, 60) || 'KwartaKo User';
  const emailHandle = (firebaseUser.email?.split('@')[0] || safeName)
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, 40) || 'kwartako_user';

  return {
    id: firebaseUser.uid,
    username: emailHandle,
    usernameNormalized: emailHandle.toLowerCase(),
    trackerOwnerName: safeName,
    createdAt: now,
    updatedAt: now,
  };
}

function toFirestorePayload(params: {
  kind: RecordKind;
  uid: string;
  record: Record<string, unknown>;
  existingCreatedAt?: unknown;
}): Record<string, unknown> {
  const { kind, uid, record, existingCreatedAt } = params;
  const base = stripUndefined({ ...record });

  if (kind === 'profile') {
    const out: Record<string, unknown> = {
      id: uid,
      trackerOwnerName: String(base.trackerOwnerName || 'KwartaKo User').slice(0, 80),
      serverSeq: typeof base.serverSeq === 'number' ? base.serverSeq : 1,
      updatedAt: serverTimestamp(),
      createdAt: existingCreatedAt ?? serverTimestamp(),
    };
    if (typeof base.username === 'string' && base.username) {
      out.username = base.username.slice(0, 80);
    }
    if (typeof base.usernameNormalized === 'string' && base.usernameNormalized) {
      out.usernameNormalized = base.usernameNormalized.slice(0, 80);
    }
    return out;
  }

  if (kind === 'preferences') {
    const out: Record<string, unknown> = {
      userId: uid,
      theme: base.theme === 'dark' || base.theme === 'black' ? base.theme : 'light',
      monthlyBudgetCentavos:
        typeof base.monthlyBudgetCentavos === 'number' && base.monthlyBudgetCentavos > 0
          ? base.monthlyBudgetCentavos
          : null,
      hideAmounts: Boolean(base.hideAmounts),
      sidebarCollapsed: Boolean(base.sidebarCollapsed),
      notificationsEnabled: Boolean(base.notificationsEnabled),
      version: typeof base.version === 'number' ? base.version : 1,
      updatedAt: serverTimestamp(),
      createdAt: existingCreatedAt ?? serverTimestamp(),
    };
    if (Array.isArray(base.dashboardWidgets)) {
      out.dashboardWidgets = base.dashboardWidgets.map(String).slice(0, 15);
    }
    return out;
  }

  return stripUndefined({
    ...base,
    userId: uid,
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function ensureUserWorkspace(firebaseUser: FirebaseUser): Promise<UserProfile> {
  const uid = firebaseUser.uid;
  const userRef = doc(db, 'users', uid);

  let userSnap;
  try {
    userSnap = await getDocFromServer(userRef);
  } catch {
    userSnap = await getDoc(userRef);
  }

  if (userSnap.exists()) {
    return docToClientRecord<UserProfile>(userSnap.data());
  }

  const now = new Date().toISOString();
  const profile = buildUserProfileFromFirebaseUser(firebaseUser, now);
  const initialSnapshot = createEmptyLedgerSnapshot(profile, now);

  const batch = writeBatch(db);
  batch.set(
    userRef,
    toFirestorePayload({
      kind: 'profile',
      uid,
      record: { ...profile, serverSeq: 1 },
    })
  );

  batch.set(
    doc(db, 'users', uid, 'preferences', 'main'),
    toFirestorePayload({
      kind: 'preferences',
      uid,
      record: initialSnapshot.preferences as unknown as Record<string, unknown>,
    })
  );

  for (const acc of initialSnapshot.accounts) {
    batch.set(
      doc(db, 'users', uid, 'accounts', acc.id),
      toFirestorePayload({
        kind: 'account',
        uid,
        record: acc as unknown as Record<string, unknown>,
      })
    );
  }

  for (const liab of initialSnapshot.liabilities) {
    batch.set(
      doc(db, 'users', uid, 'liabilities', liab.id),
      toFirestorePayload({
        kind: 'liability',
        uid,
        record: liab as unknown as Record<string, unknown>,
      })
    );
  }

  for (const cat of initialSnapshot.categories) {
    batch.set(
      doc(db, 'users', uid, 'categories', cat.id),
      toFirestorePayload({
        kind: 'category',
        uid,
        record: cat as unknown as Record<string, unknown>,
      })
    );
  }

  for (const plat of initialSnapshot.platforms) {
    batch.set(
      doc(db, 'users', uid, 'platforms', plat.id),
      toFirestorePayload({
        kind: 'platform',
        uid,
        record: plat as unknown as Record<string, unknown>,
      })
    );
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    throw err;
  }

  return profile;
}

export async function updateOwnerNameInFirestore(
  uid: string,
  trackerOwnerName: string
): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  const trimmed = trackerOwnerName.trim().slice(0, 80);

  return runTransaction(db, async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists()) {
      throw new Error('Workspace profile not found.');
    }
    const existing = userSnap.data();
    const nextSeq = (typeof existing.serverSeq === 'number' ? existing.serverSeq : 0) + 1;
    tx.update(userRef, {
      trackerOwnerName: trimmed,
      serverSeq: nextSeq,
      updatedAt: serverTimestamp(),
    });
    const client = docToClientRecord<UserProfile>(existing);
    return {
      ...client,
      trackerOwnerName: trimmed,
      updatedAt: new Date().toISOString(),
    };
  });
}

export async function fetchFirestoreLedgerSnapshot(
  uid: string,
  fallbackUser?: UserProfile
): Promise<LedgerSnapshot> {
  const userRef = doc(db, 'users', uid);
  const prefRef = doc(db, 'users', uid, 'preferences', 'main');

  try {
    const [
      userSnap,
      prefSnap,
      accSnap,
      liabSnap,
      txSnap,
      feSnap,
      delSnap,
      catSnap,
      trfSnap,
      adjSnap,
      repSnap,
      platSnap,
    ] = await Promise.all([
      getDoc(userRef),
      getDoc(prefRef),
      getDocs(query(collection(db, 'users', uid, 'accounts'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'liabilities'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'transactions'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'futureExpenses'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'deliveries'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'categories'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'transfers'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'adjustments'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'repayments'), limit(QUERY_LIMIT))),
      getDocs(query(collection(db, 'users', uid, 'platforms'), limit(QUERY_LIMIT))),
    ]);

    const userData = userSnap.exists() ? userSnap.data() : null;
    const user: UserProfile = userData
      ? docToClientRecord<UserProfile>(userData)
      : fallbackUser || {
          id: uid,
          username: 'KwartaKo User',
          usernameNormalized: 'kwartako_user',
          trackerOwnerName: 'KwartaKo User',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    const prefData = prefSnap.exists() ? docToClientRecord<TrackerPreferences>(prefSnap.data()) : undefined;
    const now = new Date().toISOString();

    const accounts = accSnap.docs.map((d) => docToClientRecord<FinancialAccountRecord>(d.data()));
    const liabilities = liabSnap.docs.map((d) => docToClientRecord<LiabilityAccountRecord>(d.data()));
    const categories = catSnap.docs.map((d) => docToClientRecord<CategoryRecord>(d.data()));
    const platforms = platSnap.docs.map((d) => docToClientRecord<ShoppingPlatformRecord>(d.data()));

    accounts.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));

    const transactions = txSnap.docs
      .map((d) => docToClientRecord<TransactionRecord>(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    const futureExpenses = feSnap.docs
      .map((d) => docToClientRecord<FutureExpenseRecord>(d.data()))
      .sort((a, b) => a.expectedPaymentDate.localeCompare(b.expectedPaymentDate));

    const deliveries = delSnap.docs
      .map((d) => docToClientRecord<DeliveryRecord>(d.data()))
      .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate));

    const transfers = trfSnap.docs
      .map((d) => docToClientRecord<FundTransferRecord>(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    const adjustments = adjSnap.docs
      .map((d) => docToClientRecord<BalanceAdjustmentRecord>(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    const repayments = repSnap.docs
      .map((d) => docToClientRecord<RepaymentRecord>(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

    return normalizeLedgerSnapshot(
      {
        user,
        transactions,
        futureExpenses,
        deliveries,
        categories: categories.length > 0 ? categories : buildDefaultCategories(),
        accounts: accounts.length > 0 ? accounts : buildDefaultAccounts(now),
        liabilities: liabilities.length > 0 ? liabilities : buildDefaultLiabilities(now),
        transfers,
        adjustments,
        repayments,
        platforms: platforms.length > 0 ? platforms : buildDefaultPlatforms(now),
        preferences: prefData ?? {
          theme: 'light',
          monthlyBudgetCentavos: null,
          version: 1,
          updatedAt: now,
        },
        serverSeq: typeof userData?.serverSeq === 'number' ? userData.serverSeq : 1,
      },
      user
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    throw err;
  }
}

export function subscribeFirestoreLedger(params: {
  uid: string;
  fallbackUser: UserProfile;
  onUpdate: (snapshot: LedgerSnapshot) => void;
  onError: (error: Error) => void;
}): Unsubscribe {
  const { uid, fallbackUser, onUpdate, onError } = params;
  const unsubs: Unsubscribe[] = [];

  let userData: DocumentData | null = null;
  let prefData: TrackerPreferences | undefined;
  const collectionsState: Record<SubcollectionName, unknown[]> = {
    accounts: [],
    liabilities: [],
    transactions: [],
    futureExpenses: [],
    deliveries: [],
    categories: [],
    transfers: [],
    adjustments: [],
    repayments: [],
    platforms: [],
  };

  const readyKeys = new Set<string>();
  const totalExpected = SUBCOLLECTIONS.length + 2;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const scheduleEmit = () => {
    if (disposed || readyKeys.size < totalExpected) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (disposed) return;
      const now = new Date().toISOString();
      const user: UserProfile = userData
        ? docToClientRecord<UserProfile>(userData)
        : fallbackUser;

      const accounts = [...(collectionsState.accounts as FinancialAccountRecord[])].sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)
      );
      const transactions = [...(collectionsState.transactions as TransactionRecord[])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
      const futureExpenses = [...(collectionsState.futureExpenses as FutureExpenseRecord[])].sort(
        (a, b) => a.expectedPaymentDate.localeCompare(b.expectedPaymentDate)
      );
      const deliveries = [...(collectionsState.deliveries as DeliveryRecord[])].sort(
        (a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate)
      );
      const transfers = [...(collectionsState.transfers as FundTransferRecord[])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
      const adjustments = [...(collectionsState.adjustments as BalanceAdjustmentRecord[])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
      const repayments = [...(collectionsState.repayments as RepaymentRecord[])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );

      const snapshot = normalizeLedgerSnapshot(
        {
          user,
          transactions,
          futureExpenses,
          deliveries,
          categories:
            collectionsState.categories.length > 0
              ? collectionsState.categories
              : buildDefaultCategories(),
          accounts:
            accounts.length > 0 ? accounts : buildDefaultAccounts(now),
          liabilities:
            collectionsState.liabilities.length > 0
              ? collectionsState.liabilities
              : buildDefaultLiabilities(now),
          transfers,
          adjustments,
          repayments,
          platforms:
            collectionsState.platforms.length > 0
              ? collectionsState.platforms
              : buildDefaultPlatforms(now),
          preferences: prefData ?? {
            theme: 'light',
            monthlyBudgetCentavos: null,
            version: 1,
            updatedAt: now,
          },
          serverSeq: typeof userData?.serverSeq === 'number' ? userData.serverSeq : 1,
        },
        user
      );

      onUpdate(snapshot);
    }, 90);
  };

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        userData = snap.exists() ? snap.data() : null;
        readyKeys.add('user');
        scheduleEmit();
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        onError(err);
      }
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid, 'preferences', 'main'),
      (snap) => {
        prefData = snap.exists() ? docToClientRecord<TrackerPreferences>(snap.data()) : undefined;
        readyKeys.add('preferences');
        scheduleEmit();
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${uid}/preferences/main`);
        onError(err);
      }
    )
  );

  for (const subcol of SUBCOLLECTIONS) {
    const q = query(collection(db, 'users', uid, subcol), limit(QUERY_LIMIT));
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          collectionsState[subcol] = snap.docs.map((d) => docToClientRecord(d.data()));
          readyKeys.add(subcol);
          scheduleEmit();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `users/${uid}/${subcol}`);
          onError(err);
        }
      )
    );
  }

  return () => {
    disposed = true;
    if (debounceTimer) clearTimeout(debounceTimer);
    for (const unsub of unsubs) unsub();
  };
}

function getDocRefForKind(uid: string, kind: RecordKind, id: string): DocumentReference | null {
  if (kind === 'profile') return doc(db, 'users', uid);
  if (kind === 'preferences') return doc(db, 'users', uid, 'preferences', 'main');
  const subcol = KIND_TO_SUBCOLLECTION[kind];
  if (!subcol) return null;
  return doc(db, 'users', uid, subcol, id);
}

export async function commitLedgerOperationsToFirestore(params: {
  uid: string;
  currentSnapshot: LedgerSnapshot;
  operations: ReconcileOpInput[];
  skipVersionCheck?: boolean;
}): Promise<{ snapshot: LedgerSnapshot; serverSeq: number }> {
  const { uid, currentSnapshot, operations, skipVersionCheck } = params;
  if (operations.length === 0) {
    return { snapshot: currentSnapshot, serverSeq: currentSnapshot.serverSeq };
  }

  // Determine exact documents to read atomically inside Firestore transaction
  const targetRefs = new Map<string, { kind: RecordKind; id: string; ref: DocumentReference }>();
  const addRef = (kind: RecordKind, id: string) => {
    if (!id) return;
    const key = `${kind}:${id}`;
    if (targetRefs.has(key)) return;
    const ref = getDocRefForKind(uid, kind, id);
    if (ref) targetRefs.set(key, { kind, id, ref });
  };

  addRef('profile', uid);
  for (const acc of currentSnapshot.accounts) addRef('account', acc.id);
  for (const liab of currentSnapshot.liabilities) addRef('liability', liab.id);

  for (const op of operations) {
    addRef(op.kind, op.kind === 'preferences' ? 'main' : op.recordId);
    const payload = (op.payload ?? {}) as Record<string, unknown>;
    if (typeof payload.accountId === 'string' && payload.accountId) addRef('account', payload.accountId);
    if (typeof payload.fromAccountId === 'string' && payload.fromAccountId) addRef('account', payload.fromAccountId);
    if (typeof payload.toAccountId === 'string' && payload.toAccountId) addRef('account', payload.toAccountId);
    if (typeof payload.sourceAccountId === 'string' && payload.sourceAccountId) addRef('account', payload.sourceAccountId);
    if (typeof payload.depositAccountId === 'string' && payload.depositAccountId) addRef('account', payload.depositAccountId);
    if (typeof payload.liabilityId === 'string' && payload.liabilityId) addRef('liability', payload.liabilityId);
    if (op.kind === 'liability') addRef('transaction', `tx-loan-${op.recordId}`);
    if (op.kind === 'repayment') addRef('transaction', `tx-int-${op.recordId}`);
  }

  try {
    return await runTransaction(db, async (tx) => {
      const entries = Array.from(targetRefs.values());
      const snaps = await Promise.all(entries.map((entry) => tx.get(entry.ref)));

      const existingCreatedAtMap = new Map<string, unknown>();
      const freshByKind: Partial<Record<SubcollectionName, Map<string, unknown>>> = {};
      let freshUserDoc: DocumentData | null = null;
      let freshPrefDoc: TrackerPreferences | null = null;

      entries.forEach((entry, idx) => {
        const snap = snaps[idx];
        const key = `${entry.kind}:${entry.id}`;
        if (!snap.exists()) return;
        const raw = snap.data();
        existingCreatedAtMap.set(key, raw.createdAt);

        if (entry.kind === 'profile') {
          freshUserDoc = raw;
        } else if (entry.kind === 'preferences') {
          freshPrefDoc = docToClientRecord<TrackerPreferences>(raw);
        } else {
          const subcol = KIND_TO_SUBCOLLECTION[entry.kind];
          if (subcol) {
            if (!freshByKind[subcol]) freshByKind[subcol] = new Map();
            freshByKind[subcol]!.set(entry.id, docToClientRecord(raw));
          }
        }
      });

      // If an existing transaction/repayment/transfer on the server references an account/liability/linkedTx
      // not yet read, read them now before any writes begin.
      const extraRefs: { kind: RecordKind; id: string; ref: DocumentReference }[] = [];
      const queueExtra = (kind: RecordKind, id: unknown) => {
        if (typeof id !== 'string' || !id) return;
        const key = `${kind}:${id}`;
        if (targetRefs.has(key) || extraRefs.some((e) => `${e.kind}:${e.id}` === key)) return;
        const ref = getDocRefForKind(uid, kind, id);
        if (ref) extraRefs.push({ kind, id, ref });
      };

      for (const item of freshByKind.transactions?.values() ?? []) {
        const rec = item as TransactionRecord;
        queueExtra('account', rec.accountId);
        queueExtra('liability', rec.liabilityId);
      }
      for (const item of freshByKind.transfers?.values() ?? []) {
        const rec = item as FundTransferRecord;
        queueExtra('account', rec.fromAccountId);
        queueExtra('account', rec.toAccountId);
      }
      for (const item of freshByKind.repayments?.values() ?? []) {
        const rec = item as RepaymentRecord;
        queueExtra('account', rec.sourceAccountId);
        queueExtra('liability', rec.liabilityId);
        queueExtra('transaction', rec.linkedInterestTxId);
      }

      if (extraRefs.length > 0) {
        const extraSnaps = await Promise.all(extraRefs.map((e) => tx.get(e.ref)));
        extraRefs.forEach((entry, idx) => {
          const snap = extraSnaps[idx];
          if (!snap.exists()) return;
          const raw = snap.data();
          existingCreatedAtMap.set(`${entry.kind}:${entry.id}`, raw.createdAt);
          const subcol = KIND_TO_SUBCOLLECTION[entry.kind];
          if (subcol) {
            if (!freshByKind[subcol]) freshByKind[subcol] = new Map();
            freshByKind[subcol]!.set(entry.id, docToClientRecord(raw));
          }
        });
      }

      const mergeFresh = <T extends { id: string }>(
        localList: T[],
        subcol: SubcollectionName
      ): T[] => {
        const freshMap = freshByKind[subcol];
        if (!freshMap || freshMap.size === 0) return localList;
        const merged = localList.map((item) =>
          freshMap.has(item.id) ? (freshMap.get(item.id) as T) : item
        );
        for (const [id, rec] of freshMap.entries()) {
          if (!merged.some((m) => m.id === id)) merged.push(rec as T);
        }
        return merged;
      };

      // Also remove records from authoritative base if we explicitly checked their ref and it no longer exists on server
      const filterDeleted = <T extends { id: string }>(
        list: T[],
        kind: RecordKind
      ): T[] => {
        return list.filter((item) => {
          const key = `${kind}:${item.id}`;
          if (!targetRefs.has(key)) return true;
          return existingCreatedAtMap.has(key);
        });
      };

      const currentServerSeq =
        freshUserDoc && typeof (freshUserDoc as DocumentData).serverSeq === 'number'
          ? ((freshUserDoc as DocumentData).serverSeq as number)
          : currentSnapshot.serverSeq;

      const authoritativeBase: LedgerSnapshot = {
        ...currentSnapshot,
        user: freshUserDoc
          ? docToClientRecord<UserProfile>(freshUserDoc)
          : currentSnapshot.user,
        preferences: freshPrefDoc ?? currentSnapshot.preferences,
        accounts: filterDeleted(mergeFresh(currentSnapshot.accounts, 'accounts'), 'account'),
        liabilities: filterDeleted(mergeFresh(currentSnapshot.liabilities, 'liabilities'), 'liability'),
        transactions: filterDeleted(mergeFresh(currentSnapshot.transactions, 'transactions'), 'transaction'),
        futureExpenses: filterDeleted(mergeFresh(currentSnapshot.futureExpenses, 'futureExpenses'), 'futureExpense'),
        deliveries: filterDeleted(mergeFresh(currentSnapshot.deliveries, 'deliveries'), 'delivery'),
        categories: filterDeleted(mergeFresh(currentSnapshot.categories, 'categories'), 'category'),
        transfers: filterDeleted(mergeFresh(currentSnapshot.transfers, 'transfers'), 'transfer'),
        adjustments: filterDeleted(mergeFresh(currentSnapshot.adjustments, 'adjustments'), 'adjustment'),
        repayments: filterDeleted(mergeFresh(currentSnapshot.repayments, 'repayments'), 'repayment'),
        platforms: filterDeleted(mergeFresh(currentSnapshot.platforms, 'platforms'), 'platform'),
        serverSeq: currentServerSeq,
      };

      const reconciled = applyLedgerOperations(authoritativeBase, operations, {
        skipVersionCheck,
      });

      const userRef = doc(db, 'users', uid);
      const nextServerSeq = Math.max(currentServerSeq + 1, reconciled.snapshot.serverSeq);
      if (freshUserDoc) {
        tx.update(userRef, {
          serverSeq: nextServerSeq,
          updatedAt: serverTimestamp(),
        });
      }

      for (const upsert of reconciled.upserts) {
        const docId = upsert.kind === 'preferences' ? 'main' : upsert.id;
        const ref = getDocRefForKind(uid, upsert.kind, docId);
        if (!ref) continue;
        const key = `${upsert.kind}:${docId}`;
        const existingCreatedAt = existingCreatedAtMap.get(key);
        const firestoreDoc = toFirestorePayload({
          kind: upsert.kind,
          uid,
          record: upsert.record as Record<string, unknown>,
          existingCreatedAt,
        });
        tx.set(ref, firestoreDoc);
      }

      for (const del of reconciled.deletes) {
        const ref = getDocRefForKind(uid, del.kind, del.id);
        if (!ref) continue;
        const key = `${del.kind}:${del.id}`;
        if (existingCreatedAtMap.has(key)) {
          tx.delete(ref);
        }
      }

      return {
        snapshot: {
          ...reconciled.snapshot,
          serverSeq: nextServerSeq,
        },
        serverSeq: nextServerSeq,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    throw err;
  }
}

export function isOfflineOrTransientSyncError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code = (err as { code?: string } | null)?.code || '';
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('network')
  );
}

export function analyzeBundleAgainstFirestoreSnapshot(
  bundle: LegacyLocalBundle,
  snapshot: LedgerSnapshot
) {
  const existingTxIds = new Set(snapshot.transactions.map((t) => t.id));
  const existingFeIds = new Set(snapshot.futureExpenses.map((f) => f.id));
  const existingDelIds = new Set(snapshot.deliveries.map((d) => d.id));
  const existingCatKeys = new Set(
    snapshot.categories.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`)
  );

  const ambiguousMatches = detectAmbiguousMigrationMatches(bundle, {
    transactions: snapshot.transactions,
    futureExpenses: snapshot.futureExpenses,
    deliveries: snapshot.deliveries,
  });

  return {
    sourceCounts: {
      transactions: bundle.transactions.length,
      futureExpenses: bundle.futureExpenses.length,
      deliveries: bundle.deliveries.length,
      categories: bundle.categories.filter((c) => !c.isDefault).length,
    },
    alreadyInCloudById: {
      transactions: bundle.transactions.filter((t) => existingTxIds.has(t.id)).length,
      futureExpenses: bundle.futureExpenses.filter((f) => existingFeIds.has(f.id)).length,
      deliveries: bundle.deliveries.filter((d) => existingDelIds.has(d.id)).length,
      categories: bundle.categories.filter(
        (c) => !c.isDefault && existingCatKeys.has(`${c.type}:${c.name.trim().toLowerCase()}`)
      ).length,
    },
    ambiguousMatches,
    hasBudgetPreference: bundle.preferences.monthlyBudgetCentavos != null,
  };
}

export async function importBundleToFirestore(params: {
  uid: string;
  currentSnapshot: LedgerSnapshot;
  bundle: LegacyLocalBundle;
  batchId: string;
  skipAmbiguousKeys: string[];
  importBudgetPreference: boolean;
}): Promise<{ snapshot: LedgerSnapshot; report: MigrationVerificationReport }> {
  const { uid, currentSnapshot, bundle, batchId, skipAmbiguousKeys, importBudgetPreference } = params;
  const skipSet = new Set(skipAmbiguousKeys);

  const existingTxIds = new Set(currentSnapshot.transactions.map((t) => t.id));
  const existingFeIds = new Set(currentSnapshot.futureExpenses.map((f) => f.id));
  const existingDelIds = new Set(currentSnapshot.deliveries.map((d) => d.id));
  const existingCatKeys = new Set(
    currentSnapshot.categories.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`)
  );

  const ops: ReconcileOpInput[] = [];
  let skippedByIdCount = 0;
  let ambiguousSkippedCount = 0;
  const importedCounts = {
    transactions: 0,
    futureExpenses: 0,
    deliveries: 0,
    categories: 0,
  };

  for (const cat of bundle.categories) {
    if (cat.isDefault) continue;
    const key = `${cat.type}:${cat.name.trim().toLowerCase()}`;
    if (existingCatKeys.has(key)) {
      skippedByIdCount += 1;
      continue;
    }
    existingCatKeys.add(key);
    ops.push({
      kind: 'category',
      action: 'upsert',
      recordId: cat.id,
      payload: cat,
    });
    importedCounts.categories += 1;
  }

  for (const tx of bundle.transactions) {
    if (existingTxIds.has(tx.id)) {
      skippedByIdCount += 1;
      continue;
    }
    if (skipSet.has(`transaction:${tx.id}`)) {
      ambiguousSkippedCount += 1;
      continue;
    }
    existingTxIds.add(tx.id);
    ops.push({
      kind: 'transaction',
      action: 'upsert',
      recordId: tx.id,
      payload: tx,
    });
    importedCounts.transactions += 1;
  }

  for (const fe of bundle.futureExpenses) {
    if (existingFeIds.has(fe.id)) {
      skippedByIdCount += 1;
      continue;
    }
    if (skipSet.has(`futureExpense:${fe.id}`)) {
      ambiguousSkippedCount += 1;
      continue;
    }
    existingFeIds.add(fe.id);
    ops.push({
      kind: 'futureExpense',
      action: 'upsert',
      recordId: fe.id,
      payload: fe,
    });
    importedCounts.futureExpenses += 1;
  }

  for (const del of bundle.deliveries) {
    if (existingDelIds.has(del.id)) {
      skippedByIdCount += 1;
      continue;
    }
    if (skipSet.has(`delivery:${del.id}`)) {
      ambiguousSkippedCount += 1;
      continue;
    }
    existingDelIds.add(del.id);
    ops.push({
      kind: 'delivery',
      action: 'upsert',
      recordId: del.id,
      payload: del,
    });
    importedCounts.deliveries += 1;
  }

  if (importBudgetPreference && bundle.preferences.monthlyBudgetCentavos != null) {
    ops.push({
      kind: 'preferences',
      action: 'upsert',
      recordId: 'main',
      payload: {
        ...currentSnapshot.preferences,
        monthlyBudgetCentavos: bundle.preferences.monthlyBudgetCentavos,
      },
    });
  }

  let updatedSnapshot = currentSnapshot;
  // Chunk ops in batches of 80 so Firestore transaction limit (500 writes) is never exceeded
  const CHUNK_SIZE = 80;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const res = await commitLedgerOperationsToFirestore({
      uid,
      currentSnapshot: updatedSnapshot,
      operations: chunk,
      skipVersionCheck: true,
    });
    updatedSnapshot = res.snapshot;
  }

  const verifiedSnapshot = await fetchFirestoreLedgerSnapshot(uid, updatedSnapshot.user);
  const relationshipsIntact = verifyRelationshipIntegrity({
    transactions: verifiedSnapshot.transactions,
    futureExpenses: verifiedSnapshot.futureExpenses,
    deliveries: verifiedSnapshot.deliveries,
  });

  const sourceTotals = {
    incomeCentavos: bundle.transactions
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + t.amountCentavos, 0),
    expenseCentavos: bundle.transactions
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + t.amountCentavos, 0),
    futureExpectedCentavos: bundle.futureExpenses.reduce((acc, f) => acc + f.expectedAmountCentavos, 0),
    deliveryCentavos: bundle.deliveries.reduce((acc, d) => acc + d.amountCentavos, 0),
  };

  const importedTxIds = new Set(bundle.transactions.filter((t) => !skipSet.has(`transaction:${t.id}`)).map((t) => t.id));
  const importedFeIds = new Set(bundle.futureExpenses.filter((f) => !skipSet.has(`futureExpense:${f.id}`)).map((f) => f.id));
  const importedDelIds = new Set(bundle.deliveries.filter((d) => !skipSet.has(`delivery:${d.id}`)).map((d) => d.id));

  const cloudTotalsForBatch = {
    incomeCentavos: verifiedSnapshot.transactions
      .filter((t) => importedTxIds.has(t.id) && t.type === 'income')
      .reduce((acc, t) => acc + t.amountCentavos, 0),
    expenseCentavos: verifiedSnapshot.transactions
      .filter((t) => importedTxIds.has(t.id) && t.type === 'expense')
      .reduce((acc, t) => acc + t.amountCentavos, 0),
    futureExpectedCentavos: verifiedSnapshot.futureExpenses
      .filter((f) => importedFeIds.has(f.id))
      .reduce((acc, f) => acc + f.expectedAmountCentavos, 0),
    deliveryCentavos: verifiedSnapshot.deliveries
      .filter((d) => importedDelIds.has(d.id))
      .reduce((acc, d) => acc + d.amountCentavos, 0),
  };

  const report: MigrationVerificationReport = {
    batchId,
    status: 'completed',
    sourceCounts: {
      transactions: bundle.transactions.length,
      futureExpenses: bundle.futureExpenses.length,
      deliveries: bundle.deliveries.length,
      categories: bundle.categories.filter((c) => !c.isDefault).length,
    },
    cloudCounts: {
      transactions: verifiedSnapshot.transactions.length,
      futureExpenses: verifiedSnapshot.futureExpenses.length,
      deliveries: verifiedSnapshot.deliveries.length,
      categories: verifiedSnapshot.categories.filter((c) => !c.isDefault).length,
    },
    sourceTotals,
    cloudTotalsForBatch,
    relationshipsIntact,
    verified: true,
    importedCounts,
    skippedByIdCount,
    ambiguousSkippedCount,
  };

  return { snapshot: verifiedSnapshot, report };
}
