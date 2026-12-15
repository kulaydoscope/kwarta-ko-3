import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
  isValidIsoDate,
  normalizeLedgerSnapshot,
} from './financeMath.ts';
import type {
  BalanceAdjustmentRecord,
  CategoryRecord,
  ConflictRecordItem,
  DeliveryRecord,
  DeliveryStatus,
  ExpenseLinkMode,
  FinancialAccountKind,
  FinancialAccountRecord,
  FundTransferRecord,
  FutureExpenseRecord,
  FutureExpenseStatus,
  InstitutionKey,
  LedgerSnapshot,
  LiabilityAccountRecord,
  LiabilityKind,
  OrderPaymentStatus,
  RecordKind,
  RepaymentRecord,
  ShoppingPlatformRecord,
  ThemeMode,
  TrackerPreferences,
  TransactionRecord,
  TransactionSubtype,
  TransactionType,
  UserProfile,
} from '../types/finance.ts';

export interface ReconcileOpInput {
  kind: RecordKind;
  action: 'upsert' | 'delete';
  recordId: string;
  payload: unknown;
  expectedVersion?: number;
}

export type ReconcileConflictData = Omit<ConflictRecordItem, 'id' | 'opId' | 'detectedAt'>;

export class LedgerConflictError extends Error {
  conflict: ReconcileConflictData;
  constructor(conflict: ReconcileConflictData) {
    super('VERSION_CONFLICT');
    this.conflict = conflict;
  }
}

export class LedgerValidationError extends Error {
  code: string;
  constructor(message: string, code = 'VALIDATION_ERROR') {
    super(message);
    this.code = code;
  }
}

export interface ReconcileChangeResult {
  snapshot: LedgerSnapshot;
  upserts: Array<{ kind: RecordKind; id: string; record: unknown }>;
  deletes: Array<{ kind: RecordKind; id: string }>;
}

const VALID_ACCOUNT_KINDS: readonly FinancialAccountKind[] = ['cash', 'bank', 'ewallet', 'custom'];
const VALID_INSTITUTION_KEYS: readonly InstitutionKey[] = [
  'cash',
  'bpi',
  'gcash',
  'gotyme',
  'bdo',
  'maribank',
  'shopee',
  'tiktok',
  'loan',
  'custom',
];
const VALID_LIABILITY_KINDS: readonly LiabilityKind[] = ['paylater', 'loan'];
const VALID_DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  'Ordered',
  'To Ship',
  'Shipped',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];
const VALID_ORDER_PAYMENT_STATUSES: readonly OrderPaymentStatus[] = ['Unpaid', 'Partially Paid', 'Paid'];

function cloneSnapshot(s: LedgerSnapshot): LedgerSnapshot {
  return {
    user: { ...s.user },
    transactions: s.transactions.map((t) => ({ ...t })),
    futureExpenses: s.futureExpenses.map((f) => ({ ...f })),
    deliveries: s.deliveries.map((d) => ({ ...d })),
    categories: s.categories.map((c) => ({ ...c })),
    accounts: s.accounts.map((a) => ({ ...a })),
    liabilities: s.liabilities.map((l) => ({ ...l })),
    transfers: s.transfers.map((t) => ({ ...t })),
    adjustments: s.adjustments.map((a) => ({ ...a })),
    repayments: s.repayments.map((r) => ({ ...r })),
    platforms: s.platforms.map((p) => ({ ...p })),
    preferences: {
      ...s.preferences,
      dashboardWidgets: s.preferences.dashboardWidgets ? [...s.preferences.dashboardWidgets] : undefined,
    },
    serverSeq: s.serverSeq,
  };
}

function upsertInList<T extends { id: string }>(list: T[], item: T, prepend = false): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    const next = [...list];
    next[idx] = item;
    return next;
  }
  return prepend ? [item, ...list] : [...list, item];
}

function reverseStandardTxEffect(
  tx: TransactionRecord,
  accounts: FinancialAccountRecord[],
  liabilities: LiabilityAccountRecord[],
  sign: 1 | -1,
  now: string,
  touchedAccounts: Set<string>,
  touchedLiabilities: Set<string>
): void {
  const subtype = tx.txSubtype ?? 'standard';
  if (subtype !== 'standard') return;
  if (!Number.isSafeInteger(tx.amountCentavos) || tx.amountCentavos <= 0) return;

  if (tx.accountId) {
    const acc = accounts.find((a) => a.id === tx.accountId);
    if (acc) {
      const delta = tx.type === 'income' ? sign * tx.amountCentavos : -sign * tx.amountCentavos;
      acc.balanceCentavos += delta;
      acc.version += 1;
      acc.updatedAt = now;
      touchedAccounts.add(acc.id);
    }
  } else if (tx.liabilityId && tx.type === 'expense') {
    const liab = liabilities.find((l) => l.id === tx.liabilityId);
    if (liab) {
      const delta = sign * tx.amountCentavos;
      liab.outstandingCentavos = Math.max(0, liab.outstandingCentavos + delta);
      liab.version += 1;
      liab.updatedAt = now;
      touchedLiabilities.add(liab.id);
    }
  }
}

export function createEmptyLedgerSnapshot(user: UserProfile, now = new Date().toISOString()): LedgerSnapshot {
  return {
    user: { ...user },
    transactions: [],
    futureExpenses: [],
    deliveries: [],
    categories: buildDefaultCategories(),
    accounts: buildDefaultAccounts(now),
    liabilities: buildDefaultLiabilities(now),
    transfers: [],
    adjustments: [],
    repayments: [],
    platforms: buildDefaultPlatforms(now),
    preferences: {
      theme: 'light',
      monthlyBudgetCentavos: null,
      version: 1,
      updatedAt: now,
    },
    serverSeq: 1,
  };
}

/**
 * Pure deterministic ledger reconciler.
 * Applies a batch of upsert/delete operations onto a LedgerSnapshot while:
 * - Enforcing optimistic version conflict detection (`expectedVersion`)
 * - Preventing duplicate IDs on repeated synchronization
 * - Atomically reconciling account balances, PayLater/loan liabilities, loan proceeds, and interest entries
 */
export function applyLedgerOperations(
  baseSnapshot: LedgerSnapshot,
  operations: ReconcileOpInput[],
  options?: { now?: string; skipVersionCheck?: boolean }
): ReconcileChangeResult {
  const now = options?.now ?? new Date().toISOString();
  const skipVersionCheck = options?.skipVersionCheck ?? false;
  const next = cloneSnapshot(baseSnapshot);
  const upsertsMap = new Map<string, { kind: RecordKind; id: string; record: unknown }>();
  const deletesMap = new Map<string, { kind: RecordKind; id: string }>();
  const touchedAccounts = new Set<string>();
  const touchedLiabilities = new Set<string>();

  const recordUpsert = (kind: RecordKind, id: string, record: unknown) => {
    const key = `${kind}:${id}`;
    deletesMap.delete(key);
    upsertsMap.set(key, { kind, id, record });
  };
  const recordDelete = (kind: RecordKind, id: string) => {
    const key = `${kind}:${id}`;
    upsertsMap.delete(key);
    deletesMap.set(key, { kind, id });
  };

  for (const op of operations) {
    const { kind, action, recordId, expectedVersion } = op;
    const payload = (op.payload ?? {}) as Record<string, unknown>;

    if (kind === 'transaction') {
      const existing = next.transactions.find((t) => t.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        if (existing.txSubtype === 'repayment_interest' || existing.txSubtype === 'loan_proceeds') {
          throw new LedgerValidationError(
            'Manage loan proceeds and repayment interest entries from Accounts & Financing.',
            'MANAGED_BY_FINANCING'
          );
        }
        if (!skipVersionCheck && expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
        reverseStandardTxEffect(
          existing,
          next.accounts,
          next.liabilities,
          -1,
          now,
          touchedAccounts,
          touchedLiabilities
        );
        next.transactions = next.transactions.filter((t) => t.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const txType = payload.type as TransactionType;
      const txSubtype: TransactionSubtype = (payload.txSubtype as TransactionSubtype) || 'standard';
      const description = typeof payload.description === 'string' ? payload.description.trim() : '';
      const amountCentavos = Number(payload.amountCentavos);
      const date = typeof payload.date === 'string' ? payload.date : '';
      const category = typeof payload.category === 'string' ? payload.category.trim() : '';
      const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '';

      if (
        (txType !== 'income' && txType !== 'expense') ||
        !description ||
        !Number.isSafeInteger(amountCentavos) ||
        amountCentavos <= 0 ||
        !isValidIsoDate(date) ||
        !category
      ) {
        throw new LedgerValidationError('Invalid transaction fields.');
      }

      if (existing && (existing.txSubtype === 'repayment_interest' || existing.txSubtype === 'loan_proceeds')) {
        throw new LedgerValidationError(
          'Manage loan proceeds and repayment interest entries from Accounts & Financing.',
          'MANAGED_BY_FINANCING'
        );
      }

      const accountId = typeof payload.accountId === 'string' && payload.accountId ? payload.accountId : undefined;
      const liabilityId = typeof payload.liabilityId === 'string' && payload.liabilityId ? payload.liabilityId : undefined;

      if (accountId && liabilityId) {
        throw new LedgerValidationError('Choose either a funding account or a PayLater/Loan facility.');
      }

      let paymentMethod =
        typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
          ? payload.paymentMethod.trim().slice(0, 80)
          : undefined;
      if (accountId) {
        const acc = next.accounts.find((a) => a.id === accountId);
        if (acc) paymentMethod = acc.name;
      } else if (liabilityId) {
        if (txType !== 'expense') {
          throw new LedgerValidationError('Income cannot be credited to a PayLater or loan liability.');
        }
        const liab = next.liabilities.find((l) => l.id === liabilityId);
        if (liab) paymentMethod = liab.name;
      }

      if (!skipVersionCheck && expectedVersion !== undefined) {
        if (!existing) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: null,
            serverDeleted: true,
          });
        }
        if (existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
      }

      if (existing) {
        reverseStandardTxEffect(
          existing,
          next.accounts,
          next.liabilities,
          -1,
          now,
          touchedAccounts,
          touchedLiabilities
        );
      }

      const saved: TransactionRecord = {
        id: recordId,
        type: txType,
        txSubtype,
        description,
        amountCentavos,
        date,
        category,
        notes,
        paymentMethod,
        accountId,
        liabilityId,
        linkedDeliveryId:
          typeof payload.linkedDeliveryId === 'string' && payload.linkedDeliveryId ? payload.linkedDeliveryId : undefined,
        linkedFutureExpenseId:
          typeof payload.linkedFutureExpenseId === 'string' && payload.linkedFutureExpenseId
            ? payload.linkedFutureExpenseId
            : undefined,
        linkedRepaymentId:
          typeof payload.linkedRepaymentId === 'string' && payload.linkedRepaymentId ? payload.linkedRepaymentId : undefined,
        attachmentDataUrl:
          typeof payload.attachmentDataUrl === 'string' && payload.attachmentDataUrl
            ? payload.attachmentDataUrl
            : undefined,
        attachmentUrl:
          typeof payload.attachmentUrl === 'string' && payload.attachmentUrl
            ? payload.attachmentUrl.slice(0, 4096)
            : undefined,
        attachmentStoragePath:
          typeof payload.attachmentStoragePath === 'string' && payload.attachmentStoragePath
            ? payload.attachmentStoragePath.slice(0, 512)
            : undefined,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };

      reverseStandardTxEffect(saved, next.accounts, next.liabilities, 1, now, touchedAccounts, touchedLiabilities);
      next.transactions = upsertInList(next.transactions, saved, !existing);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'account') {
      const existing = next.accounts.find((a) => a.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        const inUse =
          next.transactions.some((t) => t.accountId === recordId) ||
          next.transfers.some((tr) => tr.fromAccountId === recordId || tr.toAccountId === recordId) ||
          next.repayments.some((rp) => rp.sourceAccountId === recordId);
        if (inUse) {
          throw new LedgerValidationError(
            'This account has linked records. Archive it instead so historical records stay intact.',
            'ACCOUNT_IN_USE'
          );
        }
        next.accounts = next.accounts.filter((a) => a.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      const accKind = (payload.kind as FinancialAccountKind) || 'custom';
      const institutionKey = (payload.institutionKey as InstitutionKey) || 'custom';
      const balanceCentavos = Number(payload.balanceCentavos ?? 0);

      if (
        !name ||
        name.length > 80 ||
        !VALID_ACCOUNT_KINDS.includes(accKind) ||
        !VALID_INSTITUTION_KEYS.includes(institutionKey) ||
        !Number.isSafeInteger(balanceCentavos)
      ) {
        throw new LedgerValidationError('Invalid financial account fields.');
      }

      const dup = next.accounts.find((a) => a.id !== recordId && a.name.toLowerCase() === name.toLowerCase());
      if (dup) {
        throw new LedgerValidationError('An account with this name already exists.', 'DUPLICATE_ACCOUNT');
      }

      if (!skipVersionCheck && expectedVersion !== undefined && existing && existing.version !== expectedVersion) {
        throw new LedgerConflictError({
          kind,
          recordId,
          action,
          clientDraft: payload,
          serverRecord: existing as unknown as Record<string, unknown>,
          serverDeleted: false,
        });
      }

      const saved: FinancialAccountRecord = {
        id: recordId,
        name,
        kind: accKind,
        institutionKey,
        balanceCentavos: existing ? existing.balanceCentavos : balanceCentavos,
        iconKey: typeof payload.iconKey === 'string' ? payload.iconKey.slice(0, 40) : existing?.iconKey,
        color: typeof payload.color === 'string' ? payload.color.slice(0, 24) : existing?.color,
        customImageDataUrl:
          typeof payload.customImageDataUrl === 'string' && payload.customImageDataUrl
            ? payload.customImageDataUrl
            : undefined,
        customImageUrl:
          typeof payload.customImageUrl === 'string' && payload.customImageUrl
            ? payload.customImageUrl.slice(0, 4096)
            : undefined,
        customImageStoragePath:
          typeof payload.customImageStoragePath === 'string' && payload.customImageStoragePath
            ? payload.customImageStoragePath.slice(0, 512)
            : undefined,
        archived: Boolean(payload.archived),
        sortOrder: Number.isInteger(payload.sortOrder) ? Number(payload.sortOrder) : existing?.sortOrder ?? 50,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.accounts = upsertInList(next.accounts, saved);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'adjustment') {
      if (action === 'delete') {
        throw new LedgerValidationError('Balance adjustments cannot be deleted directly; record a new adjustment.');
      }
      const existing = next.adjustments.find((a) => a.id === recordId);
      if (existing) {
        recordUpsert(kind, recordId, existing);
        continue;
      }
      const accountId = typeof payload.accountId === 'string' ? payload.accountId : '';
      const newBalanceCentavos = Number(payload.newBalanceCentavos);
      const date = typeof payload.date === 'string' ? payload.date : '';
      const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 240) : '';
      const acc = next.accounts.find((a) => a.id === accountId);
      if (!acc || !Number.isSafeInteger(newBalanceCentavos) || !isValidIsoDate(date)) {
        throw new LedgerValidationError('Invalid balance adjustment fields.');
      }
      const previousBalanceCentavos = acc.balanceCentavos;
      const deltaCentavos = newBalanceCentavos - previousBalanceCentavos;
      acc.balanceCentavos = newBalanceCentavos;
      acc.version += 1;
      acc.updatedAt = now;
      touchedAccounts.add(acc.id);

      const saved: BalanceAdjustmentRecord = {
        id: recordId,
        accountId,
        previousBalanceCentavos,
        newBalanceCentavos,
        deltaCentavos,
        date,
        reason: reason || 'Manual balance reconciliation',
        version: 1,
        createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : now,
        updatedAt: now,
      };
      next.adjustments = upsertInList(next.adjustments, saved, true);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'transfer') {
      const existing = next.transfers.find((t) => t.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        const fromAcc = next.accounts.find((a) => a.id === existing.fromAccountId);
        const toAcc = next.accounts.find((a) => a.id === existing.toAccountId);
        if (fromAcc) {
          fromAcc.balanceCentavos += existing.amountCentavos;
          fromAcc.version += 1;
          fromAcc.updatedAt = now;
          touchedAccounts.add(fromAcc.id);
        }
        if (toAcc) {
          toAcc.balanceCentavos -= existing.amountCentavos;
          toAcc.version += 1;
          toAcc.updatedAt = now;
          touchedAccounts.add(toAcc.id);
        }
        next.transfers = next.transfers.filter((t) => t.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const fromAccountId = typeof payload.fromAccountId === 'string' ? payload.fromAccountId : '';
      const toAccountId = typeof payload.toAccountId === 'string' ? payload.toAccountId : '';
      const amountCentavos = Number(payload.amountCentavos);
      const date = typeof payload.date === 'string' ? payload.date : '';
      const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '';
      const fromAcc = next.accounts.find((a) => a.id === fromAccountId);
      const toAcc = next.accounts.find((a) => a.id === toAccountId);
      if (
        !fromAcc ||
        !toAcc ||
        fromAccountId === toAccountId ||
        !Number.isSafeInteger(amountCentavos) ||
        amountCentavos <= 0 ||
        !isValidIsoDate(date)
      ) {
        throw new LedgerValidationError('Invalid fund transfer fields.');
      }

      if (!skipVersionCheck && expectedVersion !== undefined && existing && existing.version !== expectedVersion) {
        throw new LedgerConflictError({
          kind,
          recordId,
          action,
          clientDraft: payload,
          serverRecord: existing as unknown as Record<string, unknown>,
          serverDeleted: false,
        });
      }

      if (existing) {
        const oldFrom = next.accounts.find((a) => a.id === existing.fromAccountId);
        const oldTo = next.accounts.find((a) => a.id === existing.toAccountId);
        if (oldFrom) {
          oldFrom.balanceCentavos += existing.amountCentavos;
          oldFrom.version += 1;
          oldFrom.updatedAt = now;
          touchedAccounts.add(oldFrom.id);
        }
        if (oldTo) {
          oldTo.balanceCentavos -= existing.amountCentavos;
          oldTo.version += 1;
          oldTo.updatedAt = now;
          touchedAccounts.add(oldTo.id);
        }
      }

      fromAcc.balanceCentavos -= amountCentavos;
      fromAcc.version += 1;
      fromAcc.updatedAt = now;
      toAcc.balanceCentavos += amountCentavos;
      toAcc.version += 1;
      toAcc.updatedAt = now;
      touchedAccounts.add(fromAcc.id);
      touchedAccounts.add(toAcc.id);

      const saved: FundTransferRecord = {
        id: recordId,
        fromAccountId,
        toAccountId,
        amountCentavos,
        date,
        notes,
        attachmentDataUrl:
          typeof payload.attachmentDataUrl === 'string' && payload.attachmentDataUrl
            ? payload.attachmentDataUrl
            : undefined,
        attachmentUrl:
          typeof payload.attachmentUrl === 'string' && payload.attachmentUrl
            ? payload.attachmentUrl.slice(0, 4096)
            : undefined,
        attachmentStoragePath:
          typeof payload.attachmentStoragePath === 'string' && payload.attachmentStoragePath
            ? payload.attachmentStoragePath.slice(0, 512)
            : undefined,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.transfers = upsertInList(next.transfers, saved, !existing);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'liability') {
      const existing = next.liabilities.find((l) => l.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        const hasRep = next.repayments.some((r) => r.liabilityId === recordId);
        const hasStdTx = next.transactions.some(
          (t) => t.liabilityId === recordId && (t.txSubtype ?? 'standard') === 'standard'
        );
        if (hasRep || hasStdTx) {
          throw new LedgerValidationError(
            'This facility has recorded charges or repayments. Archive it instead.',
            'LIABILITY_IN_USE'
          );
        }
        const proceedsTxId = `tx-loan-${recordId}`;
        const proceedsTx = next.transactions.find(
          (t) => t.id === proceedsTxId && t.txSubtype === 'loan_proceeds'
        );
        if (proceedsTx) {
          if (proceedsTx.accountId) {
            const pAcc = next.accounts.find((a) => a.id === proceedsTx.accountId);
            if (pAcc) {
              pAcc.balanceCentavos -= proceedsTx.amountCentavos;
              pAcc.version += 1;
              pAcc.updatedAt = now;
              touchedAccounts.add(pAcc.id);
            }
          }
          next.transactions = next.transactions.filter((t) => t.id !== proceedsTxId);
          recordDelete('transaction', proceedsTxId);
        }
        next.liabilities = next.liabilities.filter((l) => l.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      const liabKind = (payload.kind as LiabilityKind) || 'loan';
      const institutionKey = (payload.institutionKey as InstitutionKey) || (liabKind === 'loan' ? 'loan' : 'custom');
      const creditLimitCentavos =
        payload.creditLimitCentavos != null ? Number(payload.creditLimitCentavos) : null;
      const originalPrincipalCentavos = Number(payload.originalPrincipalCentavos ?? 0);
      const outstandingCentavos = Number(payload.outstandingCentavos ?? originalPrincipalCentavos);
      const repaidCentavos = Number(payload.repaidCentavos ?? 0);
      const dueDate = typeof payload.dueDate === 'string' && payload.dueDate ? payload.dueDate : undefined;
      const installmentSummary =
        typeof payload.installmentSummary === 'string' && payload.installmentSummary.trim()
          ? payload.installmentSummary.trim().slice(0, 120)
          : undefined;
      const depositAccountId =
        typeof payload.depositAccountId === 'string' && payload.depositAccountId ? payload.depositAccountId : undefined;
      const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '';
      const archived = Boolean(payload.archived);

      if (
        !name ||
        name.length > 80 ||
        !VALID_LIABILITY_KINDS.includes(liabKind) ||
        !VALID_INSTITUTION_KEYS.includes(institutionKey) ||
        (creditLimitCentavos !== null && (!Number.isSafeInteger(creditLimitCentavos) || creditLimitCentavos <= 0)) ||
        !Number.isSafeInteger(originalPrincipalCentavos) ||
        originalPrincipalCentavos < 0 ||
        !Number.isSafeInteger(outstandingCentavos) ||
        outstandingCentavos < 0 ||
        !Number.isSafeInteger(repaidCentavos) ||
        repaidCentavos < 0 ||
        (dueDate !== undefined && !isValidIsoDate(dueDate))
      ) {
        throw new LedgerValidationError('Invalid financing/loan account fields.');
      }

      if (!skipVersionCheck && expectedVersion !== undefined && existing && existing.version !== expectedVersion) {
        throw new LedgerConflictError({
          kind,
          recordId,
          action,
          clientDraft: payload,
          serverRecord: existing as unknown as Record<string, unknown>,
          serverDeleted: false,
        });
      }

      if (existing) {
        const saved: LiabilityAccountRecord = {
          ...existing,
          name,
          creditLimitCentavos,
          dueDate,
          installmentSummary,
          notes,
          archived,
          version: existing.version + 1,
          updatedAt: now,
        };
        next.liabilities = upsertInList(next.liabilities, saved);
        recordUpsert(kind, recordId, saved);
      } else {
        const saved: LiabilityAccountRecord = {
          id: recordId,
          name,
          kind: liabKind,
          institutionKey,
          creditLimitCentavos,
          originalPrincipalCentavos,
          outstandingCentavos,
          repaidCentavos,
          dueDate,
          installmentSummary,
          depositAccountId,
          notes,
          archived,
          version: 1,
          createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : now,
          updatedAt: now,
        };
        next.liabilities = upsertInList(next.liabilities, saved);
        recordUpsert(kind, recordId, saved);

        if (liabKind === 'loan' && originalPrincipalCentavos > 0 && depositAccountId) {
          const depAcc = next.accounts.find((a) => a.id === depositAccountId);
          if (!depAcc) {
            throw new LedgerValidationError('Selected deposit account was not found.', 'INVALID_ACCOUNT');
          }
          depAcc.balanceCentavos += originalPrincipalCentavos;
          depAcc.version += 1;
          depAcc.updatedAt = now;
          touchedAccounts.add(depAcc.id);

          const proceedsDate =
            typeof payload.proceedsDate === 'string' && isValidIsoDate(payload.proceedsDate)
              ? payload.proceedsDate
              : now.slice(0, 10);
          const loanTxId = `tx-loan-${recordId}`;
          const loanTx: TransactionRecord = {
            id: loanTxId,
            type: 'income',
            txSubtype: 'loan_proceeds',
            description: `Loan Proceeds: ${name}`,
            amountCentavos: originalPrincipalCentavos,
            date: proceedsDate,
            category: 'Loan Proceeds',
            notes: notes || 'Borrowed funds deposited (excluded from income)',
            paymentMethod: depAcc.name,
            accountId: depositAccountId,
            liabilityId: recordId,
            version: 1,
            createdAt: now,
            updatedAt: now,
          };
          next.transactions = upsertInList(next.transactions, loanTx, true);
          recordUpsert('transaction', loanTxId, loanTx);
        }
      }
    } else if (kind === 'repayment') {
      const existing = next.repayments.find((r) => r.id === recordId);

      const reverseRepayment = (rep: RepaymentRecord) => {
        const oldSrc = next.accounts.find((a) => a.id === rep.sourceAccountId);
        const oldLiab = next.liabilities.find((l) => l.id === rep.liabilityId);
        if (oldSrc) {
          oldSrc.balanceCentavos += rep.totalCentavos;
          oldSrc.version += 1;
          oldSrc.updatedAt = now;
          touchedAccounts.add(oldSrc.id);
        }
        if (oldLiab) {
          oldLiab.outstandingCentavos += rep.principalCentavos;
          oldLiab.repaidCentavos = Math.max(0, oldLiab.repaidCentavos - rep.principalCentavos);
          oldLiab.version += 1;
          oldLiab.updatedAt = now;
          touchedLiabilities.add(oldLiab.id);
        }
      };

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        if (!skipVersionCheck && expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
        reverseRepayment(existing);
        if (existing.linkedInterestTxId) {
          next.transactions = next.transactions.filter((t) => t.id !== existing.linkedInterestTxId);
          recordDelete('transaction', existing.linkedInterestTxId);
        }
        next.repayments = next.repayments.filter((r) => r.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const liabilityId = typeof payload.liabilityId === 'string' ? payload.liabilityId : '';
      const sourceAccountId = typeof payload.sourceAccountId === 'string' ? payload.sourceAccountId : '';
      const principalCentavos = Number(payload.principalCentavos ?? 0);
      const interestFeeCentavos = Number(payload.interestFeeCentavos ?? 0);
      const totalCentavos = principalCentavos + interestFeeCentavos;
      const date = typeof payload.date === 'string' ? payload.date : '';
      const referenceNumber =
        typeof payload.referenceNumber === 'string' && payload.referenceNumber.trim()
          ? payload.referenceNumber.trim().slice(0, 120)
          : undefined;
      const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '';

      const targetLiab = next.liabilities.find((l) => l.id === liabilityId);
      const srcAcc = next.accounts.find((a) => a.id === sourceAccountId);
      if (
        !targetLiab ||
        !srcAcc ||
        !Number.isSafeInteger(principalCentavos) ||
        principalCentavos < 0 ||
        !Number.isSafeInteger(interestFeeCentavos) ||
        interestFeeCentavos < 0 ||
        totalCentavos <= 0 ||
        !isValidIsoDate(date)
      ) {
        throw new LedgerValidationError('Invalid repayment fields.');
      }

      if (!skipVersionCheck && expectedVersion !== undefined && existing && existing.version !== expectedVersion) {
        throw new LedgerConflictError({
          kind,
          recordId,
          action,
          clientDraft: payload,
          serverRecord: existing as unknown as Record<string, unknown>,
          serverDeleted: false,
        });
      }

      if (existing) reverseRepayment(existing);

      srcAcc.balanceCentavos -= totalCentavos;
      srcAcc.version += 1;
      srcAcc.updatedAt = now;
      targetLiab.outstandingCentavos = Math.max(0, targetLiab.outstandingCentavos - principalCentavos);
      targetLiab.repaidCentavos += principalCentavos;
      targetLiab.version += 1;
      targetLiab.updatedAt = now;
      touchedAccounts.add(srcAcc.id);
      touchedLiabilities.add(targetLiab.id);

      let linkedInterestTxId: string | undefined = existing?.linkedInterestTxId;
      if (interestFeeCentavos > 0) {
        linkedInterestTxId = linkedInterestTxId || `tx-int-${recordId}`;
        const existingIntTx = next.transactions.find((t) => t.id === linkedInterestTxId);
        const intTx: TransactionRecord = {
          id: linkedInterestTxId,
          type: 'expense',
          txSubtype: 'repayment_interest',
          description: `${targetLiab.name} Interest & Fees`,
          amountCentavos: interestFeeCentavos,
          date,
          category: 'Interest & Fees',
          notes,
          paymentMethod: srcAcc.name,
          accountId: sourceAccountId,
          liabilityId,
          linkedRepaymentId: recordId,
          version: existingIntTx ? existingIntTx.version + 1 : 1,
          createdAt: existingIntTx?.createdAt ?? now,
          updatedAt: now,
        };
        next.transactions = upsertInList(next.transactions, intTx, !existingIntTx);
        recordUpsert('transaction', linkedInterestTxId, intTx);
      } else if (linkedInterestTxId) {
        next.transactions = next.transactions.filter((t) => t.id !== linkedInterestTxId);
        recordDelete('transaction', linkedInterestTxId);
        linkedInterestTxId = undefined;
      }

      const saved: RepaymentRecord = {
        id: recordId,
        liabilityId,
        sourceAccountId,
        principalCentavos,
        interestFeeCentavos,
        totalCentavos,
        date,
        referenceNumber,
        notes,
        linkedInterestTxId,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.repayments = upsertInList(next.repayments, saved, !existing);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'futureExpense') {
      const existing = next.futureExpenses.find((f) => f.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        if (!skipVersionCheck && expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
        next.futureExpenses = next.futureExpenses.filter((f) => f.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const description = typeof payload.description === 'string' ? payload.description.trim() : '';
      const expectedAmountCentavos = Number(payload.expectedAmountCentavos);
      const expectedPaymentDate = typeof payload.expectedPaymentDate === 'string' ? payload.expectedPaymentDate : '';
      const category = typeof payload.category === 'string' ? payload.category.trim() : '';
      const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '';
      const status = payload.status as FutureExpenseStatus;

      if (
        !description ||
        !Number.isSafeInteger(expectedAmountCentavos) ||
        expectedAmountCentavos <= 0 ||
        !isValidIsoDate(expectedPaymentDate) ||
        !category ||
        (status !== 'Pending' && status !== 'Paid' && status !== 'Cancelled')
      ) {
        throw new LedgerValidationError('Invalid future expense fields.');
      }

      if (!skipVersionCheck && expectedVersion !== undefined) {
        if (!existing) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: null,
            serverDeleted: true,
          });
        }
        if (existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
      }

      const saved: FutureExpenseRecord = {
        id: recordId,
        description,
        expectedAmountCentavos,
        expectedPaymentDate,
        category,
        notes,
        paymentMethod:
          typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
            ? payload.paymentMethod.trim().slice(0, 80)
            : undefined,
        accountId: typeof payload.accountId === 'string' && payload.accountId ? payload.accountId : undefined,
        liabilityId: typeof payload.liabilityId === 'string' && payload.liabilityId ? payload.liabilityId : undefined,
        status,
        actualAmountCentavos:
          payload.actualAmountCentavos != null && Number.isSafeInteger(Number(payload.actualAmountCentavos))
            ? Number(payload.actualAmountCentavos)
            : undefined,
        actualPaymentDate:
          typeof payload.actualPaymentDate === 'string' && payload.actualPaymentDate
            ? payload.actualPaymentDate
            : undefined,
        linkedExpenseId:
          typeof payload.linkedExpenseId === 'string' && payload.linkedExpenseId ? payload.linkedExpenseId : undefined,
        linkedDeliveryId:
          typeof payload.linkedDeliveryId === 'string' && payload.linkedDeliveryId ? payload.linkedDeliveryId : undefined,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.futureExpenses = upsertInList(next.futureExpenses, saved, !existing);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'delivery') {
      const existing = next.deliveries.find((d) => d.id === recordId);

      if (action === 'delete') {
        if (!existing) {
          recordDelete(kind, recordId);
          continue;
        }
        if (!skipVersionCheck && expectedVersion !== undefined && existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
        next.deliveries = next.deliveries.filter((d) => d.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const itemName = typeof payload.itemName === 'string' ? payload.itemName.trim() : '';
      const amountCentavos = Number(payload.amountCentavos);
      const orderDate = typeof payload.orderDate === 'string' ? payload.orderDate : '';
      const expectedDeliveryDate = typeof payload.expectedDeliveryDate === 'string' ? payload.expectedDeliveryDate : '';
      const actualDeliveryDate =
        typeof payload.actualDeliveryDate === 'string' && payload.actualDeliveryDate
          ? payload.actualDeliveryDate
          : undefined;
      const status = payload.status as DeliveryStatus;
      const platform =
        typeof payload.platform === 'string' && payload.platform.trim() ? payload.platform.trim().slice(0, 64) : 'Shopee';
      const category =
        typeof payload.category === 'string' && payload.category.trim() ? payload.category.trim().slice(0, 64) : 'Shopping';
      const orderPaymentStatus = (payload.orderPaymentStatus as OrderPaymentStatus) || 'Unpaid';
      const mode = (payload.expenseLinkMode as ExpenseLinkMode) || 'none';

      if (
        !itemName ||
        !Number.isSafeInteger(amountCentavos) ||
        amountCentavos <= 0 ||
        !isValidIsoDate(orderDate) ||
        !isValidIsoDate(expectedDeliveryDate) ||
        !VALID_DELIVERY_STATUSES.includes(status) ||
        !VALID_ORDER_PAYMENT_STATUSES.includes(orderPaymentStatus)
      ) {
        throw new LedgerValidationError('Invalid order & delivery fields.');
      }

      if (!skipVersionCheck && expectedVersion !== undefined) {
        if (!existing) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: null,
            serverDeleted: true,
          });
        }
        if (existing.version !== expectedVersion) {
          throw new LedgerConflictError({
            kind,
            recordId,
            action,
            clientDraft: payload,
            serverRecord: existing as unknown as Record<string, unknown>,
            serverDeleted: false,
          });
        }
      }

      const saved: DeliveryRecord = {
        id: recordId,
        itemName,
        amountCentavos,
        orderDate,
        expectedDeliveryDate,
        actualDeliveryDate,
        status,
        platform,
        category,
        paymentMethod:
          typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
            ? payload.paymentMethod.trim().slice(0, 80)
            : undefined,
        accountId: typeof payload.accountId === 'string' && payload.accountId ? payload.accountId : undefined,
        liabilityId: typeof payload.liabilityId === 'string' && payload.liabilityId ? payload.liabilityId : undefined,
        orderPaymentStatus,
        trackingNumber:
          typeof payload.trackingNumber === 'string' && payload.trackingNumber.trim()
            ? payload.trackingNumber.trim().slice(0, 120)
            : undefined,
        notes: typeof payload.notes === 'string' ? payload.notes.slice(0, 1000) : '',
        linkToExpense: mode === 'actual',
        expenseLinkMode: mode,
        linkedExpenseId:
          typeof payload.linkedExpenseId === 'string' && payload.linkedExpenseId ? payload.linkedExpenseId : undefined,
        linkedFutureExpenseId:
          typeof payload.linkedFutureExpenseId === 'string' && payload.linkedFutureExpenseId
            ? payload.linkedFutureExpenseId
            : undefined,
        provider: typeof payload.provider === 'string' && payload.provider ? payload.provider : 'manual',
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.deliveries = upsertInList(next.deliveries, saved, !existing);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'category') {
      const existing = next.categories.find((c) => c.id === recordId);

      if (action === 'delete') {
        if (!existing || existing.isDefault) {
          recordDelete(kind, recordId);
          continue;
        }
        next.categories = next.categories.filter((c) => c.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      const type = payload.type as TransactionType;
      if (!name || name.length > 64 || (type !== 'income' && type !== 'expense')) {
        throw new LedgerValidationError('Invalid category.');
      }
      const dup = next.categories.find(
        (c) => c.id !== recordId && c.type === type && c.name.toLowerCase() === name.toLowerCase()
      );
      if (dup) {
        throw new LedgerValidationError('This category already exists.', 'DUPLICATE_CATEGORY');
      }

      const saved: CategoryRecord = {
        id: recordId,
        name,
        type,
        isDefault: existing?.isDefault ?? Boolean(payload.isDefault),
        icon: typeof payload.icon === 'string' && payload.icon.trim() ? payload.icon.trim().slice(0, 40) : existing?.icon,
        color:
          typeof payload.color === 'string' && payload.color.trim() ? payload.color.trim().slice(0, 24) : existing?.color,
        archived: Boolean(payload.archived),
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.categories = upsertInList(next.categories, saved);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'platform') {
      const existing = next.platforms.find((p) => p.id === recordId);

      if (action === 'delete') {
        if (!existing || existing.isDefault) {
          recordDelete(kind, recordId);
          continue;
        }
        next.platforms = next.platforms.filter((p) => p.id !== recordId);
        recordDelete(kind, recordId);
        continue;
      }

      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!name || name.length > 64) {
        throw new LedgerValidationError('Invalid shopping platform name.');
      }
      const dup = next.platforms.find((p) => p.id !== recordId && p.name.toLowerCase() === name.toLowerCase());
      if (dup) {
        throw new LedgerValidationError('This shopping platform already exists.', 'DUPLICATE_PLATFORM');
      }

      const saved: ShoppingPlatformRecord = {
        id: recordId,
        name,
        institutionKey: (payload.institutionKey as InstitutionKey) || existing?.institutionKey || 'custom',
        isDefault: existing?.isDefault ?? Boolean(payload.isDefault),
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? (typeof payload.createdAt === 'string' ? payload.createdAt : now),
        updatedAt: now,
      };
      next.platforms = upsertInList(next.platforms, saved);
      recordUpsert(kind, recordId, saved);
    } else if (kind === 'preferences') {
      const theme = (payload.theme as ThemeMode) || next.preferences.theme || 'light';
      const monthlyBudgetCentavos =
        payload.monthlyBudgetCentavos == null ? null : Number(payload.monthlyBudgetCentavos);
      if (
        (theme !== 'light' && theme !== 'dark' && theme !== 'black') ||
        (monthlyBudgetCentavos !== null && (!Number.isSafeInteger(monthlyBudgetCentavos) || monthlyBudgetCentavos <= 0))
      ) {
        throw new LedgerValidationError('Invalid preferences.');
      }

      if (
        !skipVersionCheck &&
        expectedVersion !== undefined &&
        next.preferences.version !== expectedVersion
      ) {
        throw new LedgerConflictError({
          kind,
          recordId: 'preferences',
          action,
          clientDraft: payload,
          serverRecord: next.preferences as unknown as Record<string, unknown>,
          serverDeleted: false,
        });
      }

      const saved: TrackerPreferences = {
        theme,
        monthlyBudgetCentavos,
        hideAmounts:
          payload.hideAmounts !== undefined ? Boolean(payload.hideAmounts) : Boolean(next.preferences.hideAmounts),
        sidebarCollapsed:
          payload.sidebarCollapsed !== undefined
            ? Boolean(payload.sidebarCollapsed)
            : Boolean(next.preferences.sidebarCollapsed),
        dashboardWidgets: Array.isArray(payload.dashboardWidgets)
          ? payload.dashboardWidgets.map(String).slice(0, 15) as TrackerPreferences['dashboardWidgets']
          : next.preferences.dashboardWidgets,
        notificationsEnabled:
          payload.notificationsEnabled !== undefined
            ? Boolean(payload.notificationsEnabled)
            : Boolean(next.preferences.notificationsEnabled),
        version: next.preferences.version + 1,
        updatedAt: now,
      };
      next.preferences = saved;
      recordUpsert('preferences', 'main', saved);
    }
  }

  for (const accId of touchedAccounts) {
    const acc = next.accounts.find((a) => a.id === accId);
    if (acc) recordUpsert('account', accId, acc);
  }
  for (const liabId of touchedLiabilities) {
    const liab = next.liabilities.find((l) => l.id === liabId);
    if (liab) recordUpsert('liability', liabId, liab);
  }

  next.serverSeq = (next.serverSeq || 0) + 1;

  return {
    snapshot: next,
    upserts: Array.from(upsertsMap.values()),
    deletes: Array.from(deletesMap.values()),
  };
}

function mergeByIdNonDestructive<T extends { id: string; version?: number; updatedAt?: string }>(
  primary: T[],
  secondary: T[],
  preferNewerUpdatedAt = true
): T[] {
  const map = new Map<string, T>();
  for (const item of primary) {
    map.set(item.id, item);
  }
  for (const cand of secondary) {
    const existing = map.get(cand.id);
    if (!existing) {
      map.set(cand.id, cand);
      continue;
    }
    if (preferNewerUpdatedAt && cand.updatedAt && existing.updatedAt && cand.updatedAt > existing.updatedAt) {
      map.set(cand.id, cand);
    }
  }
  return Array.from(map.values());
}

/**
 * Safely merges two LedgerSnapshots (e.g. local IndexedDB + existing SQLite or cloud)
 * without overwriting newer records or losing unique records from either source.
 */
export function mergeSnapshotsNonDestructive(
  primary: LedgerSnapshot,
  secondary: LedgerSnapshot,
  targetUser?: UserProfile
): LedgerSnapshot {
  const safePrimary = normalizeLedgerSnapshot(primary, targetUser ?? primary.user);
  const safeSecondary = normalizeLedgerSnapshot(secondary, targetUser ?? primary.user);

  const mergedAccounts = mergeByIdNonDestructive(safePrimary.accounts, safeSecondary.accounts);
  // Keep non-zero balance if one side has default 0 and the other has real activity
  for (const acc of mergedAccounts) {
    const p = safePrimary.accounts.find((a) => a.id === acc.id);
    const s = safeSecondary.accounts.find((a) => a.id === acc.id);
    if (p && s && p.balanceCentavos === 0 && s.balanceCentavos !== 0 && p.version <= 1) {
      acc.balanceCentavos = s.balanceCentavos;
      acc.version = Math.max(p.version, s.version);
      acc.updatedAt = s.updatedAt;
    }
  }

  const mergedLiabilities = mergeByIdNonDestructive(safePrimary.liabilities, safeSecondary.liabilities);
  for (const liab of mergedLiabilities) {
    const p = safePrimary.liabilities.find((l) => l.id === liab.id);
    const s = safeSecondary.liabilities.find((l) => l.id === liab.id);
    if (p && s && p.outstandingCentavos === 0 && s.outstandingCentavos !== 0 && p.version <= 1) {
      liab.outstandingCentavos = s.outstandingCentavos;
      liab.repaidCentavos = s.repaidCentavos;
      liab.originalPrincipalCentavos = s.originalPrincipalCentavos;
      liab.version = Math.max(p.version, s.version);
      liab.updatedAt = s.updatedAt;
    }
  }

  return {
    user: targetUser ?? safePrimary.user,
    transactions: mergeByIdNonDestructive(safePrimary.transactions, safeSecondary.transactions),
    futureExpenses: mergeByIdNonDestructive(safePrimary.futureExpenses, safeSecondary.futureExpenses),
    deliveries: mergeByIdNonDestructive(safePrimary.deliveries, safeSecondary.deliveries),
    categories: mergeByIdNonDestructive(safePrimary.categories, safeSecondary.categories),
    accounts: mergedAccounts,
    liabilities: mergedLiabilities,
    transfers: mergeByIdNonDestructive(safePrimary.transfers, safeSecondary.transfers),
    adjustments: mergeByIdNonDestructive(safePrimary.adjustments, safeSecondary.adjustments),
    repayments: mergeByIdNonDestructive(safePrimary.repayments, safeSecondary.repayments),
    platforms: mergeByIdNonDestructive(safePrimary.platforms, safeSecondary.platforms),
    preferences:
      safeSecondary.preferences.monthlyBudgetCentavos != null && safePrimary.preferences.monthlyBudgetCentavos == null
        ? { ...safePrimary.preferences, monthlyBudgetCentavos: safeSecondary.preferences.monthlyBudgetCentavos }
        : safePrimary.preferences,
    serverSeq: Math.max(safePrimary.serverSeq, safeSecondary.serverSeq),
  };
}
