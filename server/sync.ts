import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { requireAuth } from './auth.ts';
import {
  getDb,
  getUserLedgerSnapshot,
  rowToAccount,
  rowToAdjustment,
  rowToCategory,
  rowToDelivery,
  rowToFutureExpense,
  rowToLiability,
  rowToPlatform,
  rowToRepayment,
  rowToTransaction,
  rowToTransfer,
  runInImmediateTx,
} from './db.ts';
import {
  computeBundleTotals,
  detectAmbiguousMigrationMatches,
  verifyRelationshipIntegrity,
} from '../src/lib/conflictAndMigration.ts';
import {
  DELIVERY_STATUSES,
  ORDER_PAYMENT_STATUSES,
  isValidIsoDate,
  parseBackupJson,
} from '../src/lib/financeMath.ts';
import {
  CATEGORY_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  TRACKING_MAX_LENGTH,
} from '../src/lib/validation.ts';
import type {
  DeliveryStatus,
  ExpenseLinkMode,
  FinancialAccountKind,
  FutureExpenseStatus,
  InstitutionKey,
  LiabilityKind,
  MigrationVerificationReport,
  OrderPaymentStatus,
  RecordKind,
  ThemeMode,
  TransactionSubtype,
  TransactionType,
} from '../src/types/finance.ts';

interface SseSubscriber {
  sessionId: string;
  res: Response;
}

const sseSubscribers = new Map<string, Set<SseSubscriber>>();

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
const VALID_TX_SUBTYPES: readonly TransactionSubtype[] = ['standard', 'loan_proceeds', 'repayment_interest'];

function sendSseEvent(res: Response, eventName: string, payload: unknown): void {
  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export function publishLedgerChange(
  userId: string,
  seq: number,
  changedKinds: RecordKind[],
  sourceClientId?: string
): void {
  const subs = sseSubscribers.get(userId);
  if (!subs || subs.size === 0) return;
  const payload = {
    seq,
    changedKinds,
    sourceClientId: sourceClientId ?? null,
    updatedAt: new Date().toISOString(),
  };
  for (const sub of subs) {
    try {
      sendSseEvent(sub.res, 'ledger:changed', payload);
    } catch {
      // broken pipe will clean up on close
    }
  }
}

export function publishSessionRevoked(userId: string, exceptSessionId?: string, reason?: string): void {
  const subs = sseSubscribers.get(userId);
  if (!subs || subs.size === 0) return;
  for (const sub of subs) {
    if (exceptSessionId && sub.sessionId === exceptSessionId) continue;
    try {
      sendSseEvent(sub.res, 'session:revoked', {
        reason: reason ?? 'Session ended.',
      });
    } catch {
      // ignore
    }
  }
}

function rejectIfCrossUserPayload(body: Record<string, unknown>, authUserId: string, res: Response): boolean {
  if (
    (typeof body.userId === 'string' && body.userId !== authUserId) ||
    (typeof body.ownerId === 'string' && body.ownerId !== authUserId) ||
    (typeof body.user_id === 'string' && body.user_id !== authUserId)
  ) {
    res.status(403).json({
      error: 'Ownership mismatch: cannot access or assign records to another user.',
      code: 'FORBIDDEN_OWNERSHIP',
    });
    return true;
  }
  return false;
}

function bumpUserSeq(db: ReturnType<typeof getDb>, userId: string): number {
  db.prepare('UPDATE users SET sync_seq = sync_seq + 1 WHERE id = ?').run(userId);
  const row = db.prepare('SELECT sync_seq FROM users WHERE id = ?').get(userId) as { sync_seq: number } | undefined;
  return Number(row?.sync_seq ?? 1);
}

function validateSafeId(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > 100 || !/^[A-Za-z0-9_.-]+$/.test(trimmed)) return null;
  return trimmed;
}

function validateCustomImageDataUrl(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw Object.assign(new Error('Invalid account image.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    !/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) ||
    trimmed.length > 250_000
  ) {
    throw Object.assign(new Error('Account image must be a valid PNG, JPEG, or WebP under 180 KB.'), {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }
  return trimmed;
}

function validateAttachmentDataUrl(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw Object.assign(new Error('Invalid attachment image.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) ||
    trimmed.length > 3_500_000
  ) {
    throw Object.assign(new Error('Attachment must be a valid PNG, JPEG, or WebP image under 2.5 MB.'), {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  }
  return trimmed;
}

function assertOwnedAccount(db: ReturnType<typeof getDb>, userId: string, accountId: string): Record<string, unknown> {
  const acc = db
    .prepare('SELECT * FROM financial_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
    .get(userId, accountId) as Record<string, unknown> | undefined;
  if (!acc) {
    throw Object.assign(new Error('Selected funding account was not found.'), {
      statusCode: 400,
      code: 'INVALID_ACCOUNT',
    });
  }
  return acc;
}

function assertOwnedLiability(db: ReturnType<typeof getDb>, userId: string, liabilityId: string): Record<string, unknown> {
  const liab = db
    .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
    .get(userId, liabilityId) as Record<string, unknown> | undefined;
  if (!liab) {
    throw Object.assign(new Error('Selected PayLater or loan account was not found.'), {
      statusCode: 400,
      code: 'INVALID_LIABILITY',
    });
  }
  return liab;
}

function reconcileStandardTxEffect(
  db: ReturnType<typeof getDb>,
  userId: string,
  tx: {
    type: string;
    tx_subtype?: unknown;
    amount_centavos: unknown;
    account_id?: unknown;
    liability_id?: unknown;
  },
  sign: 1 | -1,
  now: string,
  touchedAccounts: Set<string>,
  touchedLiabilities: Set<string>
): void {
  const subtype = String(tx.tx_subtype || 'standard');
  if (subtype !== 'standard') return;
  const amount = Number(tx.amount_centavos);
  if (!Number.isSafeInteger(amount) || amount <= 0) return;

  const accountId = tx.account_id ? String(tx.account_id) : null;
  const liabilityId = tx.liability_id ? String(tx.liability_id) : null;

  if (accountId) {
    const delta = tx.type === 'income' ? sign * amount : -sign * amount;
    db.prepare(
      'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ? AND deleted_at IS NULL'
    ).run(delta, now, userId, accountId);
    touchedAccounts.add(accountId);
  } else if (liabilityId && tx.type === 'expense') {
    const delta = sign * amount;
    db.prepare(
      'UPDATE liability_accounts SET outstanding_centavos = MAX(0, outstanding_centavos + ?), version = version + 1, updated_at = ? WHERE user_id = ? AND id = ? AND deleted_at IS NULL'
    ).run(delta, now, userId, liabilityId);
    touchedLiabilities.add(liabilityId);
  }
}

export function registerLedgerAndSyncRoutes(app: Express): void {
  // Full snapshot read (strictly scoped to authenticated user)
  app.get('/api/ledger', requireAuth, (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const snapshot = getUserLedgerSnapshot(db, auth.user.id);
    if (!snapshot) {
      res.status(404).json({ error: 'Account not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json(snapshot);
  });

  // Direct single-record read (verifies ownership, denies cross-user access)
  app.get('/api/records/:kind/:id', requireAuth, (req, res) => {
    const auth = req.auth!;
    const kind = String(req.params.kind);
    const id = validateSafeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid record ID.', code: 'INVALID_ID' });
      return;
    }
    const db = getDb();
    let row: Record<string, unknown> | undefined;
    if (kind === 'transaction') {
      row = db
        .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToTransaction(row) });
        return;
      }
    } else if (kind === 'futureExpense') {
      row = db
        .prepare('SELECT * FROM future_expenses WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToFutureExpense(row) });
        return;
      }
    } else if (kind === 'delivery') {
      row = db
        .prepare('SELECT * FROM deliveries WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToDelivery(row) });
        return;
      }
    } else if (kind === 'category') {
      row = db
        .prepare('SELECT * FROM categories WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToCategory(row) });
        return;
      }
    } else if (kind === 'account') {
      row = db
        .prepare('SELECT * FROM financial_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToAccount(row) });
        return;
      }
    } else if (kind === 'liability') {
      row = db
        .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToLiability(row) });
        return;
      }
    } else if (kind === 'transfer') {
      row = db
        .prepare('SELECT * FROM fund_transfers WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToTransfer(row) });
        return;
      }
    } else if (kind === 'adjustment') {
      row = db
        .prepare('SELECT * FROM balance_adjustments WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToAdjustment(row) });
        return;
      }
    } else if (kind === 'repayment') {
      row = db
        .prepare('SELECT * FROM repayments WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToRepayment(row) });
        return;
      }
    } else if (kind === 'platform') {
      row = db
        .prepare('SELECT * FROM shopping_platforms WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
        .get(auth.user.id, id) as Record<string, unknown> | undefined;
      if (row) {
        res.json({ record: rowToPlatform(row) });
        return;
      }
    } else {
      res.status(400).json({ error: 'Unsupported record kind.', code: 'INVALID_KIND' });
      return;
    }
    res.status(404).json({ error: 'Record not found for this account.', code: 'NOT_FOUND' });
  });

  // Real-time Server-Sent Events stream scoped strictly to authenticated user
  app.get('/api/sync/stream', requireAuth, (req, res) => {
    const auth = req.auth!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sub: SseSubscriber = { sessionId: auth.sessionId, res };
    let set = sseSubscribers.get(auth.user.id);
    if (!set) {
      set = new Set();
      sseSubscribers.set(auth.user.id, set);
    }
    set.add(sub);

    const db = getDb();
    const seqRow = db.prepare('SELECT sync_seq FROM users WHERE id = ?').get(auth.user.id) as
      | { sync_seq: number }
      | undefined;
    sendSseEvent(res, 'connected', {
      userId: auth.user.id,
      seq: Number(seqRow?.sync_seq ?? 0),
    });

    const keepAlive = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        // ignore
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const userSubs = sseSubscribers.get(auth.user.id);
      if (userSubs) {
        userSubs.delete(sub);
        if (userSubs.size === 0) sseSubscribers.delete(auth.user.id);
      }
    });
  });

  /**
   * Idempotent, conflict-checked, balance-reconciling atomic mutation endpoint.
   */
  app.post('/api/sync/mutate', requireAuth, (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (rejectIfCrossUserPayload(body, auth.user.id, res)) return;

    const opId = validateSafeId(body.opId);
    const clientId = typeof body.clientId === 'string' ? body.clientId.slice(0, 80) : undefined;
    const ops = Array.isArray(body.operations) ? (body.operations as Record<string, unknown>[]) : null;

    if (!opId || !ops || ops.length === 0 || ops.length > 50) {
      res.status(400).json({ error: 'Invalid sync mutation payload.', code: 'INVALID_PAYLOAD' });
      return;
    }

    for (const op of ops) {
      if (rejectIfCrossUserPayload(op, auth.user.id, res)) return;
      if (op.payload && typeof op.payload === 'object') {
        if (rejectIfCrossUserPayload(op.payload as Record<string, unknown>, auth.user.id, res)) return;
      }
    }

    const db = getDb();

    const cached = db
      .prepare('SELECT response_json FROM idempotency_keys WHERE user_id = ? AND op_id = ?')
      .get(auth.user.id, opId) as { response_json: string } | undefined;
    if (cached) {
      res.json(JSON.parse(cached.response_json));
      return;
    }

    const now = new Date().toISOString();
    const changedKinds = new Set<RecordKind>();
    const results: unknown[] = [];
    const touchedAccounts = new Set<string>();
    const touchedLiabilities = new Set<string>();

    try {
      let seq = 0;
      runInImmediateTx(db, () => {
        for (const op of ops) {
          const kind = String(op.kind) as RecordKind;
          const action = String(op.action) as 'upsert' | 'delete';
          const recordId = validateSafeId(op.recordId);
          const expectedVersion =
            typeof op.expectedVersion === 'number' && Number.isInteger(op.expectedVersion)
              ? op.expectedVersion
              : undefined;
          const payload = (op.payload ?? {}) as Record<string, unknown>;

          if (!recordId && kind !== 'preferences' && kind !== 'profile') {
            throw Object.assign(new Error('Invalid recordId'), { statusCode: 400, code: 'INVALID_ID' });
          }

          if (kind === 'transaction') {
            changedKinds.add('transaction');
            const existing = db
              .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              if (existing.tx_subtype === 'repayment_interest' || existing.tx_subtype === 'loan_proceeds') {
                throw Object.assign(
                  new Error('Manage loan proceeds and repayment interest entries from Accounts & Financing.'),
                  { statusCode: 400, code: 'MANAGED_BY_FINANCING' }
                );
              }
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToTransaction(existing),
                    serverDeleted: false,
                  },
                });
              }

              reconcileStandardTxEffect(db, auth.user.id, existing as never, -1, now, touchedAccounts, touchedLiabilities);

              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE financial_transactions SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            // Upsert transaction
            const txType = payload.type as TransactionType;
            const txSubtype = (payload.txSubtype as TransactionSubtype) || 'standard';
            const description = typeof payload.description === 'string' ? payload.description.trim() : '';
            const amountCentavos = Number(payload.amountCentavos);
            const date = typeof payload.date === 'string' ? payload.date : '';
            const category = typeof payload.category === 'string' ? payload.category.trim() : '';
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';

            if (
              (txType !== 'income' && txType !== 'expense') ||
              !VALID_TX_SUBTYPES.includes(txSubtype) ||
              !description ||
              description.length > DESCRIPTION_MAX_LENGTH ||
              !Number.isSafeInteger(amountCentavos) ||
              amountCentavos <= 0 ||
              !isValidIsoDate(date) ||
              !category ||
              category.length > CATEGORY_MAX_LENGTH
            ) {
              throw Object.assign(new Error('Invalid transaction fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            if (existing && existing.deleted_at == null && (existing.tx_subtype === 'repayment_interest' || existing.tx_subtype === 'loan_proceeds')) {
              throw Object.assign(
                new Error('Manage loan proceeds and repayment interest entries from Accounts & Financing.'),
                { statusCode: 400, code: 'MANAGED_BY_FINANCING' }
              );
            }
            if (!existing && txSubtype !== 'standard') {
              throw Object.assign(new Error('Managed financing transactions are created automatically.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            const accountId = payload.accountId ? validateSafeId(payload.accountId) : null;
            const liabilityId = payload.liabilityId ? validateSafeId(payload.liabilityId) : null;
            if (payload.accountId && !accountId) {
              throw Object.assign(new Error('Invalid accountId.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
            }
            if (payload.liabilityId && !liabilityId) {
              throw Object.assign(new Error('Invalid liabilityId.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
            }
            if (accountId && liabilityId) {
              throw Object.assign(new Error('Choose either a funding account or a PayLater/Loan facility.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            let paymentMethod =
              typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
                ? payload.paymentMethod.trim().slice(0, 80)
                : null;
            if (accountId) {
              const acc = assertOwnedAccount(db, auth.user.id, accountId);
              paymentMethod = String(acc.name);
            } else if (liabilityId) {
              if (txType !== 'expense') {
                throw Object.assign(new Error('Income cannot be credited to a PayLater or loan liability.'), {
                  statusCode: 400,
                  code: 'VALIDATION_ERROR',
                });
              }
              const liab = assertOwnedLiability(db, auth.user.id, liabilityId);
              paymentMethod = String(liab.name);
            }

            const attachmentDataUrl = validateAttachmentDataUrl(payload.attachmentDataUrl);

            if (existing) {
              if (existing.deleted_at != null && expectedVersion !== undefined) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: null,
                    serverDeleted: true,
                  },
                });
              }
              if (
                existing.deleted_at == null &&
                expectedVersion !== undefined &&
                Number(existing.version) !== expectedVersion
              ) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToTransaction(existing),
                    serverDeleted: false,
                  },
                });
              }

              if (existing.deleted_at == null) {
                reconcileStandardTxEffect(
                  db,
                  auth.user.id,
                  existing as never,
                  -1,
                  now,
                  touchedAccounts,
                  touchedLiabilities
                );
              }

              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE financial_transactions
                SET type = ?, tx_subtype = ?, description = ?, amount_centavos = ?, date = ?, category = ?, notes = ?,
                    payment_method = ?, account_id = ?, liability_id = ?,
                    linked_delivery_id = ?, linked_future_expense_id = ?, attachment_data_url = ?, deleted_at = NULL,
                    version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                txType,
                txSubtype,
                description,
                amountCentavos,
                date,
                category,
                notes,
                paymentMethod,
                accountId,
                liabilityId,
                typeof payload.linkedDeliveryId === 'string' ? payload.linkedDeliveryId : null,
                typeof payload.linkedFutureExpenseId === 'string' ? payload.linkedFutureExpenseId : null,
                attachmentDataUrl,
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
              const updated = db
                .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              reconcileStandardTxEffect(
                db,
                auth.user.id,
                updated as never,
                1,
                now,
                touchedAccounts,
                touchedLiabilities
              );
              results.push({ kind, record: rowToTransaction(updated) });
            } else {
              const createdAt = typeof payload.createdAt === 'string' ? payload.createdAt : now;
              db.prepare(`
                INSERT INTO financial_transactions (
                  id, user_id, type, tx_subtype, description, amount_centavos, date, category, notes,
                  payment_method, account_id, liability_id,
                  linked_delivery_id, linked_future_expense_id, attachment_data_url, version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                txType,
                txSubtype,
                description,
                amountCentavos,
                date,
                category,
                notes,
                paymentMethod,
                accountId,
                liabilityId,
                typeof payload.linkedDeliveryId === 'string' ? payload.linkedDeliveryId : null,
                typeof payload.linkedFutureExpenseId === 'string' ? payload.linkedFutureExpenseId : null,
                attachmentDataUrl,
                createdAt,
                now
              );
              const inserted = db
                .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              reconcileStandardTxEffect(
                db,
                auth.user.id,
                inserted as never,
                1,
                now,
                touchedAccounts,
                touchedLiabilities
              );
              results.push({ kind, record: rowToTransaction(inserted) });
            }
          } else if (kind === 'account') {
            changedKinds.add('account');
            const existing = db
              .prepare('SELECT * FROM financial_accounts WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              const refTx = db
                .prepare(
                  'SELECT id FROM financial_transactions WHERE user_id = ? AND account_id = ? AND deleted_at IS NULL LIMIT 1'
                )
                .get(auth.user.id, recordId!);
              const refTr = db
                .prepare(
                  'SELECT id FROM fund_transfers WHERE user_id = ? AND (from_account_id = ? OR to_account_id = ?) AND deleted_at IS NULL LIMIT 1'
                )
                .get(auth.user.id, recordId!, recordId!);
              const refRep = db
                .prepare(
                  'SELECT id FROM repayments WHERE user_id = ? AND source_account_id = ? AND deleted_at IS NULL LIMIT 1'
                )
                .get(auth.user.id, recordId!);
              if (refTx || refTr || refRep) {
                throw Object.assign(
                  new Error('This account has linked records. Archive it instead so historical records stay intact.'),
                  { statusCode: 409, code: 'ACCOUNT_IN_USE' }
                );
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE financial_accounts SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const name = typeof payload.name === 'string' ? payload.name.trim() : '';
            const accKind = (payload.kind as FinancialAccountKind) || 'custom';
            const institutionKey = (payload.institutionKey as InstitutionKey) || 'custom';
            const balanceCentavos = Number(payload.balanceCentavos ?? 0);
            const iconKey = typeof payload.iconKey === 'string' ? payload.iconKey.slice(0, 40) : null;
            const color = typeof payload.color === 'string' ? payload.color.slice(0, 24) : null;
            const customImageDataUrl = validateCustomImageDataUrl(payload.customImageDataUrl);
            const archived = payload.archived ? 1 : 0;
            const sortOrder = Number.isInteger(payload.sortOrder) ? Number(payload.sortOrder) : 50;

            if (
              !name ||
              name.length > 60 ||
              !VALID_ACCOUNT_KINDS.includes(accKind) ||
              !VALID_INSTITUTION_KEYS.includes(institutionKey) ||
              !Number.isSafeInteger(balanceCentavos)
            ) {
              throw Object.assign(new Error('Invalid financial account fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            const dup = db
              .prepare(
                'SELECT id FROM financial_accounts WHERE user_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL AND id != ?'
              )
              .get(auth.user.id, name, recordId!);
            if (dup) {
              throw Object.assign(new Error('An account with this name already exists.'), {
                statusCode: 409,
                code: 'DUPLICATE_ACCOUNT',
              });
            }

            if (existing) {
              if (existing.deleted_at == null && expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToAccount(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE financial_accounts
                SET name = ?, kind = ?, institution_key = ?, icon_key = ?, color = ?,
                    custom_image_data_url = ?, archived = ?, sort_order = ?, deleted_at = NULL,
                    version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                name,
                accKind,
                institutionKey,
                iconKey,
                color,
                customImageDataUrl,
                archived,
                sortOrder,
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
            } else {
              db.prepare(`
                INSERT INTO financial_accounts (
                  id, user_id, name, kind, institution_key, balance_centavos, icon_key, color,
                  custom_image_data_url, archived, sort_order, version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                name,
                accKind,
                institutionKey,
                balanceCentavos,
                iconKey,
                color,
                customImageDataUrl,
                archived,
                sortOrder,
                now,
                now
              );
            }
            const saved = db
              .prepare('SELECT * FROM financial_accounts WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToAccount(saved) });
          } else if (kind === 'adjustment') {
            changedKinds.add('adjustment');
            changedKinds.add('account');
            if (action === 'delete') {
              throw Object.assign(new Error('Balance adjustments cannot be deleted directly; record a new adjustment.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }
            const accountId = validateSafeId(payload.accountId);
            const newBalanceCentavos = Number(payload.newBalanceCentavos);
            const date = typeof payload.date === 'string' ? payload.date : '';
            const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 240) : '';
            if (!accountId || !Number.isSafeInteger(newBalanceCentavos) || !isValidIsoDate(date)) {
              throw Object.assign(new Error('Invalid balance adjustment fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }
            const acc = assertOwnedAccount(db, auth.user.id, accountId);
            const previousBalanceCentavos = Number(acc.balance_centavos ?? 0);
            const deltaCentavos = newBalanceCentavos - previousBalanceCentavos;

            db.prepare(
              'UPDATE financial_accounts SET balance_centavos = ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
            ).run(newBalanceCentavos, now, auth.user.id, accountId);
            touchedAccounts.add(accountId);

            db.prepare(`
              INSERT INTO balance_adjustments (
                id, user_id, account_id, previous_balance_centavos, new_balance_centavos, delta_centavos,
                date, reason, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
            `).run(
              recordId!,
              auth.user.id,
              accountId,
              previousBalanceCentavos,
              newBalanceCentavos,
              deltaCentavos,
              date,
              reason || 'Manual balance reconciliation',
              now,
              now
            );
            const savedAdj = db
              .prepare('SELECT * FROM balance_adjustments WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToAdjustment(savedAdj) });
          } else if (kind === 'transfer') {
            changedKinds.add('transfer');
            changedKinds.add('account');
            const existing = db
              .prepare('SELECT * FROM fund_transfers WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              const oldAmt = Number(existing.amount_centavos);
              const oldFrom = String(existing.from_account_id);
              const oldTo = String(existing.to_account_id);
              db.prepare(
                'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldAmt, now, auth.user.id, oldFrom);
              db.prepare(
                'UPDATE financial_accounts SET balance_centavos = balance_centavos - ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldAmt, now, auth.user.id, oldTo);
              touchedAccounts.add(oldFrom);
              touchedAccounts.add(oldTo);

              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE fund_transfers SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const fromAccountId = validateSafeId(payload.fromAccountId);
            const toAccountId = validateSafeId(payload.toAccountId);
            const amountCentavos = Number(payload.amountCentavos);
            const date = typeof payload.date === 'string' ? payload.date : '';
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';
            const attachmentDataUrl = validateAttachmentDataUrl(payload.attachmentDataUrl);
            if (
              !fromAccountId ||
              !toAccountId ||
              fromAccountId === toAccountId ||
              !Number.isSafeInteger(amountCentavos) ||
              amountCentavos <= 0 ||
              !isValidIsoDate(date)
            ) {
              throw Object.assign(new Error('Invalid fund transfer fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }
            assertOwnedAccount(db, auth.user.id, fromAccountId);
            assertOwnedAccount(db, auth.user.id, toAccountId);

            if (existing && existing.deleted_at == null) {
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToTransfer(existing),
                    serverDeleted: false,
                  },
                });
              }
              const oldAmt = Number(existing.amount_centavos);
              const oldFrom = String(existing.from_account_id);
              const oldTo = String(existing.to_account_id);
              db.prepare(
                'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldAmt, now, auth.user.id, oldFrom);
              db.prepare(
                'UPDATE financial_accounts SET balance_centavos = balance_centavos - ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldAmt, now, auth.user.id, oldTo);
              touchedAccounts.add(oldFrom);
              touchedAccounts.add(oldTo);

              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE fund_transfers
                SET from_account_id = ?, to_account_id = ?, amount_centavos = ?, date = ?, notes = ?, attachment_data_url = ?, deleted_at = NULL, version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(fromAccountId, toAccountId, amountCentavos, date, notes, attachmentDataUrl, nextVer, now, auth.user.id, recordId!);
            } else {
              db.prepare(`
                INSERT INTO fund_transfers (
                  id, user_id, from_account_id, to_account_id, amount_centavos, date, notes, attachment_data_url, version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(recordId!, auth.user.id, fromAccountId, toAccountId, amountCentavos, date, notes, attachmentDataUrl, now, now);
            }

            db.prepare(
              'UPDATE financial_accounts SET balance_centavos = balance_centavos - ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
            ).run(amountCentavos, now, auth.user.id, fromAccountId);
            db.prepare(
              'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
            ).run(amountCentavos, now, auth.user.id, toAccountId);
            touchedAccounts.add(fromAccountId);
            touchedAccounts.add(toAccountId);

            const savedTransfer = db
              .prepare('SELECT * FROM fund_transfers WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToTransfer(savedTransfer) });
          } else if (kind === 'liability') {
            changedKinds.add('liability');
            const existing = db
              .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              const refRep = db
                .prepare('SELECT id FROM repayments WHERE user_id = ? AND liability_id = ? AND deleted_at IS NULL LIMIT 1')
                .get(auth.user.id, recordId!);
              const refTx = db
                .prepare(
                  "SELECT id FROM financial_transactions WHERE user_id = ? AND liability_id = ? AND tx_subtype = 'standard' AND deleted_at IS NULL LIMIT 1"
                )
                .get(auth.user.id, recordId!);
              if (refRep || refTx) {
                throw Object.assign(
                  new Error('This facility has recorded charges or repayments. Archive it instead.'),
                  { statusCode: 409, code: 'LIABILITY_IN_USE' }
                );
              }
              // Reverse initial loan proceeds deposit if applicable
              const proceedsTx = db
                .prepare(
                  "SELECT * FROM financial_transactions WHERE user_id = ? AND id = ? AND tx_subtype = 'loan_proceeds' AND deleted_at IS NULL"
                )
                .get(auth.user.id, `tx-loan-${recordId}`) as Record<string, unknown> | undefined;
              if (proceedsTx && proceedsTx.account_id) {
                const pAccId = String(proceedsTx.account_id);
                db.prepare(
                  'UPDATE financial_accounts SET balance_centavos = balance_centavos - ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
                ).run(Number(proceedsTx.amount_centavos), now, auth.user.id, pAccId);
                touchedAccounts.add(pAccId);
                db.prepare(
                  'UPDATE financial_transactions SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE user_id = ? AND id = ?'
                ).run(now, now, auth.user.id, `tx-loan-${recordId}`);
                changedKinds.add('transaction');
                results.push({ kind: 'transaction', id: `tx-loan-${recordId}`, deleted: true });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE liability_accounts SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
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
            const dueDate =
              typeof payload.dueDate === 'string' && payload.dueDate ? payload.dueDate : null;
            const installmentSummary =
              typeof payload.installmentSummary === 'string' && payload.installmentSummary.trim()
                ? payload.installmentSummary.trim().slice(0, 120)
                : null;
            const depositAccountId = payload.depositAccountId ? validateSafeId(payload.depositAccountId) : null;
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';
            const archived = payload.archived ? 1 : 0;

            if (
              !name ||
              name.length > 60 ||
              !VALID_LIABILITY_KINDS.includes(liabKind) ||
              !VALID_INSTITUTION_KEYS.includes(institutionKey) ||
              (creditLimitCentavos !== null && (!Number.isSafeInteger(creditLimitCentavos) || creditLimitCentavos <= 0)) ||
              !Number.isSafeInteger(originalPrincipalCentavos) ||
              originalPrincipalCentavos < 0 ||
              !Number.isSafeInteger(outstandingCentavos) ||
              outstandingCentavos < 0 ||
              !Number.isSafeInteger(repaidCentavos) ||
              repaidCentavos < 0 ||
              (dueDate !== null && !isValidIsoDate(dueDate))
            ) {
              throw Object.assign(new Error('Invalid financing/loan account fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            if (existing) {
              if (existing.deleted_at == null && expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToLiability(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE liability_accounts
                SET name = ?, credit_limit_centavos = ?, due_date = ?, installment_summary = ?,
                    notes = ?, archived = ?, deleted_at = NULL, version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                name,
                creditLimitCentavos,
                dueDate,
                installmentSummary,
                notes,
                archived,
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
            } else {
              let depositAccName: string | null = null;
              if (depositAccountId) {
                const depAcc = assertOwnedAccount(db, auth.user.id, depositAccountId);
                depositAccName = String(depAcc.name);
              }
              db.prepare(`
                INSERT INTO liability_accounts (
                  id, user_id, name, kind, institution_key, credit_limit_centavos,
                  original_principal_centavos, outstanding_centavos, repaid_centavos,
                  due_date, installment_summary, deposit_account_id, notes, archived,
                  version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                name,
                liabKind,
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
                now,
                now
              );

              if (liabKind === 'loan' && originalPrincipalCentavos > 0 && depositAccountId) {
                const proceedsDate =
                  typeof payload.proceedsDate === 'string' && isValidIsoDate(payload.proceedsDate)
                    ? payload.proceedsDate
                    : now.slice(0, 10);
                db.prepare(
                  'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
                ).run(originalPrincipalCentavos, now, auth.user.id, depositAccountId);
                touchedAccounts.add(depositAccountId);

                const loanTxId = `tx-loan-${recordId}`;
                db.prepare(`
                  INSERT INTO financial_transactions (
                    id, user_id, type, tx_subtype, description, amount_centavos, date, category, notes,
                    payment_method, account_id, liability_id, version, deleted_at, created_at, updated_at
                  ) VALUES (?, ?, 'income', 'loan_proceeds', ?, ?, ?, 'Loan Proceeds', ?, ?, ?, ?, 1, NULL, ?, ?)
                `).run(
                  loanTxId,
                  auth.user.id,
                  `Loan Proceeds: ${name}`,
                  originalPrincipalCentavos,
                  proceedsDate,
                  notes || 'Borrowed funds deposited (excluded from income)',
                  depositAccName,
                  depositAccountId,
                  recordId!,
                  now,
                  now
                );
                const insertedLoanTx = db
                  .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ?')
                  .get(auth.user.id, loanTxId) as Record<string, unknown>;
                changedKinds.add('transaction');
                results.push({ kind: 'transaction', record: rowToTransaction(insertedLoanTx) });
              }
            }

            const savedLiab = db
              .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToLiability(savedLiab) });
          } else if (kind === 'repayment') {
            changedKinds.add('repayment');
            changedKinds.add('account');
            changedKinds.add('liability');

            const existing = db
              .prepare('SELECT * FROM repayments WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            const reverseRepayment = (repRow: Record<string, unknown>) => {
              const oldSrc = String(repRow.source_account_id);
              const oldLiab = String(repRow.liability_id);
              const oldTotal = Number(repRow.total_centavos);
              const oldPrincipal = Number(repRow.principal_centavos);
              db.prepare(
                'UPDATE financial_accounts SET balance_centavos = balance_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldTotal, now, auth.user.id, oldSrc);
              db.prepare(
                'UPDATE liability_accounts SET outstanding_centavos = outstanding_centavos + ?, repaid_centavos = MAX(0, repaid_centavos - ?), version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(oldPrincipal, oldPrincipal, now, auth.user.id, oldLiab);
              touchedAccounts.add(oldSrc);
              touchedLiabilities.add(oldLiab);
            };

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToRepayment(existing),
                    serverDeleted: false,
                  },
                });
              }
              reverseRepayment(existing);
              if (existing.linked_interest_tx_id) {
                const intId = String(existing.linked_interest_tx_id);
                db.prepare(
                  'UPDATE financial_transactions SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE user_id = ? AND id = ?'
                ).run(now, now, auth.user.id, intId);
                changedKinds.add('transaction');
                results.push({ kind: 'transaction', id: intId, deleted: true });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE repayments SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const liabilityId = validateSafeId(payload.liabilityId);
            const sourceAccountId = validateSafeId(payload.sourceAccountId);
            const principalCentavos = Number(payload.principalCentavos ?? 0);
            const interestFeeCentavos = Number(payload.interestFeeCentavos ?? 0);
            const totalCentavos = principalCentavos + interestFeeCentavos;
            const date = typeof payload.date === 'string' ? payload.date : '';
            const referenceNumber =
              typeof payload.referenceNumber === 'string' && payload.referenceNumber.trim()
                ? payload.referenceNumber.trim().slice(0, TRACKING_MAX_LENGTH)
                : null;
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';

            if (
              !liabilityId ||
              !sourceAccountId ||
              !Number.isSafeInteger(principalCentavos) ||
              principalCentavos < 0 ||
              !Number.isSafeInteger(interestFeeCentavos) ||
              interestFeeCentavos < 0 ||
              totalCentavos <= 0 ||
              !isValidIsoDate(date)
            ) {
              throw Object.assign(new Error('Invalid repayment fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            const targetLiab = assertOwnedLiability(db, auth.user.id, liabilityId);
            const srcAcc = assertOwnedAccount(db, auth.user.id, sourceAccountId);

            if (existing && existing.deleted_at == null) {
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToRepayment(existing),
                    serverDeleted: false,
                  },
                });
              }
              reverseRepayment(existing);
            }

            // Apply repayment balances
            db.prepare(
              'UPDATE financial_accounts SET balance_centavos = balance_centavos - ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
            ).run(totalCentavos, now, auth.user.id, sourceAccountId);
            db.prepare(
              'UPDATE liability_accounts SET outstanding_centavos = MAX(0, outstanding_centavos - ?), repaid_centavos = repaid_centavos + ?, version = version + 1, updated_at = ? WHERE user_id = ? AND id = ?'
            ).run(principalCentavos, principalCentavos, now, auth.user.id, liabilityId);
            touchedAccounts.add(sourceAccountId);
            touchedLiabilities.add(liabilityId);

            let linkedInterestTxId: string | null = existing?.linked_interest_tx_id
              ? String(existing.linked_interest_tx_id)
              : null;
            if (interestFeeCentavos > 0) {
              linkedInterestTxId = linkedInterestTxId || `tx-int-${recordId}`;
              const existingIntTx = db
                .prepare('SELECT id FROM financial_transactions WHERE user_id = ? AND id = ?')
                .get(auth.user.id, linkedInterestTxId);
              const intDesc = `${String(targetLiab.name)} Interest & Fees`;
              if (existingIntTx) {
                db.prepare(`
                  UPDATE financial_transactions
                  SET description = ?, amount_centavos = ?, date = ?, category = 'Interest & Fees', notes = ?,
                      payment_method = ?, account_id = ?, liability_id = ?, linked_repayment_id = ?,
                      deleted_at = NULL, version = version + 1, updated_at = ?
                  WHERE user_id = ? AND id = ?
                `).run(
                  intDesc,
                  interestFeeCentavos,
                  date,
                  notes,
                  String(srcAcc.name),
                  sourceAccountId,
                  liabilityId,
                  recordId!,
                  now,
                  auth.user.id,
                  linkedInterestTxId
                );
              } else {
                db.prepare(`
                  INSERT INTO financial_transactions (
                    id, user_id, type, tx_subtype, description, amount_centavos, date, category, notes,
                    payment_method, account_id, liability_id, linked_repayment_id, version, deleted_at, created_at, updated_at
                  ) VALUES (?, ?, 'expense', 'repayment_interest', ?, ?, ?, 'Interest & Fees', ?, ?, ?, ?, ?, 1, NULL, ?, ?)
                `).run(
                  linkedInterestTxId,
                  auth.user.id,
                  intDesc,
                  interestFeeCentavos,
                  date,
                  notes,
                  String(srcAcc.name),
                  sourceAccountId,
                  liabilityId,
                  recordId!,
                  now,
                  now
                );
              }
              const savedInt = db
                .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND id = ?')
                .get(auth.user.id, linkedInterestTxId) as Record<string, unknown>;
              changedKinds.add('transaction');
              results.push({ kind: 'transaction', record: rowToTransaction(savedInt) });
            } else if (linkedInterestTxId) {
              db.prepare(
                'UPDATE financial_transactions SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE user_id = ? AND id = ?'
              ).run(now, now, auth.user.id, linkedInterestTxId);
              changedKinds.add('transaction');
              results.push({ kind: 'transaction', id: linkedInterestTxId, deleted: true });
              linkedInterestTxId = null;
            }

            if (existing) {
              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE repayments
                SET liability_id = ?, source_account_id = ?, principal_centavos = ?, interest_fee_centavos = ?,
                    total_centavos = ?, date = ?, reference_number = ?, notes = ?, linked_interest_tx_id = ?,
                    deleted_at = NULL, version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                liabilityId,
                sourceAccountId,
                principalCentavos,
                interestFeeCentavos,
                totalCentavos,
                date,
                referenceNumber,
                notes,
                linkedInterestTxId,
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
            } else {
              db.prepare(`
                INSERT INTO repayments (
                  id, user_id, liability_id, source_account_id, principal_centavos, interest_fee_centavos,
                  total_centavos, date, reference_number, notes, linked_interest_tx_id,
                  version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                liabilityId,
                sourceAccountId,
                principalCentavos,
                interestFeeCentavos,
                totalCentavos,
                date,
                referenceNumber,
                notes,
                linkedInterestTxId,
                now,
                now
              );
            }
            const savedRep = db
              .prepare('SELECT * FROM repayments WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToRepayment(savedRep) });
          } else if (kind === 'platform') {
            changedKinds.add('platform');
            const existing = db
              .prepare('SELECT * FROM shopping_platforms WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null || Number(existing.is_default) === 1) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE shopping_platforms SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const name = typeof payload.name === 'string' ? payload.name.trim() : '';
            const instKey = (payload.institutionKey as InstitutionKey) || 'custom';
            if (!name || name.length > 48) {
              throw Object.assign(new Error('Invalid shopping platform name.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }
            const dup = db
              .prepare(
                'SELECT id FROM shopping_platforms WHERE user_id = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL AND id != ?'
              )
              .get(auth.user.id, name, recordId!);
            if (dup) {
              throw Object.assign(new Error('This shopping platform already exists.'), {
                statusCode: 409,
                code: 'DUPLICATE_PLATFORM',
              });
            }
            if (existing) {
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE shopping_platforms SET name = ?, institution_key = ?, deleted_at = NULL, version = ?, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(name, instKey, nextVer, now, auth.user.id, recordId!);
            } else {
              db.prepare(`
                INSERT INTO shopping_platforms (id, user_id, name, institution_key, is_default, version, deleted_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(recordId!, auth.user.id, name, instKey, payload.isDefault ? 1 : 0, now, now);
            }
            const savedPlat = db
              .prepare('SELECT * FROM shopping_platforms WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToPlatform(savedPlat) });
          } else if (kind === 'futureExpense') {
            changedKinds.add('futureExpense');
            const existing = db
              .prepare('SELECT * FROM future_expenses WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToFutureExpense(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE future_expenses SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const description = typeof payload.description === 'string' ? payload.description.trim() : '';
            const expectedAmountCentavos = Number(payload.expectedAmountCentavos);
            const expectedPaymentDate = typeof payload.expectedPaymentDate === 'string' ? payload.expectedPaymentDate : '';
            const category = typeof payload.category === 'string' ? payload.category.trim() : '';
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';
            const status = payload.status as FutureExpenseStatus;
            const actualAmountCentavos =
              payload.actualAmountCentavos != null ? Number(payload.actualAmountCentavos) : null;
            const actualPaymentDate =
              typeof payload.actualPaymentDate === 'string' && payload.actualPaymentDate
                ? payload.actualPaymentDate
                : null;
            const paymentMethod =
              typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
                ? payload.paymentMethod.trim().slice(0, 80)
                : null;
            const accountId = payload.accountId ? validateSafeId(payload.accountId) : null;
            const liabilityId = payload.liabilityId ? validateSafeId(payload.liabilityId) : null;

            if (
              !description ||
              description.length > DESCRIPTION_MAX_LENGTH ||
              !Number.isSafeInteger(expectedAmountCentavos) ||
              expectedAmountCentavos <= 0 ||
              !isValidIsoDate(expectedPaymentDate) ||
              !category ||
              category.length > CATEGORY_MAX_LENGTH ||
              (status !== 'Pending' && status !== 'Paid' && status !== 'Cancelled') ||
              (actualAmountCentavos !== null && (!Number.isSafeInteger(actualAmountCentavos) || actualAmountCentavos <= 0)) ||
              (actualPaymentDate !== null && !isValidIsoDate(actualPaymentDate))
            ) {
              throw Object.assign(new Error('Invalid future expense fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            if (existing) {
              if (existing.deleted_at != null && expectedVersion !== undefined) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: null,
                    serverDeleted: true,
                  },
                });
              }
              if (existing.deleted_at == null && expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToFutureExpense(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE future_expenses
                SET description = ?, expected_amount_centavos = ?, expected_payment_date = ?, category = ?,
                    notes = ?, payment_method = ?, account_id = ?, liability_id = ?,
                    status = ?, actual_amount_centavos = ?, actual_payment_date = ?,
                    linked_expense_id = ?, linked_delivery_id = ?, deleted_at = NULL,
                    version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                description,
                expectedAmountCentavos,
                expectedPaymentDate,
                category,
                notes,
                paymentMethod,
                accountId,
                liabilityId,
                status,
                actualAmountCentavos,
                actualPaymentDate,
                typeof payload.linkedExpenseId === 'string' ? payload.linkedExpenseId : null,
                typeof payload.linkedDeliveryId === 'string' ? payload.linkedDeliveryId : null,
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
              const updated = db
                .prepare('SELECT * FROM future_expenses WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              results.push({ kind, record: rowToFutureExpense(updated) });
            } else {
              const createdAt = typeof payload.createdAt === 'string' ? payload.createdAt : now;
              db.prepare(`
                INSERT INTO future_expenses (
                  id, user_id, description, expected_amount_centavos, expected_payment_date, category,
                  notes, payment_method, account_id, liability_id,
                  status, actual_amount_centavos, actual_payment_date, linked_expense_id,
                  linked_delivery_id, version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                description,
                expectedAmountCentavos,
                expectedPaymentDate,
                category,
                notes,
                paymentMethod,
                accountId,
                liabilityId,
                status,
                actualAmountCentavos,
                actualPaymentDate,
                typeof payload.linkedExpenseId === 'string' ? payload.linkedExpenseId : null,
                typeof payload.linkedDeliveryId === 'string' ? payload.linkedDeliveryId : null,
                createdAt,
                now
              );
              const inserted = db
                .prepare('SELECT * FROM future_expenses WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              results.push({ kind, record: rowToFutureExpense(inserted) });
            }
          } else if (kind === 'delivery') {
            changedKinds.add('delivery');
            const existing = db
              .prepare('SELECT * FROM deliveries WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToDelivery(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE deliveries SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const itemName = typeof payload.itemName === 'string' ? payload.itemName.trim() : '';
            const amountCentavos = Number(payload.amountCentavos);
            const orderDate = typeof payload.orderDate === 'string' ? payload.orderDate : '';
            const expectedDeliveryDate =
              typeof payload.expectedDeliveryDate === 'string' ? payload.expectedDeliveryDate : '';
            const actualDeliveryDate =
              typeof payload.actualDeliveryDate === 'string' && payload.actualDeliveryDate
                ? payload.actualDeliveryDate
                : null;
            const status = payload.status as DeliveryStatus;
            const platform =
              typeof payload.platform === 'string' && payload.platform.trim()
                ? payload.platform.trim().slice(0, 48)
                : 'Shopee';
            const category =
              typeof payload.category === 'string' && payload.category.trim()
                ? payload.category.trim().slice(0, CATEGORY_MAX_LENGTH)
                : 'Shopping';
            const paymentMethod =
              typeof payload.paymentMethod === 'string' && payload.paymentMethod.trim()
                ? payload.paymentMethod.trim().slice(0, 80)
                : null;
            const accountId = payload.accountId ? validateSafeId(payload.accountId) : null;
            const liabilityId = payload.liabilityId ? validateSafeId(payload.liabilityId) : null;
            const orderPaymentStatus = (payload.orderPaymentStatus as OrderPaymentStatus) || 'Unpaid';
            const trackingNumber =
              typeof payload.trackingNumber === 'string' && payload.trackingNumber.trim()
                ? payload.trackingNumber.trim().slice(0, TRACKING_MAX_LENGTH)
                : null;
            const notes = typeof payload.notes === 'string' ? payload.notes.slice(0, NOTES_MAX_LENGTH) : '';
            const mode = (payload.expenseLinkMode as ExpenseLinkMode) || 'none';
            const linkToExpense = mode === 'actual' ? 1 : 0;

            if (
              !itemName ||
              itemName.length > DESCRIPTION_MAX_LENGTH ||
              !Number.isSafeInteger(amountCentavos) ||
              amountCentavos <= 0 ||
              !isValidIsoDate(orderDate) ||
              !isValidIsoDate(expectedDeliveryDate) ||
              (actualDeliveryDate !== null && !isValidIsoDate(actualDeliveryDate)) ||
              !DELIVERY_STATUSES.includes(status) ||
              !ORDER_PAYMENT_STATUSES.includes(orderPaymentStatus) ||
              (mode !== 'none' && mode !== 'actual' && mode !== 'future')
            ) {
              throw Object.assign(new Error('Invalid order & delivery fields.'), {
                statusCode: 400,
                code: 'VALIDATION_ERROR',
              });
            }

            if (existing) {
              if (existing.deleted_at != null && expectedVersion !== undefined) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: null,
                    serverDeleted: true,
                  },
                });
              }
              if (existing.deleted_at == null && expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId,
                    action,
                    clientDraft: payload,
                    serverRecord: rowToDelivery(existing),
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(`
                UPDATE deliveries
                SET item_name = ?, amount_centavos = ?, order_date = ?, expected_delivery_date = ?,
                    actual_delivery_date = ?, status = ?, platform = ?, category = ?,
                    payment_method = ?, account_id = ?, liability_id = ?, order_payment_status = ?,
                    tracking_number = ?, notes = ?,
                    link_to_expense = ?, expense_link_mode = ?, linked_expense_id = ?,
                    linked_future_expense_id = ?, provider = ?, deleted_at = NULL,
                    version = ?, updated_at = ?
                WHERE user_id = ? AND id = ?
              `).run(
                itemName,
                amountCentavos,
                orderDate,
                expectedDeliveryDate,
                actualDeliveryDate,
                status,
                platform,
                category,
                paymentMethod,
                accountId,
                liabilityId,
                orderPaymentStatus,
                trackingNumber,
                notes,
                linkToExpense,
                mode,
                typeof payload.linkedExpenseId === 'string' ? payload.linkedExpenseId : null,
                typeof payload.linkedFutureExpenseId === 'string' ? payload.linkedFutureExpenseId : null,
                typeof payload.provider === 'string' ? payload.provider : 'manual',
                nextVer,
                now,
                auth.user.id,
                recordId!
              );
              const updated = db
                .prepare('SELECT * FROM deliveries WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              results.push({ kind, record: rowToDelivery(updated) });
            } else {
              const createdAt = typeof payload.createdAt === 'string' ? payload.createdAt : now;
              db.prepare(`
                INSERT INTO deliveries (
                  id, user_id, item_name, amount_centavos, order_date, expected_delivery_date,
                  actual_delivery_date, status, platform, category, payment_method, account_id,
                  liability_id, order_payment_status, tracking_number, notes, link_to_expense,
                  expense_link_mode, linked_expense_id, linked_future_expense_id, provider,
                  version, deleted_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(
                recordId!,
                auth.user.id,
                itemName,
                amountCentavos,
                orderDate,
                expectedDeliveryDate,
                actualDeliveryDate,
                status,
                platform,
                category,
                paymentMethod,
                accountId,
                liabilityId,
                orderPaymentStatus,
                trackingNumber,
                notes,
                linkToExpense,
                mode,
                typeof payload.linkedExpenseId === 'string' ? payload.linkedExpenseId : null,
                typeof payload.linkedFutureExpenseId === 'string' ? payload.linkedFutureExpenseId : null,
                typeof payload.provider === 'string' ? payload.provider : 'manual',
                createdAt,
                now
              );
              const inserted = db
                .prepare('SELECT * FROM deliveries WHERE user_id = ? AND id = ?')
                .get(auth.user.id, recordId!) as Record<string, unknown>;
              results.push({ kind, record: rowToDelivery(inserted) });
            }
          } else if (kind === 'category') {
            changedKinds.add('category');
            const existing = db
              .prepare('SELECT * FROM categories WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown> | undefined;

            if (action === 'delete') {
              if (!existing || existing.deleted_at != null || Number(existing.is_default) === 1) {
                results.push({ kind, id: recordId, deleted: true });
                continue;
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE categories SET deleted_at = ?, updated_at = ?, version = ? WHERE user_id = ? AND id = ?'
              ).run(now, now, nextVer, auth.user.id, recordId!);
              results.push({ kind, id: recordId, deleted: true, version: nextVer });
              continue;
            }

            const name = typeof payload.name === 'string' ? payload.name.trim() : '';
            const type = payload.type as TransactionType;
            const icon = typeof payload.icon === 'string' && payload.icon.trim() ? payload.icon.trim().slice(0, 40) : null;
            const color = typeof payload.color === 'string' && payload.color.trim() ? payload.color.trim().slice(0, 24) : null;
            const archived = payload.archived ? 1 : 0;

            if (!name || name.length > CATEGORY_MAX_LENGTH || (type !== 'income' && type !== 'expense')) {
              throw Object.assign(new Error('Invalid category.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
            }
            const dup = db
              .prepare(
                'SELECT id FROM categories WHERE user_id = ? AND type = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL AND id != ?'
              )
              .get(auth.user.id, type, name, recordId!);
            if (dup) {
              throw Object.assign(new Error('This category already exists.'), {
                statusCode: 409,
                code: 'DUPLICATE_CATEGORY',
              });
            }
            if (existing) {
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE categories SET name = ?, type = ?, icon = ?, color = ?, archived = ?, deleted_at = NULL, version = ?, updated_at = ? WHERE user_id = ? AND id = ?'
              ).run(name, type, icon, color, archived, nextVer, now, auth.user.id, recordId!);
            } else {
              db.prepare(`
                INSERT INTO categories (id, user_id, name, type, is_default, icon, color, archived, version, deleted_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
              `).run(recordId!, auth.user.id, name, type, payload.isDefault ? 1 : 0, icon, color, archived, now, now);
            }
            const saved = db
              .prepare('SELECT * FROM categories WHERE user_id = ? AND id = ?')
              .get(auth.user.id, recordId!) as Record<string, unknown>;
            results.push({ kind, record: rowToCategory(saved) });
          } else if (kind === 'preferences') {
            changedKinds.add('preferences');
            const theme = (payload.theme as ThemeMode) || 'light';
            const budget =
              payload.monthlyBudgetCentavos == null ? null : Number(payload.monthlyBudgetCentavos);
            if (
              (theme !== 'light' && theme !== 'dark' && theme !== 'black') ||
              (budget !== null && (!Number.isSafeInteger(budget) || budget <= 0))
            ) {
              throw Object.assign(new Error('Invalid preferences.'), { statusCode: 400, code: 'VALIDATION_ERROR' });
            }
            const existing = db
              .prepare('SELECT * FROM tracker_preferences WHERE user_id = ?')
              .get(auth.user.id) as Record<string, unknown> | undefined;

            const hideAmounts =
              payload.hideAmounts !== undefined
                ? (Boolean(payload.hideAmounts) ? 1 : 0)
                : existing?.hide_amounts !== undefined
                  ? Number(existing.hide_amounts)
                  : 0;
            const sidebarCollapsed =
              payload.sidebarCollapsed !== undefined
                ? (Boolean(payload.sidebarCollapsed) ? 1 : 0)
                : existing?.sidebar_collapsed !== undefined
                  ? Number(existing.sidebar_collapsed)
                  : 0;
            const notificationsEnabled =
              payload.notificationsEnabled !== undefined
                ? (Boolean(payload.notificationsEnabled) ? 1 : 0)
                : existing?.notifications_enabled !== undefined
                  ? Number(existing.notifications_enabled)
                  : 0;
            let dashboardWidgetsJson: string | null = null;
            if (Array.isArray(payload.dashboardWidgets)) {
              dashboardWidgetsJson = JSON.stringify(payload.dashboardWidgets.map(String));
            } else if (existing?.dashboard_widgets_json) {
              dashboardWidgetsJson = String(existing.dashboard_widgets_json);
            }

            if (existing) {
              if (expectedVersion !== undefined && Number(existing.version) !== expectedVersion) {
                throw Object.assign(new Error('VERSION_CONFLICT'), {
                  statusCode: 409,
                  code: 'VERSION_CONFLICT',
                  conflict: {
                    kind,
                    recordId: 'preferences',
                    action,
                    clientDraft: payload,
                    serverRecord: {
                      theme: existing.theme,
                      monthlyBudgetCentavos: existing.monthly_budget_centavos,
                      hideAmounts: Boolean(existing.hide_amounts),
                      sidebarCollapsed: Boolean(existing.sidebar_collapsed),
                      dashboardWidgets: existing.dashboard_widgets_json ? JSON.parse(String(existing.dashboard_widgets_json)) : undefined,
                      notificationsEnabled: Boolean(existing.notifications_enabled),
                      version: Number(existing.version),
                    },
                    serverDeleted: false,
                  },
                });
              }
              const nextVer = Number(existing.version) + 1;
              db.prepare(
                'UPDATE tracker_preferences SET theme = ?, monthly_budget_centavos = ?, hide_amounts = ?, sidebar_collapsed = ?, dashboard_widgets_json = ?, notifications_enabled = ?, version = ?, updated_at = ? WHERE user_id = ?'
              ).run(theme, budget, hideAmounts, sidebarCollapsed, dashboardWidgetsJson, notificationsEnabled, nextVer, now, auth.user.id);
              results.push({
                kind,
                record: {
                  theme,
                  monthlyBudgetCentavos: budget,
                  hideAmounts: Boolean(hideAmounts),
                  sidebarCollapsed: Boolean(sidebarCollapsed),
                  dashboardWidgets: dashboardWidgetsJson ? JSON.parse(dashboardWidgetsJson) : undefined,
                  notificationsEnabled: Boolean(notificationsEnabled),
                  version: nextVer,
                  updatedAt: now,
                },
              });
            } else {
              db.prepare(
                'INSERT INTO tracker_preferences (user_id, theme, monthly_budget_centavos, hide_amounts, sidebar_collapsed, dashboard_widgets_json, notifications_enabled, defaults_seeded, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)'
              ).run(auth.user.id, theme, budget, hideAmounts, sidebarCollapsed, dashboardWidgetsJson, notificationsEnabled, now);
              results.push({
                kind,
                record: {
                  theme,
                  monthlyBudgetCentavos: budget,
                  hideAmounts: Boolean(hideAmounts),
                  sidebarCollapsed: Boolean(sidebarCollapsed),
                  dashboardWidgets: dashboardWidgetsJson ? JSON.parse(dashboardWidgetsJson) : undefined,
                  notificationsEnabled: Boolean(notificationsEnabled),
                  version: 1,
                  updatedAt: now,
                },
              });
            }
          } else {
            throw Object.assign(new Error('Unsupported operation kind.'), { statusCode: 400, code: 'INVALID_KIND' });
          }
        }

        for (const accId of touchedAccounts) {
          const accRow = db
            .prepare('SELECT * FROM financial_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
            .get(auth.user.id, accId) as Record<string, unknown> | undefined;
          if (accRow) {
            changedKinds.add('account');
            results.push({ kind: 'account', record: rowToAccount(accRow) });
          }
        }
        for (const liabId of touchedLiabilities) {
          const liabRow = db
            .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND id = ? AND deleted_at IS NULL')
            .get(auth.user.id, liabId) as Record<string, unknown> | undefined;
          if (liabRow) {
            changedKinds.add('liability');
            results.push({ kind: 'liability', record: rowToLiability(liabRow) });
          }
        }

        seq = bumpUserSeq(db, auth.user.id);
        const responseBody = { ok: true, seq, results };
        db.prepare(
          'INSERT INTO idempotency_keys (user_id, op_id, response_json, created_at) VALUES (?, ?, ?, ?)'
        ).run(auth.user.id, opId, JSON.stringify(responseBody), now);
      });

      const responseBody = { ok: true, seq, results };
      publishLedgerChange(auth.user.id, seq, Array.from(changedKinds), clientId);
      res.json(responseBody);
    } catch (err: unknown) {
      const e = err as { statusCode?: number; code?: string; message?: string; conflict?: unknown };
      const status = e.statusCode ?? 500;
      res.status(status).json({
        error: e.message || 'Failed to save changes to cloud.',
        code: e.code || 'SYNC_FAILED',
        conflict: e.conflict,
      });
    }
  });

  // Migration analysis: inspect ambiguous matches & destination cloud summary without mutating anything
  app.post('/api/migration/analyze', requireAuth, (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (rejectIfCrossUserPayload(body, auth.user.id, res)) return;

    let bundle;
    try {
      const rawBundle =
        body.bundle && typeof body.bundle === 'object' ? (body.bundle as Record<string, unknown>) : {};
      bundle = parseBackupJson(JSON.stringify({ ...rawBundle, version: 1 }));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid migration payload.',
        code: 'INVALID_MIGRATION_DATA',
      });
      return;
    }

    const db = getDb();
    const snapshot = getUserLedgerSnapshot(db, auth.user.id);
    if (!snapshot) {
      res.status(404).json({ error: 'Account not found.', code: 'NOT_FOUND' });
      return;
    }

    const ambiguousMatches = detectAmbiguousMigrationMatches(bundle, snapshot);
    const existingTxIds = new Set(snapshot.transactions.map((t) => t.id));
    const existingFeIds = new Set(snapshot.futureExpenses.map((f) => f.id));
    const existingDelIds = new Set(snapshot.deliveries.map((d) => d.id));

    res.json({
      destinationUser: snapshot.user,
      cloudExistingCounts: {
        transactions: snapshot.transactions.length,
        futureExpenses: snapshot.futureExpenses.length,
        deliveries: snapshot.deliveries.length,
        categories: snapshot.categories.length,
      },
      sourceCounts: {
        transactions: bundle.transactions.length,
        futureExpenses: bundle.futureExpenses.length,
        deliveries: bundle.deliveries.length,
        categories: bundle.categories.length,
      },
      sourceTotals: computeBundleTotals(bundle),
      alreadyImportedByIdCount:
        bundle.transactions.filter((t) => existingTxIds.has(t.id)).length +
        bundle.futureExpenses.filter((f) => existingFeIds.has(f.id)).length +
        bundle.deliveries.filter((d) => existingDelIds.has(d.id)).length,
      ambiguousMatches,
    });
  });

  // Resumable, idempotent migration import endpoint
  app.post('/api/migration/import', requireAuth, (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (rejectIfCrossUserPayload(body, auth.user.id, res)) return;

    const batchId = validateSafeId(body.batchId) || `mig_${crypto.randomUUID()}`;
    const sourceLabel = typeof body.sourceLabel === 'string' ? body.sourceLabel.slice(0, 80) : 'local-browser';
    const importBudget = Boolean(body.importBudget);
    const chunkIndex = typeof body.chunkIndex === 'number' ? body.chunkIndex : 0;
    const isFinalChunk = body.isFinalChunk !== false;
    const ambiguousDecisions =
      body.ambiguousDecisions && typeof body.ambiguousDecisions === 'object'
        ? (body.ambiguousDecisions as Record<string, 'skip' | 'import_as_new'>)
        : {};

    let bundle;
    try {
      const rawBundle =
        body.bundle && typeof body.bundle === 'object' ? (body.bundle as Record<string, unknown>) : {};
      bundle = parseBackupJson(JSON.stringify({ ...rawBundle, version: 1 }));
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid migration payload.',
        code: 'INVALID_MIGRATION_DATA',
      });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    let importedTx = 0;
    let importedFe = 0;
    let importedDel = 0;
    let importedCat = 0;
    let skippedById = 0;
    let ambiguousSkipped = 0;
    let seq = 0;

    runInImmediateTx(db, () => {
      const snapshot = getUserLedgerSnapshot(db, auth.user.id)!;
      const ambiguousList = detectAmbiguousMigrationMatches(bundle, snapshot);
      const ambiguousMap = new Map<string, string>();
      for (const a of ambiguousList) {
        const recId = String((a.localRecord as { id: string }).id);
        ambiguousMap.set(`${a.localKind}:${recId}`, ambiguousDecisions[`${a.localKind}:${recId}`] ?? 'skip');
      }

      for (const c of bundle.categories) {
        const existingByName = db
          .prepare(
            'SELECT id FROM categories WHERE user_id = ? AND type = ? AND LOWER(name) = LOWER(?) AND deleted_at IS NULL'
          )
          .get(auth.user.id, c.type, c.name);
        const existingById = db
          .prepare('SELECT id FROM categories WHERE user_id = ? AND id = ?')
          .get(auth.user.id, c.id);
        if (existingByName || existingById) continue;
        db.prepare(`
          INSERT INTO categories (id, user_id, name, type, is_default, icon, color, archived, migration_batch_id, version, deleted_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1, NULL, ?, ?)
        `).run(c.id, auth.user.id, c.name, c.type, c.isDefault ? 1 : 0, c.icon ?? null, c.color ?? null, batchId, now, now);
        importedCat += 1;
      }

      const txIdMap = new Map<string, string>();
      const feIdMap = new Map<string, string>();
      const delIdMap = new Map<string, string>();

      for (const tx of bundle.transactions) {
        const exists = db
          .prepare('SELECT id FROM financial_transactions WHERE user_id = ? AND id = ?')
          .get(auth.user.id, tx.id);
        if (exists) {
          txIdMap.set(tx.id, tx.id);
          skippedById += 1;
          continue;
        }
        const decision = ambiguousMap.get(`transaction:${tx.id}`);
        if (decision === 'skip') {
          ambiguousSkipped += 1;
          continue;
        }
        const finalId = decision === 'import_as_new' ? `tx-${crypto.randomUUID()}` : tx.id;
        txIdMap.set(tx.id, finalId);
      }

      for (const fe of bundle.futureExpenses) {
        const exists = db
          .prepare('SELECT id FROM future_expenses WHERE user_id = ? AND id = ?')
          .get(auth.user.id, fe.id);
        if (exists) {
          feIdMap.set(fe.id, fe.id);
          skippedById += 1;
          continue;
        }
        const decision = ambiguousMap.get(`futureExpense:${fe.id}`);
        if (decision === 'skip') {
          ambiguousSkipped += 1;
          continue;
        }
        const finalId = decision === 'import_as_new' ? `fexp-${crypto.randomUUID()}` : fe.id;
        feIdMap.set(fe.id, finalId);
      }

      for (const d of bundle.deliveries) {
        const exists = db
          .prepare('SELECT id FROM deliveries WHERE user_id = ? AND id = ?')
          .get(auth.user.id, d.id);
        if (exists) {
          delIdMap.set(d.id, d.id);
          skippedById += 1;
          continue;
        }
        const decision = ambiguousMap.get(`delivery:${d.id}`);
        if (decision === 'skip') {
          ambiguousSkipped += 1;
          continue;
        }
        const finalId = decision === 'import_as_new' ? `del-${crypto.randomUUID()}` : d.id;
        delIdMap.set(d.id, finalId);
      }

      const insertTx = db.prepare(`
        INSERT INTO financial_transactions (
          id, user_id, type, tx_subtype, description, amount_centavos, date, category, notes,
          payment_method, linked_delivery_id, linked_future_expense_id, migration_batch_id,
          version, deleted_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'standard', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
      `);
      for (const tx of bundle.transactions) {
        const finalId = txIdMap.get(tx.id);
        if (!finalId) continue;
        const already = db
          .prepare('SELECT id FROM financial_transactions WHERE user_id = ? AND id = ?')
          .get(auth.user.id, finalId);
        if (already) continue;
        insertTx.run(
          finalId,
          auth.user.id,
          tx.type,
          tx.description,
          tx.amountCentavos,
          tx.date,
          tx.category,
          tx.notes,
          tx.paymentMethod ?? null,
          tx.linkedDeliveryId ? (delIdMap.get(tx.linkedDeliveryId) ?? tx.linkedDeliveryId) : null,
          tx.linkedFutureExpenseId ? (feIdMap.get(tx.linkedFutureExpenseId) ?? tx.linkedFutureExpenseId) : null,
          batchId,
          tx.createdAt,
          tx.updatedAt
        );
        importedTx += 1;
      }

      const insertFe = db.prepare(`
        INSERT INTO future_expenses (
          id, user_id, description, expected_amount_centavos, expected_payment_date, category,
          notes, status, actual_amount_centavos, actual_payment_date, linked_expense_id,
          linked_delivery_id, migration_batch_id, version, deleted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
      `);
      for (const fe of bundle.futureExpenses) {
        const finalId = feIdMap.get(fe.id);
        if (!finalId) continue;
        const already = db
          .prepare('SELECT id FROM future_expenses WHERE user_id = ? AND id = ?')
          .get(auth.user.id, finalId);
        if (already) continue;
        insertFe.run(
          finalId,
          auth.user.id,
          fe.description,
          fe.expectedAmountCentavos,
          fe.expectedPaymentDate,
          fe.category,
          fe.notes,
          fe.status,
          fe.actualAmountCentavos ?? null,
          fe.actualPaymentDate ?? null,
          fe.linkedExpenseId ? (txIdMap.get(fe.linkedExpenseId) ?? fe.linkedExpenseId) : null,
          fe.linkedDeliveryId ? (delIdMap.get(fe.linkedDeliveryId) ?? fe.linkedDeliveryId) : null,
          batchId,
          fe.createdAt,
          fe.updatedAt
        );
        importedFe += 1;
      }

      const insertDel = db.prepare(`
        INSERT INTO deliveries (
          id, user_id, item_name, amount_centavos, order_date, expected_delivery_date,
          actual_delivery_date, status, platform, category, payment_method, order_payment_status,
          tracking_number, notes, link_to_expense,
          expense_link_mode, linked_expense_id, linked_future_expense_id, provider,
          migration_batch_id, version, deleted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
      `);
      for (const d of bundle.deliveries) {
        const finalId = delIdMap.get(d.id);
        if (!finalId) continue;
        const already = db
          .prepare('SELECT id FROM deliveries WHERE user_id = ? AND id = ?')
          .get(auth.user.id, finalId);
        if (already) continue;
        insertDel.run(
          finalId,
          auth.user.id,
          d.itemName,
          d.amountCentavos,
          d.orderDate,
          d.expectedDeliveryDate,
          d.actualDeliveryDate ?? null,
          d.status,
          d.platform || 'Shopee',
          d.category || 'Shopping',
          d.paymentMethod ?? null,
          d.orderPaymentStatus || (d.linkedExpenseId ? 'Paid' : 'Unpaid'),
          d.trackingNumber ?? null,
          d.notes,
          d.linkToExpense ? 1 : 0,
          d.expenseLinkMode,
          d.linkedExpenseId ? (txIdMap.get(d.linkedExpenseId) ?? d.linkedExpenseId) : null,
          d.linkedFutureExpenseId ? (feIdMap.get(d.linkedFutureExpenseId) ?? d.linkedFutureExpenseId) : null,
          d.provider,
          batchId,
          d.createdAt,
          d.updatedAt
        );
        importedDel += 1;
      }

      if (importBudget && bundle.preferences.monthlyBudgetCentavos != null) {
        db.prepare(
          'UPDATE tracker_preferences SET monthly_budget_centavos = ?, version = version + 1, updated_at = ? WHERE user_id = ?'
        ).run(bundle.preferences.monthlyBudgetCentavos, now, auth.user.id);
      }

      const sourceTotals = computeBundleTotals(bundle);
      const totalItems =
        bundle.transactions.length + bundle.futureExpenses.length + bundle.deliveries.length + bundle.categories.length;
      const importedTotal = importedTx + importedFe + importedDel + importedCat;

      const existingBatch = db
        .prepare('SELECT * FROM migration_batches WHERE user_id = ? AND batch_id = ?')
        .get(auth.user.id, batchId) as Record<string, unknown> | undefined;

      if (existingBatch) {
        db.prepare(`
          UPDATE migration_batches
          SET imported_items = imported_items + ?,
              skipped_by_id = skipped_by_id + ?,
              ambiguous_skipped = ambiguous_skipped + ?,
              status = ?,
              updated_at = ?
          WHERE user_id = ? AND batch_id = ?
        `).run(
          importedTotal,
          skippedById,
          ambiguousSkipped,
          isFinalChunk ? 'completed' : 'in_progress',
          now,
          auth.user.id,
          batchId
        );
      } else {
        db.prepare(`
          INSERT INTO migration_batches (
            batch_id, user_id, source_label, total_items, imported_items, skipped_by_id,
            ambiguous_skipped, status, source_summary_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          batchId,
          auth.user.id,
          sourceLabel,
          totalItems,
          importedTotal,
          skippedById,
          ambiguousSkipped,
          isFinalChunk ? 'completed' : 'in_progress',
          JSON.stringify({
            counts: {
              transactions: bundle.transactions.length,
              futureExpenses: bundle.futureExpenses.length,
              deliveries: bundle.deliveries.length,
              categories: bundle.categories.length,
            },
            totals: sourceTotals,
          }),
          now,
          now
        );
      }

      seq = bumpUserSeq(db, auth.user.id);
    });

    publishLedgerChange(auth.user.id, seq, ['transaction', 'futureExpense', 'delivery', 'category', 'preferences']);
    res.json({
      ok: true,
      batchId,
      chunkIndex,
      status: isFinalChunk ? 'completed' : 'in_progress',
      importedCounts: {
        transactions: importedTx,
        futureExpenses: importedFe,
        deliveries: importedDel,
        categories: importedCat,
      },
      skippedById,
      ambiguousSkipped,
      seq,
    });
  });

  // Authoritative backend verification check comparing source batch expectations against actual SQLite rows
  app.get('/api/migration/:batchId/verify', requireAuth, (req, res) => {
    const auth = req.auth!;
    const batchId = validateSafeId(req.params.batchId);
    if (!batchId) {
      res.status(400).json({ error: 'Invalid batch ID.', code: 'INVALID_ID' });
      return;
    }
    const db = getDb();
    const batch = db
      .prepare('SELECT * FROM migration_batches WHERE user_id = ? AND batch_id = ?')
      .get(auth.user.id, batchId) as Record<string, unknown> | undefined;
    if (!batch) {
      res.status(404).json({ error: 'Migration batch not found.', code: 'NOT_FOUND' });
      return;
    }

    const sourceSummary = JSON.parse(String(batch.source_summary_json)) as {
      counts: { transactions: number; futureExpenses: number; deliveries: number; categories: number };
      totals: { incomeCentavos: number; expenseCentavos: number; futureExpectedCentavos: number; deliveryCentavos: number };
    };

    const snapshot = getUserLedgerSnapshot(db, auth.user.id)!;
    const batchTx = (
      db
        .prepare('SELECT * FROM financial_transactions WHERE user_id = ? AND migration_batch_id = ? AND deleted_at IS NULL')
        .all(auth.user.id, batchId) as Record<string, unknown>[]
    ).map(rowToTransaction);
    const batchFe = (
      db
        .prepare('SELECT * FROM future_expenses WHERE user_id = ? AND migration_batch_id = ? AND deleted_at IS NULL')
        .all(auth.user.id, batchId) as Record<string, unknown>[]
    ).map(rowToFutureExpense);
    const batchDel = (
      db
        .prepare('SELECT * FROM deliveries WHERE user_id = ? AND migration_batch_id = ? AND deleted_at IS NULL')
        .all(auth.user.id, batchId) as Record<string, unknown>[]
    ).map(rowToDelivery);
    const batchCatCount = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM categories WHERE user_id = ? AND migration_batch_id = ? AND deleted_at IS NULL')
        .get(auth.user.id, batchId) as { cnt: number }
    ).cnt;

    const batchTotals = computeBundleTotals({
      transactions: batchTx,
      futureExpenses: batchFe,
      deliveries: batchDel,
    });
    const relationshipsIntact = verifyRelationshipIntegrity(snapshot);
    const skippedById = Number(batch.skipped_by_id ?? 0);
    const ambiguousSkipped = Number(batch.ambiguous_skipped ?? 0);

    const verified =
      batch.status === 'completed' &&
      relationshipsIntact &&
      (skippedById > 0 ||
        ambiguousSkipped > 0 ||
        (batchTx.length === sourceSummary.counts.transactions &&
          batchFe.length === sourceSummary.counts.futureExpenses &&
          batchDel.length === sourceSummary.counts.deliveries &&
          batchTotals.incomeCentavos === sourceSummary.totals.incomeCentavos &&
          batchTotals.expenseCentavos === sourceSummary.totals.expenseCentavos &&
          batchTotals.futureExpectedCentavos === sourceSummary.totals.futureExpectedCentavos &&
          batchTotals.deliveryCentavos === sourceSummary.totals.deliveryCentavos));

    const report: MigrationVerificationReport = {
      batchId,
      status: batch.status as 'in_progress' | 'completed',
      sourceCounts: sourceSummary.counts,
      cloudCounts: {
        transactions: snapshot.transactions.length,
        futureExpenses: snapshot.futureExpenses.length,
        deliveries: snapshot.deliveries.length,
        categories: snapshot.categories.length,
      },
      sourceTotals: sourceSummary.totals,
      cloudTotalsForBatch: batchTotals,
      relationshipsIntact,
      verified,
      importedCounts: {
        transactions: batchTx.length,
        futureExpenses: batchFe.length,
        deliveries: batchDel.length,
        categories: Number(batchCatCount),
      },
      skippedByIdCount: skippedById,
      ambiguousSkippedCount: ambiguousSkipped,
    };

    res.json(report);
  });
}
