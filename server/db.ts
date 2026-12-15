import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
} from '../src/lib/financeMath.ts';
import type {
  BalanceAdjustmentRecord,
  CategoryRecord,
  DeliveryRecord,
  DeliveryStatus,
  ExpenseLinkMode,
  FinancialAccountKind,
  FinancialAccountRecord,
  FundTransferRecord,
  FutureExpenseRecord,
  FutureExpenseStatus,
  InstitutionKey,
  LiabilityAccountRecord,
  LiabilityKind,
  OrderPaymentStatus,
  RepaymentRecord,
  ShoppingPlatformRecord,
  ThemeMode,
  TrackerPreferences,
  TransactionRecord,
  TransactionSubtype,
  TransactionType,
  UserProfile,
} from '../src/types/finance.ts';

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
  }
  return path.resolve(process.cwd(), '.data', 'kwartako.db');
}

function ensureColumnExists(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username_normalized TEXT NOT NULL UNIQUE,
      username_display TEXT NOT NULL,
      tracker_owner_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      token_version INTEGER NOT NULL DEFAULT 1,
      sync_seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      token_version INTEGER NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS financial_accounts (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('cash', 'bank', 'ewallet', 'custom')),
      institution_key TEXT NOT NULL DEFAULT 'custom',
      balance_centavos INTEGER NOT NULL DEFAULT 0,
      icon_key TEXT,
      color TEXT,
      custom_image_data_url TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_acc_user_sort ON financial_accounts(user_id, sort_order, name);

    CREATE TABLE IF NOT EXISTS liability_accounts (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('paylater', 'loan')),
      institution_key TEXT NOT NULL DEFAULT 'custom',
      credit_limit_centavos INTEGER,
      original_principal_centavos INTEGER NOT NULL DEFAULT 0,
      outstanding_centavos INTEGER NOT NULL DEFAULT 0,
      repaid_centavos INTEGER NOT NULL DEFAULT 0,
      due_date TEXT,
      installment_summary TEXT,
      deposit_account_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_liab_user ON liability_accounts(user_id, kind);

    CREATE TABLE IF NOT EXISTS fund_transfers (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_account_id TEXT NOT NULL,
      to_account_id TEXT NOT NULL,
      amount_centavos INTEGER NOT NULL CHECK(amount_centavos > 0),
      date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_transfer_user_date ON fund_transfers(user_id, date);

    CREATE TABLE IF NOT EXISTS balance_adjustments (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL,
      previous_balance_centavos INTEGER NOT NULL,
      new_balance_centavos INTEGER NOT NULL,
      delta_centavos INTEGER NOT NULL,
      date TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_adj_user_date ON balance_adjustments(user_id, date);

    CREATE TABLE IF NOT EXISTS repayments (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      liability_id TEXT NOT NULL,
      source_account_id TEXT NOT NULL,
      principal_centavos INTEGER NOT NULL CHECK(principal_centavos >= 0),
      interest_fee_centavos INTEGER NOT NULL DEFAULT 0 CHECK(interest_fee_centavos >= 0),
      total_centavos INTEGER NOT NULL CHECK(total_centavos > 0),
      date TEXT NOT NULL,
      reference_number TEXT,
      notes TEXT NOT NULL DEFAULT '',
      linked_interest_tx_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_rep_user_date ON repayments(user_id, date);

    CREATE TABLE IF NOT EXISTS shopping_platforms (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      institution_key TEXT DEFAULT 'custom',
      is_default INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS financial_transactions (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
      tx_subtype TEXT NOT NULL DEFAULT 'standard',
      description TEXT NOT NULL,
      amount_centavos INTEGER NOT NULL CHECK(amount_centavos > 0),
      date TEXT NOT NULL,
      category TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      payment_method TEXT,
      account_id TEXT,
      liability_id TEXT,
      linked_delivery_id TEXT,
      linked_future_expense_id TEXT,
      linked_repayment_id TEXT,
      migration_batch_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON financial_transactions(user_id, date);

    CREATE TABLE IF NOT EXISTS future_expenses (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      expected_amount_centavos INTEGER NOT NULL CHECK(expected_amount_centavos > 0),
      expected_payment_date TEXT NOT NULL,
      category TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      payment_method TEXT,
      account_id TEXT,
      liability_id TEXT,
      status TEXT NOT NULL CHECK(status IN ('Pending', 'Paid', 'Cancelled')),
      actual_amount_centavos INTEGER,
      actual_payment_date TEXT,
      linked_expense_id TEXT,
      linked_delivery_id TEXT,
      migration_batch_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_fe_user_date ON future_expenses(user_id, expected_payment_date);

    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      amount_centavos INTEGER NOT NULL CHECK(amount_centavos > 0),
      order_date TEXT NOT NULL,
      expected_delivery_date TEXT NOT NULL,
      actual_delivery_date TEXT,
      status TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'Shopee',
      category TEXT NOT NULL DEFAULT 'Shopping',
      payment_method TEXT,
      account_id TEXT,
      liability_id TEXT,
      order_payment_status TEXT NOT NULL DEFAULT 'Unpaid',
      tracking_number TEXT,
      notes TEXT NOT NULL DEFAULT '',
      link_to_expense INTEGER NOT NULL DEFAULT 0,
      expense_link_mode TEXT NOT NULL DEFAULT 'none',
      linked_expense_id TEXT,
      linked_future_expense_id TEXT,
      provider TEXT NOT NULL DEFAULT 'manual',
      migration_batch_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_del_user_date ON deliveries(user_id, expected_delivery_date);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
      is_default INTEGER NOT NULL DEFAULT 0,
      icon TEXT,
      color TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      migration_batch_id TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS tracker_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme TEXT NOT NULL DEFAULT 'light',
      monthly_budget_centavos INTEGER,
      defaults_seeded INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      op_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, op_id)
    );

    CREATE TABLE IF NOT EXISTS migration_batches (
      batch_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_label TEXT NOT NULL,
      total_items INTEGER NOT NULL,
      imported_items INTEGER NOT NULL DEFAULT 0,
      skipped_by_id INTEGER NOT NULL DEFAULT 0,
      ambiguous_skipped INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK(status IN ('in_progress', 'completed')),
      source_summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, batch_id)
    );
  `);

  // Safe idempotent schema migrations for pre-existing databases
  ensureColumnExists(db, 'financial_transactions', 'tx_subtype', "TEXT NOT NULL DEFAULT 'standard'");
  ensureColumnExists(db, 'financial_transactions', 'payment_method', 'TEXT');
  ensureColumnExists(db, 'financial_transactions', 'account_id', 'TEXT');
  ensureColumnExists(db, 'financial_transactions', 'liability_id', 'TEXT');
  ensureColumnExists(db, 'financial_transactions', 'linked_repayment_id', 'TEXT');

  ensureColumnExists(db, 'future_expenses', 'payment_method', 'TEXT');
  ensureColumnExists(db, 'future_expenses', 'account_id', 'TEXT');
  ensureColumnExists(db, 'future_expenses', 'liability_id', 'TEXT');

  ensureColumnExists(db, 'deliveries', 'platform', "TEXT NOT NULL DEFAULT 'Shopee'");
  ensureColumnExists(db, 'deliveries', 'category', "TEXT NOT NULL DEFAULT 'Shopping'");
  ensureColumnExists(db, 'deliveries', 'payment_method', 'TEXT');
  ensureColumnExists(db, 'deliveries', 'account_id', 'TEXT');
  ensureColumnExists(db, 'deliveries', 'liability_id', 'TEXT');
  ensureColumnExists(db, 'deliveries', 'order_payment_status', "TEXT NOT NULL DEFAULT 'Unpaid'");

  ensureColumnExists(db, 'categories', 'icon', 'TEXT');
  ensureColumnExists(db, 'categories', 'color', 'TEXT');
  ensureColumnExists(db, 'categories', 'archived', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumnExists(db, 'financial_transactions', 'attachment_data_url', 'TEXT');
  ensureColumnExists(db, 'fund_transfers', 'attachment_data_url', 'TEXT');

  ensureColumnExists(db, 'tracker_preferences', 'defaults_seeded', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'tracker_preferences', 'hide_amounts', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'tracker_preferences', 'sidebar_collapsed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumnExists(db, 'tracker_preferences', 'dashboard_widgets_json', 'TEXT');
  ensureColumnExists(db, 'tracker_preferences', 'notifications_enabled', 'INTEGER NOT NULL DEFAULT 0');

  dbInstance = db;
  return db;
}

export function resetDbForTests(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function runInImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export function ensureUserFinancialDefaults(db: DatabaseSync, userId: string, now: string): void {
  const pref = db
    .prepare('SELECT defaults_seeded FROM tracker_preferences WHERE user_id = ?')
    .get(userId) as { defaults_seeded?: number } | undefined;

  if (pref && Number(pref.defaults_seeded ?? 0) === 1) {
    return;
  }

  const accCount = Number(
    (
      db.prepare('SELECT COUNT(*) AS cnt FROM financial_accounts WHERE user_id = ?').get(userId) as {
        cnt: number;
      }
    ).cnt
  );
  if (accCount === 0) {
    const insertAcc = db.prepare(`
      INSERT OR IGNORE INTO financial_accounts (
        id, user_id, name, kind, institution_key, balance_centavos, icon_key, color,
        archived, sort_order, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)
    `);
    for (const a of buildDefaultAccounts(now)) {
      insertAcc.run(
        a.id,
        userId,
        a.name,
        a.kind,
        a.institutionKey,
        a.balanceCentavos,
        a.iconKey ?? null,
        a.color ?? null,
        a.sortOrder,
        now,
        now
      );
    }
  }

  const liabCount = Number(
    (
      db.prepare('SELECT COUNT(*) AS cnt FROM liability_accounts WHERE user_id = ?').get(userId) as {
        cnt: number;
      }
    ).cnt
  );
  if (liabCount === 0) {
    const insertLiab = db.prepare(`
      INSERT OR IGNORE INTO liability_accounts (
        id, user_id, name, kind, institution_key, credit_limit_centavos,
        original_principal_centavos, outstanding_centavos, repaid_centavos,
        notes, archived, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
    `);
    for (const l of buildDefaultLiabilities(now)) {
      insertLiab.run(
        l.id,
        userId,
        l.name,
        l.kind,
        l.institutionKey,
        l.creditLimitCentavos ?? null,
        l.originalPrincipalCentavos,
        l.outstandingCentavos,
        l.repaidCentavos,
        l.notes,
        now,
        now
      );
    }
  }

  const platCount = Number(
    (
      db.prepare('SELECT COUNT(*) AS cnt FROM shopping_platforms WHERE user_id = ?').get(userId) as {
        cnt: number;
      }
    ).cnt
  );
  if (platCount === 0) {
    const insertPlat = db.prepare(`
      INSERT OR IGNORE INTO shopping_platforms (
        id, user_id, name, institution_key, is_default, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of buildDefaultPlatforms(now)) {
      insertPlat.run(p.id, userId, p.name, p.institutionKey ?? 'custom', p.isDefault ? 1 : 0, now, now);
    }
  }

  // Ensure Interest & Fees category exists for existing accounts
  const hasInterestCat = db
    .prepare(
      "SELECT id FROM categories WHERE user_id = ? AND type = 'expense' AND LOWER(name) = 'interest & fees' AND deleted_at IS NULL"
    )
    .get(userId);
  if (!hasInterestCat) {
    db.prepare(`
      INSERT OR IGNORE INTO categories (id, user_id, name, type, is_default, icon, color, archived, version, created_at, updated_at)
      VALUES ('default-exp-interest', ?, 'Interest & Fees', 'expense', 1, 'credit-card', '#B45309', 0, 1, ?, ?)
    `).run(userId, now, now);
  }

  if (pref) {
    db.prepare('UPDATE tracker_preferences SET defaults_seeded = 1 WHERE user_id = ?').run(userId);
  }
}

export function seedUserDefaults(db: DatabaseSync, userId: string, now: string): void {
  const defaults = buildDefaultCategories();
  const insertCat = db.prepare(`
    INSERT INTO categories (id, user_id, name, type, is_default, icon, color, archived, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
  `);
  for (const c of defaults) {
    insertCat.run(
      c.id,
      userId,
      c.name,
      c.type,
      c.isDefault ? 1 : 0,
      c.icon ?? null,
      c.color ?? null,
      now,
      now
    );
  }
  db.prepare(`
    INSERT INTO tracker_preferences (user_id, theme, monthly_budget_centavos, defaults_seeded, version, updated_at)
    VALUES (?, 'light', NULL, 0, 1, ?)
  `).run(userId, now);

  ensureUserFinancialDefaults(db, userId, now);
}

export function rowToUserProfile(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    username: String(row.username_display),
    usernameNormalized: String(row.username_normalized),
    trackerOwnerName: String(row.tracker_owner_name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToAccount(row: Record<string, unknown>): FinancialAccountRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as FinancialAccountKind,
    institutionKey: (row.institution_key as InstitutionKey) || 'custom',
    balanceCentavos: Number(row.balance_centavos ?? 0),
    iconKey: row.icon_key ? String(row.icon_key) : undefined,
    color: row.color ? String(row.color) : undefined,
    customImageDataUrl: row.custom_image_data_url ? String(row.custom_image_data_url) : undefined,
    archived: Boolean(row.archived),
    sortOrder: Number(row.sort_order ?? 0),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToLiability(row: Record<string, unknown>): LiabilityAccountRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as LiabilityKind,
    institutionKey: (row.institution_key as InstitutionKey) || 'custom',
    creditLimitCentavos: row.credit_limit_centavos != null ? Number(row.credit_limit_centavos) : null,
    originalPrincipalCentavos: Number(row.original_principal_centavos ?? 0),
    outstandingCentavos: Number(row.outstanding_centavos ?? 0),
    repaidCentavos: Number(row.repaid_centavos ?? 0),
    dueDate: row.due_date ? String(row.due_date) : undefined,
    installmentSummary: row.installment_summary ? String(row.installment_summary) : undefined,
    depositAccountId: row.deposit_account_id ? String(row.deposit_account_id) : undefined,
    notes: String(row.notes ?? ''),
    archived: Boolean(row.archived),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToTransfer(row: Record<string, unknown>): FundTransferRecord {
  return {
    id: String(row.id),
    fromAccountId: String(row.from_account_id),
    toAccountId: String(row.to_account_id),
    amountCentavos: Number(row.amount_centavos),
    date: String(row.date),
    notes: String(row.notes ?? ''),
    attachmentDataUrl: row.attachment_data_url ? String(row.attachment_data_url) : undefined,
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToAdjustment(row: Record<string, unknown>): BalanceAdjustmentRecord {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    previousBalanceCentavos: Number(row.previous_balance_centavos),
    newBalanceCentavos: Number(row.new_balance_centavos),
    deltaCentavos: Number(row.delta_centavos),
    date: String(row.date),
    reason: String(row.reason ?? ''),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToRepayment(row: Record<string, unknown>): RepaymentRecord {
  return {
    id: String(row.id),
    liabilityId: String(row.liability_id),
    sourceAccountId: String(row.source_account_id),
    principalCentavos: Number(row.principal_centavos ?? 0),
    interestFeeCentavos: Number(row.interest_fee_centavos ?? 0),
    totalCentavos: Number(row.total_centavos),
    date: String(row.date),
    referenceNumber: row.reference_number ? String(row.reference_number) : undefined,
    notes: String(row.notes ?? ''),
    linkedInterestTxId: row.linked_interest_tx_id ? String(row.linked_interest_tx_id) : undefined,
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToPlatform(row: Record<string, unknown>): ShoppingPlatformRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    institutionKey: row.institution_key ? (String(row.institution_key) as InstitutionKey) : 'custom',
    isDefault: Boolean(row.is_default),
    version: Number(row.version ?? 1),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToTransaction(row: Record<string, unknown>): TransactionRecord {
  return {
    id: String(row.id),
    type: row.type as TransactionType,
    txSubtype: (row.tx_subtype as TransactionSubtype) || 'standard',
    description: String(row.description),
    amountCentavos: Number(row.amount_centavos),
    date: String(row.date),
    category: String(row.category),
    notes: String(row.notes ?? ''),
    paymentMethod: row.payment_method ? String(row.payment_method) : undefined,
    accountId: row.account_id ? String(row.account_id) : undefined,
    liabilityId: row.liability_id ? String(row.liability_id) : undefined,
    linkedDeliveryId: row.linked_delivery_id ? String(row.linked_delivery_id) : undefined,
    linkedFutureExpenseId: row.linked_future_expense_id ? String(row.linked_future_expense_id) : undefined,
    linkedRepaymentId: row.linked_repayment_id ? String(row.linked_repayment_id) : undefined,
    attachmentDataUrl: row.attachment_data_url ? String(row.attachment_data_url) : undefined,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToFutureExpense(row: Record<string, unknown>): FutureExpenseRecord {
  return {
    id: String(row.id),
    description: String(row.description),
    expectedAmountCentavos: Number(row.expected_amount_centavos),
    expectedPaymentDate: String(row.expected_payment_date),
    category: String(row.category),
    notes: String(row.notes ?? ''),
    paymentMethod: row.payment_method ? String(row.payment_method) : undefined,
    accountId: row.account_id ? String(row.account_id) : undefined,
    liabilityId: row.liability_id ? String(row.liability_id) : undefined,
    status: row.status as FutureExpenseStatus,
    actualAmountCentavos: row.actual_amount_centavos != null ? Number(row.actual_amount_centavos) : undefined,
    actualPaymentDate: row.actual_payment_date ? String(row.actual_payment_date) : undefined,
    linkedExpenseId: row.linked_expense_id ? String(row.linked_expense_id) : undefined,
    linkedDeliveryId: row.linked_delivery_id ? String(row.linked_delivery_id) : undefined,
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToDelivery(row: Record<string, unknown>): DeliveryRecord {
  return {
    id: String(row.id),
    itemName: String(row.item_name),
    amountCentavos: Number(row.amount_centavos),
    orderDate: String(row.order_date),
    expectedDeliveryDate: String(row.expected_delivery_date),
    actualDeliveryDate: row.actual_delivery_date ? String(row.actual_delivery_date) : undefined,
    status: row.status as DeliveryStatus,
    platform: row.platform ? String(row.platform) : 'Shopee',
    category: row.category ? String(row.category) : 'Shopping',
    paymentMethod: row.payment_method ? String(row.payment_method) : undefined,
    accountId: row.account_id ? String(row.account_id) : undefined,
    liabilityId: row.liability_id ? String(row.liability_id) : undefined,
    orderPaymentStatus: (row.order_payment_status as OrderPaymentStatus) || (row.linked_expense_id ? 'Paid' : 'Unpaid'),
    trackingNumber: row.tracking_number ? String(row.tracking_number) : undefined,
    notes: String(row.notes ?? ''),
    linkToExpense: Boolean(row.link_to_expense),
    expenseLinkMode: (row.expense_link_mode as ExpenseLinkMode) ?? 'none',
    linkedExpenseId: row.linked_expense_id ? String(row.linked_expense_id) : undefined,
    linkedFutureExpenseId: row.linked_future_expense_id ? String(row.linked_future_expense_id) : undefined,
    provider: String(row.provider ?? 'manual'),
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function rowToCategory(row: Record<string, unknown>): CategoryRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type as TransactionType,
    isDefault: Boolean(row.is_default),
    icon: row.icon ? String(row.icon) : undefined,
    color: row.color ? String(row.color) : undefined,
    archived: Boolean(row.archived),
    version: Number(row.version),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getUserLedgerSnapshot(db: DatabaseSync, userId: string) {
  const userRow = db
    .prepare(
      'SELECT id, username_normalized, username_display, tracker_owner_name, sync_seq, created_at, updated_at FROM users WHERE id = ?'
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!userRow) return null;

  ensureUserFinancialDefaults(db, userId, new Date().toISOString());

  const txRows = db
    .prepare(
      'SELECT * FROM financial_transactions WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC'
    )
    .all(userId) as Record<string, unknown>[];

  const feRows = db
    .prepare(
      'SELECT * FROM future_expenses WHERE user_id = ? AND deleted_at IS NULL ORDER BY expected_payment_date ASC, created_at DESC'
    )
    .all(userId) as Record<string, unknown>[];

  const delRows = db
    .prepare(
      'SELECT * FROM deliveries WHERE user_id = ? AND deleted_at IS NULL ORDER BY expected_delivery_date ASC, created_at DESC'
    )
    .all(userId) as Record<string, unknown>[];

  const catRows = db
    .prepare('SELECT * FROM categories WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_default DESC, name ASC')
    .all(userId) as Record<string, unknown>[];

  const accRows = db
    .prepare(
      'SELECT * FROM financial_accounts WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC'
    )
    .all(userId) as Record<string, unknown>[];

  const liabRows = db
    .prepare('SELECT * FROM liability_accounts WHERE user_id = ? AND deleted_at IS NULL ORDER BY kind DESC, created_at ASC')
    .all(userId) as Record<string, unknown>[];

  const transferRows = db
    .prepare('SELECT * FROM fund_transfers WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC')
    .all(userId) as Record<string, unknown>[];

  const adjRows = db
    .prepare(
      'SELECT * FROM balance_adjustments WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC'
    )
    .all(userId) as Record<string, unknown>[];

  const repRows = db
    .prepare('SELECT * FROM repayments WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC')
    .all(userId) as Record<string, unknown>[];

  const platRows = db
    .prepare(
      'SELECT * FROM shopping_platforms WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_default DESC, name ASC'
    )
    .all(userId) as Record<string, unknown>[];

  const prefRow = db
    .prepare(
      'SELECT theme, monthly_budget_centavos, hide_amounts, sidebar_collapsed, dashboard_widgets_json, notifications_enabled, version, updated_at FROM tracker_preferences WHERE user_id = ?'
    )
    .get(userId) as Record<string, unknown> | undefined;

  let dashboardWidgets: import('../src/types/finance.ts').DashboardWidgetId[] | undefined;
  if (prefRow?.dashboard_widgets_json) {
    try {
      const parsed = JSON.parse(String(prefRow.dashboard_widgets_json));
      if (Array.isArray(parsed)) {
        dashboardWidgets = parsed as import('../src/types/finance.ts').DashboardWidgetId[];
      }
    } catch {
      // ignore parse errors
    }
  }

  const preferences: TrackerPreferences = prefRow
    ? {
        theme: (prefRow.theme as ThemeMode) || 'light',
        monthlyBudgetCentavos:
          prefRow.monthly_budget_centavos != null ? Number(prefRow.monthly_budget_centavos) : null,
        hideAmounts: Boolean(prefRow.hide_amounts),
        sidebarCollapsed: Boolean(prefRow.sidebar_collapsed),
        dashboardWidgets,
        notificationsEnabled: Boolean(prefRow.notifications_enabled),
        version: Number(prefRow.version ?? 1),
        updatedAt: String(prefRow.updated_at),
      }
    : { theme: 'light', monthlyBudgetCentavos: null, version: 1 };

  return {
    user: rowToUserProfile(userRow),
    transactions: txRows.map(rowToTransaction),
    futureExpenses: feRows.map(rowToFutureExpense),
    deliveries: delRows.map(rowToDelivery),
    categories: catRows.map(rowToCategory),
    accounts: accRows.map(rowToAccount),
    liabilities: liabRows.map(rowToLiability),
    transfers: transferRows.map(rowToTransfer),
    adjustments: adjRows.map(rowToAdjustment),
    repayments: repRows.map(rowToRepayment),
    platforms: platRows.map(rowToPlatform),
    preferences,
    serverSeq: Number(userRow.sync_seq ?? 0),
  };
}
