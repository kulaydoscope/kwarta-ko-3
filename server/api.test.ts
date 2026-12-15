import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import { clearRateLimitsForTests } from './auth.ts';
import { getDb, resetDbForTests } from './db.ts';

let baseUrl = '';
let serverHandle: import('node:http').Server | null = null;
let tempDbFile = '';

async function apiReq(
  pathname: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'KwartaKo',
    ...(options.headers ?? {}),
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  process.env.NODE_ENV = 'production';
  tempDbFile = path.join(os.tmpdir(), `kwartako-test-${process.pid}-${Date.now()}.db`);
  process.env.DATABASE_PATH = tempDbFile;
  resetDbForTests();

  const { createApp } = await import('../server.ts');
  const app = await createApp();
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  serverHandle = srv;
  const addr = srv.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

beforeEach(() => {
  clearRateLimitsForTests();
});

after(async () => {
  if (serverHandle) {
    await new Promise<void>((resolve) => serverHandle!.close(() => resolve()));
  }
  resetDbForTests();
  try {
    if (tempDbFile && fs.existsSync(tempDbFile)) fs.unlinkSync(tempDbFile);
    if (tempDbFile && fs.existsSync(`${tempDbFile}-wal`)) fs.unlinkSync(`${tempDbFile}-wal`);
    if (tempDbFile && fs.existsSync(`${tempDbFile}-shm`)) fs.unlinkSync(`${tempDbFile}-shm`);
  } catch {
    // ignore cleanup failures
  }
});

test('AC-01 & AC-02: username-only registration, atomic duplicate protection, and no credential exposure', async () => {
  const reg1 = await apiReq('/api/auth/register', {
    method: 'POST',
    body: {
      username: '  Maria_Clara  ',
      password: 'Password123',
      trackerOwnerName: 'Maria Home Ledger',
    },
  });
  assert.equal(reg1.status, 201);
  assert.ok(reg1.data.user.id.startsWith('usr_'));
  assert.equal(reg1.data.user.username, 'Maria_Clara');
  assert.equal(reg1.data.user.usernameNormalized, 'maria_clara');
  assert.equal(reg1.data.user.trackerOwnerName, 'Maria Home Ledger');
  assert.equal(reg1.data.user.password_hash, undefined);
  assert.equal(reg1.data.user.passwordHash, undefined);

  const setCookie = reg1.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.includes('kwartako_session='));
  assert.ok(setCookie.includes('HttpOnly'));

  // Case-insensitive duplicate rejection
  const dup = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'MARIA_CLARA', password: 'Password123' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'USERNAME_TAKEN');

  // Simultaneous concurrent registration race for the same normalized username
  const [raceA, raceB] = await Promise.all([
    apiReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'RaceUser01', password: 'Password123' },
    }),
    apiReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'raceuser01', password: 'Password123' },
    }),
  ]);
  const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);

  // Verify DB contains exactly one record for raceuser01
  const db = getDb();
  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE username_normalized = 'raceuser01'")
    .get() as { cnt: number };
  assert.equal(Number(countRow.cnt), 1);

  // Password hash is stored exclusively in users.password_hash as Argon2id, never plaintext
  const userRow = db
    .prepare("SELECT password_hash FROM users WHERE username_normalized = 'maria_clara'")
    .get() as { password_hash: string };
  assert.ok(userRow.password_hash.startsWith('$argon2id$'));
});

test('AC-03 & AC-04: login validation, rate limiting, and session revocation on logout', async () => {
  await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'login_tester', password: 'Password123' },
  });

  const badPw = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'login_tester', password: 'WrongPassword99' },
  });
  assert.equal(badPw.status, 401);
  assert.equal(badPw.data.code, 'INVALID_CREDENTIALS');

  const noUser = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'missing_user_999', password: 'Password123' },
  });
  assert.equal(noUser.status, 401);
  assert.equal(noUser.data.code, 'INVALID_CREDENTIALS');

  const good = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: '  LOGIN_TESTER  ', password: 'Password123' },
  });
  assert.equal(good.status, 200);
  const token = good.data.token as string;
  assert.ok(token);

  const sessCheck = await apiReq('/api/auth/session', { token });
  assert.equal(sessCheck.status, 200);
  assert.equal(sessCheck.data.authenticated, true);

  const logout = await apiReq('/api/auth/logout', { method: 'POST', token });
  assert.equal(logout.status, 200);

  const afterLogoutLedger = await apiReq('/api/ledger', { token });
  assert.equal(afterLogoutLedger.status, 401);

  // Rate-limit check after 12 attempts for the same username
  for (let i = 0; i < 12; i++) {
    await apiReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'login_tester', password: 'WrongPassword99' },
    });
  }
  const throttled = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'login_tester', password: 'Password123' },
  });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.data.code, 'RATE_LIMITED');
});

test('AC-05 & AC-06: username change preserves userId/records & password change revokes other sessions', async () => {
  const reg = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'original_name', password: 'Password123' },
  });
  assert.equal(reg.status, 201);
  const userId = reg.data.user.id as string;
  const session1Token = reg.data.token as string;

  // Create a transaction under original_name
  const txId = 'tx-persist-1';
  const mut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: session1Token,
    body: {
      opId: 'op-init-1',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: txId,
          payload: {
            type: 'income',
            description: 'Freelance Payout',
            amountCentavos: 250000,
            date: '2026-04-09',
            category: 'Freelance Income',
            notes: 'Keep across rename',
          },
        },
      ],
    },
  });
  assert.equal(mut.status, 200);

  // Log in second device session
  const login2 = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'original_name', password: 'Password123' },
  });
  assert.equal(login2.status, 200);
  const session2Token = login2.data.token as string;

  // Change username
  const rename = await apiReq('/api/account/change-username', {
    method: 'POST',
    token: session1Token,
    body: { newUsername: 'renamed_handle', currentPassword: 'Password123' },
  });
  assert.equal(rename.status, 200);
  assert.equal(rename.data.user.id, userId);
  assert.equal(rename.data.user.username, 'renamed_handle');

  // Old username login fails
  const oldLogin = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'original_name', password: 'Password123' },
  });
  assert.equal(oldLogin.status, 401);

  // New username login succeeds and sees exact same record & userId
  const newLogin = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username: 'renamed_handle', password: 'Password123' },
  });
  assert.equal(newLogin.status, 200);
  assert.equal(newLogin.data.user.id, userId);

  const ledger = await apiReq('/api/ledger', { token: newLogin.data.token });
  assert.equal(ledger.status, 200);
  assert.equal(ledger.data.transactions.length, 1);
  assert.equal(ledger.data.transactions[0].id, txId);

  // Change password from session1 -> must revoke session2 immediately
  const pwChange = await apiReq('/api/account/change-password', {
    method: 'POST',
    token: session1Token,
    body: {
      currentPassword: 'Password123',
      newPassword: 'NewSecurePassword99',
      revokeAllSessions: false,
    },
  });
  assert.equal(pwChange.status, 200);
  assert.equal(pwChange.data.signedOutCurrent, false);
  const rotatedToken = pwChange.data.token as string;

  // Session 2 and old session1 token must both be rejected
  const s2After = await apiReq('/api/ledger', { token: session2Token });
  assert.equal(s2After.status, 401);
  const s1OldAfter = await apiReq('/api/ledger', { token: session1Token });
  assert.equal(s1OldAfter.status, 401);
  const rotatedCheck = await apiReq('/api/ledger', { token: rotatedToken });
  assert.equal(rotatedCheck.status, 200);
});

test('AC-10, AC-14 & AC-18: account isolation, optimistic conflict detection, and validation rollback', async () => {
  const userA = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'isolated_a', password: 'Password123', trackerOwnerName: 'User A Private' },
  });
  const userB = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'isolated_b', password: 'Password123', trackerOwnerName: 'User B Private' },
  });
  const tokenA = userA.data.token as string;
  const tokenB = userB.data.token as string;

  // User A creates a record
  const createA = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-a-1',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-private-a',
          payload: {
            type: 'expense',
            description: 'A Private Coffee',
            amountCentavos: 18500,
            date: '2026-04-10',
            category: 'Food & Dining',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(createA.status, 200);

  // Idempotent retry with same opId returns ok without bumping version
  const replayA = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-a-1',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-private-a',
          payload: {
            type: 'expense',
            description: 'A Private Coffee',
            amountCentavos: 18500,
            date: '2026-04-10',
            category: 'Food & Dining',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(replayA.status, 200);
  assert.equal(replayA.data.results[0].record.version, 1);

  // User B cannot read User A's ledger or direct record ID
  const ledgerB = await apiReq('/api/ledger', { token: tokenB });
  assert.equal(ledgerB.status, 200);
  assert.equal(ledgerB.data.transactions.length, 0);
  assert.equal(ledgerB.data.user.trackerOwnerName, 'User B Private');

  const directReadB = await apiReq('/api/records/transaction/tx-private-a', { token: tokenB });
  assert.equal(directReadB.status, 404);

  // Spoofed userId / ownerId on write rejected with 403
  const spoofB = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenB,
    body: {
      opId: 'op-spoof-1',
      userId: userA.data.user.id,
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-spoof',
          payload: {
            type: 'expense',
            description: 'Spoof',
            amountCentavos: 1000,
            date: '2026-04-10',
            category: 'Shopping',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(spoofB.status, 403);
  assert.equal(spoofB.data.code, 'FORBIDDEN_OWNERSHIP');

  // Optimistic conflict detection (AC-14)
  const updateV2 = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-a-2',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-private-a',
          expectedVersion: 1,
          payload: {
            type: 'expense',
            description: 'A Private Coffee Updated On Device 1',
            amountCentavos: 19500,
            date: '2026-04-10',
            category: 'Food & Dining',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(updateV2.status, 200);
  assert.equal(updateV2.data.results[0].record.version, 2);

  // Stale device sends expectedVersion: 1 -> 409 VERSION_CONFLICT
  const staleConflict = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-a-3',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-private-a',
          expectedVersion: 1,
          payload: {
            type: 'expense',
            description: 'Stale Device Edit',
            amountCentavos: 22000,
            date: '2026-04-10',
            category: 'Food & Dining',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(staleConflict.status, 409);
  assert.equal(staleConflict.data.code, 'VERSION_CONFLICT');
  assert.equal(staleConflict.data.conflict.serverRecord.description, 'A Private Coffee Updated On Device 1');

  // Invalid write returns 400 and does not corrupt DB (AC-18)
  const invalidMut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-a-invalid',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-bad',
          payload: {
            type: 'expense',
            description: 'Bad Negative',
            amountCentavos: -500,
            date: '2026-04-10',
            category: 'Food & Dining',
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(invalidMut.status, 400);
  assert.equal(invalidMut.data.code, 'VALIDATION_ERROR');
});

test('AC-15, AC-16 & AC-17: controlled migration analysis, idempotent import, relationship preservation, and verification', async () => {
  const reg = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'migrator_ph', password: 'Password123' },
  });
  const token = reg.data.token as string;
  const now = '2026-04-01T08:00:00.000Z';

  const legacyBundle = {
    version: 1,
    exportedAt: now,
    sourceName: 'indexeddb',
    transactions: [
      {
        id: 'legacy-inc-1',
        type: 'income',
        description: 'March Salary',
        amountCentavos: 4500000,
        date: '2026-03-30',
        category: 'Monthly Salary',
        notes: 'Payroll',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'legacy-exp-1',
        type: 'expense',
        description: 'Shopee Desk Lamp',
        amountCentavos: 89950,
        date: '2026-04-02',
        category: 'Shopping',
        notes: 'Linked delivery',
        linkedDeliveryId: 'legacy-del-1',
        createdAt: now,
        updatedAt: now,
      },
    ],
    futureExpenses: [
      {
        id: 'legacy-fe-1',
        description: 'Water Utility',
        expectedAmountCentavos: 65000,
        expectedPaymentDate: '2026-04-18',
        category: 'Bills & Utilities',
        notes: '',
        status: 'Pending',
        createdAt: now,
        updatedAt: now,
      },
    ],
    deliveries: [
      {
        id: 'legacy-del-1',
        itemName: 'Shopee Desk Lamp',
        amountCentavos: 89950,
        orderDate: '2026-04-02',
        expectedDeliveryDate: '2026-04-07',
        status: 'In Transit',
        notes: '',
        linkToExpense: true,
        expenseLinkMode: 'actual',
        linkedExpenseId: 'legacy-exp-1',
        provider: 'manual',
        createdAt: now,
        updatedAt: now,
      },
    ],
    categories: [
      { id: 'legacy-cat-1', name: 'Pets', type: 'expense', isDefault: false },
    ],
    preferences: { theme: 'light', monthlyBudgetCentavos: 2500000 },
  };

  // Analyze read-only
  const analyze = await apiReq('/api/migration/analyze', {
    method: 'POST',
    token,
    body: { bundle: legacyBundle },
  });
  assert.equal(analyze.status, 200);
  assert.equal(analyze.data.destinationUser.id, reg.data.user.id);
  assert.equal(analyze.data.sourceCounts.transactions, 2);
  assert.equal(analyze.data.sourceTotals.incomeCentavos, 4500000);
  assert.equal(analyze.data.ambiguousMatches.length, 0);

  // Import batch
  const batchId = 'mig_batch_test_1';
  const imported = await apiReq('/api/migration/import', {
    method: 'POST',
    token,
    body: {
      batchId,
      sourceLabel: 'indexeddb-test',
      importBudget: true,
      bundle: legacyBundle,
    },
  });
  assert.equal(imported.status, 200);
  assert.equal(imported.data.importedCounts.transactions, 2);
  assert.equal(imported.data.importedCounts.deliveries, 1);
  assert.equal(imported.data.importedCounts.futureExpenses, 1);
  assert.equal(imported.data.importedCounts.categories, 1);

  // Re-running import is duplicate-safe (skips by ID)
  const retryImport = await apiReq('/api/migration/import', {
    method: 'POST',
    token,
    body: {
      batchId,
      sourceLabel: 'indexeddb-test',
      importBudget: true,
      bundle: legacyBundle,
    },
  });
  assert.equal(retryImport.status, 200);
  assert.equal(retryImport.data.importedCounts.transactions, 0);
  assert.equal(retryImport.data.skippedById, 4);

  // Authoritative verification report
  const verify = await apiReq(`/api/migration/${batchId}/verify`, { token });
  assert.equal(verify.status, 200);
  assert.equal(verify.data.verified, true);
  assert.equal(verify.data.relationshipsIntact, true);
  assert.equal(verify.data.cloudTotalsForBatch.incomeCentavos, 4500000);
  assert.equal(verify.data.cloudTotalsForBatch.expenseCentavos, 89950);

  // Verify ledger preserves exact original IDs, links, and budget
  const ledger = await apiReq('/api/ledger', { token });
  assert.equal(ledger.status, 200);
  assert.equal(ledger.data.preferences.monthlyBudgetCentavos, 2500000);
  const del = ledger.data.deliveries.find((d: { id: string }) => d.id === 'legacy-del-1');
  assert.equal(del.linkedExpenseId, 'legacy-exp-1');
});

test('AC-19: accounts reconciliation, transfers, balance adjustments, PayLater, loans, repayments, orders, categories, and cross-user isolation', async () => {
  const userA = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'acct_owner_a', password: 'Password123' },
  });
  const userB = await apiReq('/api/auth/register', {
    method: 'POST',
    body: { username: 'acct_owner_b', password: 'Password123' },
  });
  assert.equal(userA.status, 201);
  assert.equal(userB.status, 201);
  const tokenA = userA.data.token as string;
  const tokenB = userB.data.token as string;

  // 1. Default seeded accounts, PayLater liabilities, and platforms
  const initialLedger = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(initialLedger.status, 200);
  const accNames = initialLedger.data.accounts.map((a: { name: string }) => a.name);
  assert.deepEqual(accNames, ['Cash on Hand', 'BPI', 'GCash', 'GoTyme Bank', 'BDO', 'MariBank']);
  assert.deepEqual(
    initialLedger.data.liabilities.map((l: { name: string }) => l.name).sort(),
    ['SPayLater', 'TikTok PayLater']
  );
  assert.ok(initialLedger.data.platforms.some((p: { name: string }) => p.name === 'TikTok Shop'));

  const cashAccId = initialLedger.data.accounts.find((a: { name: string }) => a.name === 'Cash on Hand').id;
  const bpiAccId = initialLedger.data.accounts.find((a: { name: string }) => a.name === 'BPI').id;
  const gcashAccId = initialLedger.data.accounts.find((a: { name: string }) => a.name === 'GCash').id;
  const spayId = initialLedger.data.liabilities.find((l: { name: string }) => l.name === 'SPayLater').id;

  // 2. Income -> BPI (+₱10,000), Expense -> Cash (-₱450), then edit expense to move to GCash and update amount
  const txIncMut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-1',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-sal-bpi',
          payload: {
            type: 'income',
            description: 'Payroll',
            amountCentavos: 1000000,
            date: '2026-04-10',
            category: 'Monthly Salary',
            accountId: bpiAccId,
            notes: '',
          },
        },
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-lunch-cash',
          payload: {
            type: 'expense',
            description: 'Lunch',
            amountCentavos: 45000,
            date: '2026-04-10',
            category: 'Food & Dining',
            accountId: cashAccId,
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(txIncMut.status, 200);

  let snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === bpiAccId).balanceCentavos, 1000000);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === cashAccId).balanceCentavos, -45000);

  // Move expense from Cash to GCash with ₱500 amount -> Cash reverses to 0, GCash drops to -50000
  const moveTx = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-2',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-lunch-cash',
          expectedVersion: 1,
          payload: {
            type: 'expense',
            description: 'Lunch Moved',
            amountCentavos: 50000,
            date: '2026-04-10',
            category: 'Food & Dining',
            accountId: gcashAccId,
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(moveTx.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === cashAccId).balanceCentavos, 0);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, -50000);

  // 3. Fund Transfer BPI -> GCash (₱3,000) & Balance Adjustment on Cash (-> ₱2,000)
  const trMut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-3',
      operations: [
        {
          kind: 'transfer',
          action: 'upsert',
          recordId: 'tr-bpi-gcash',
          payload: {
            fromAccountId: bpiAccId,
            toAccountId: gcashAccId,
            amountCentavos: 300000,
            date: '2026-04-10',
            notes: 'Wallet top-up',
          },
        },
        {
          kind: 'adjustment',
          action: 'upsert',
          recordId: 'adj-cash-1',
          payload: {
            accountId: cashAccId,
            newBalanceCentavos: 200000,
            date: '2026-04-10',
            reason: 'Opening wallet count',
          },
        },
      ],
    },
  });
  assert.equal(trMut.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === bpiAccId).balanceCentavos, 700000);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, 250000);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === cashAccId).balanceCentavos, 200000);
  assert.equal(snap.data.adjustments[0].deltaCentavos, 200000);

  // 4. PayLater expense increases liability without deducting Cash/Bank/E-Wallet
  const payLaterTx = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-4',
      operations: [
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-spay-shoes',
          payload: {
            type: 'expense',
            description: 'Running Shoes',
            amountCentavos: 180000,
            date: '2026-04-10',
            category: 'Shopping',
            liabilityId: spayId,
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(payLaterTx.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.liabilities.find((l: { id: string }) => l.id === spayId).outstandingCentavos, 180000);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, 250000);

  // 5. Loan proceeds deposited to BPI (+₱5,000 BPI, excluded from earned income) + Repayment (₱1,000 principal + ₱150 interest from GCash)
  const loanCreate = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-5',
      operations: [
        {
          kind: 'liability',
          action: 'upsert',
          recordId: 'liab-bpi-loan',
          payload: {
            name: 'BPI Quick Loan',
            kind: 'loan',
            institutionKey: 'bpi',
            originalPrincipalCentavos: 500000,
            outstandingCentavos: 500000,
            repaidCentavos: 0,
            depositAccountId: bpiAccId,
            proceedsDate: '2026-04-10',
            dueDate: '2026-05-10',
            notes: 'Emergency loan',
          },
        },
      ],
    },
  });
  assert.equal(loanCreate.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === bpiAccId).balanceCentavos, 1200000);
  const loanProceedsTx = snap.data.transactions.find((t: { id: string }) => t.id === 'tx-loan-liab-bpi-loan');
  assert.equal(loanProceedsTx.txSubtype, 'loan_proceeds');

  // Cannot directly delete managed loan_proceeds transaction via transaction endpoint
  const directDelProceeds = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-5b',
      operations: [{ kind: 'transaction', action: 'delete', recordId: 'tx-loan-liab-bpi-loan' }],
    },
  });
  assert.equal(directDelProceeds.status, 400);
  assert.equal(directDelProceeds.data.code, 'MANAGED_BY_FINANCING');

  // Repayment from GCash: ₱1,000 principal + ₱150 interest = ₱1,150 total deducted from GCash
  const repayMut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-6',
      operations: [
        {
          kind: 'repayment',
          action: 'upsert',
          recordId: 'rep-loan-1',
          payload: {
            liabilityId: 'liab-bpi-loan',
            sourceAccountId: gcashAccId,
            principalCentavos: 100000,
            interestFeeCentavos: 15000,
            date: '2026-04-10',
            notes: 'First installment',
          },
        },
      ],
    },
  });
  assert.equal(repayMut.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, 135000);
  const loanRec = snap.data.liabilities.find((l: { id: string }) => l.id === 'liab-bpi-loan');
  assert.equal(loanRec.outstandingCentavos, 400000);
  assert.equal(loanRec.repaidCentavos, 100000);
  const intTx = snap.data.transactions.find((t: { id: string }) => t.id === 'tx-int-rep-loan-1');
  assert.equal(intTx.txSubtype, 'repayment_interest');
  assert.equal(intTx.amountCentavos, 15000);
  assert.equal(intTx.category, 'Interest & Fees');

  // Deleting repayment reverses GCash, reverses loan principal, and deletes linked interest tx
  const delRepay = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-7',
      operations: [{ kind: 'repayment', action: 'delete', recordId: 'rep-loan-1' }],
    },
  });
  assert.equal(delRepay.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, 250000);
  assert.equal(snap.data.liabilities.find((l: { id: string }) => l.id === 'liab-bpi-loan').outstandingCentavos, 500000);
  assert.equal(
    snap.data.transactions.some((t: { id: string }) => t.id === 'tx-int-rep-loan-1'),
    false
  );

  // 6. Deleting transfer reverses balances cleanly
  const delTransfer = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-8',
      operations: [{ kind: 'transfer', action: 'delete', recordId: 'tr-bpi-gcash' }],
    },
  });
  assert.equal(delTransfer.status, 200);
  snap = await apiReq('/api/ledger', { token: tokenA });
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === bpiAccId).balanceCentavos, 1500000);
  assert.equal(snap.data.accounts.find((a: { id: string }) => a.id === gcashAccId).balanceCentavos, -50000);

  // 7. Orders & Deliveries platform & payment status independence + Category archive preserves tx history
  const orderAndCatMut = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-9',
      operations: [
        {
          kind: 'delivery',
          action: 'upsert',
          recordId: 'ord-tiktok-1',
          payload: {
            itemName: 'Mechanical Keyboard',
            amountCentavos: 249900,
            orderDate: '2026-04-10',
            expectedDeliveryDate: '2026-04-14',
            status: 'In Transit',
            platform: 'TikTok Shop',
            category: 'Shopping',
            paymentMethod: 'GCash',
            accountId: gcashAccId,
            orderPaymentStatus: 'Paid',
            expenseLinkMode: 'none',
            notes: '',
          },
        },
        {
          kind: 'category',
          action: 'upsert',
          recordId: 'cat-custom-pets',
          payload: {
            name: 'Pets',
            type: 'expense',
            icon: 'heart',
            color: '#EA580C',
            archived: false,
          },
        },
        {
          kind: 'transaction',
          action: 'upsert',
          recordId: 'tx-pet-food',
          payload: {
            type: 'expense',
            description: 'Cat Food',
            amountCentavos: 35000,
            date: '2026-04-10',
            category: 'Pets',
            accountId: cashAccId,
            notes: '',
          },
        },
      ],
    },
  });
  assert.equal(orderAndCatMut.status, 200);

  // Archive custom category -> historical transaction remains untouched
  await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-10',
      operations: [
        {
          kind: 'category',
          action: 'upsert',
          recordId: 'cat-custom-pets',
          payload: {
            name: 'Pets',
            type: 'expense',
            icon: 'heart',
            color: '#EA580C',
            archived: true,
          },
        },
      ],
    },
  });
  snap = await apiReq('/api/ledger', { token: tokenA });
  const ord = snap.data.deliveries.find((d: { id: string }) => d.id === 'ord-tiktok-1');
  assert.equal(ord.platform, 'TikTok Shop');
  assert.equal(ord.orderPaymentStatus, 'Paid');
  assert.equal(ord.linkedExpenseId, undefined);
  assert.equal(snap.data.categories.find((c: { id: string }) => c.id === 'cat-custom-pets').archived, true);
  assert.ok(snap.data.transactions.some((t: { id: string; category: string }) => t.id === 'tx-pet-food' && t.category === 'Pets'));

  // 8. Strict cross-user isolation on accounts, liabilities, deliveries, and adjustments
  // Create a custom account under User A
  const customAccRes = await apiReq('/api/sync/mutate', {
    method: 'POST',
    token: tokenA,
    body: {
      opId: 'op-acct-11',
      operations: [
        {
          kind: 'account',
          action: 'upsert',
          recordId: 'acc-custom-a',
          payload: {
            name: 'My Secret Vault',
            kind: 'custom',
            institutionKey: 'custom',
            balanceCentavos: 50000,
            sortOrder: 99,
          },
        },
      ],
    },
  });
  assert.equal(customAccRes.status, 200);

  // User B's own acc-bpi remains isolated at 0 (never sees User A's ₱15,000 balance)
  const bBpi = await apiReq(`/api/records/account/${bpiAccId}`, { token: tokenB });
  assert.equal(bBpi.status, 200);
  assert.equal(bBpi.data.record.balanceCentavos, 0);

  // User B gets 404 for any custom User A record
  assert.equal((await apiReq('/api/records/account/acc-custom-a', { token: tokenB })).status, 404);
  assert.equal((await apiReq('/api/records/liability/liab-bpi-loan', { token: tokenB })).status, 404);
  assert.equal((await apiReq('/api/records/delivery/ord-tiktok-1', { token: tokenB })).status, 404);
  assert.equal((await apiReq('/api/records/adjustment/adj-cash-1', { token: tokenB })).status, 404);
});

test('AC-15: passwordless name entry creates isolated workspace, sets session cookie, and seeds defaults', async () => {
  const bad = await apiReq('/api/auth/enter', {
    method: 'POST',
    body: { name: '   ' },
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.code, 'INVALID_NAME');

  const enterA = await apiReq('/api/auth/enter', {
    method: 'POST',
    body: { name: '  Nicole Santos  ' },
  });
  assert.equal(enterA.status, 201);
  assert.equal(enterA.data.user.trackerOwnerName, 'Nicole Santos');
  assert.ok(enterA.data.user.id.startsWith('usr_'));
  assert.ok(enterA.data.token);
  const setCookie = enterA.headers.get('set-cookie') ?? '';
  assert.ok(setCookie.includes('kwartako_session='));

  const sessA = await apiReq('/api/auth/session', { token: enterA.data.token });
  assert.equal(sessA.status, 200);
  assert.equal(sessA.data.authenticated, true);
  assert.equal(sessA.data.user.trackerOwnerName, 'Nicole Santos');

  const ledgerA = await apiReq('/api/ledger', { token: enterA.data.token });
  assert.equal(ledgerA.status, 200);
  assert.ok(Array.isArray(ledgerA.data.accounts) && ledgerA.data.accounts.length >= 6);

  // Another user entering the same name receives an isolated workspace
  const enterB = await apiReq('/api/auth/enter', {
    method: 'POST',
    body: { name: 'Nicole Santos' },
  });
  assert.equal(enterB.status, 201);
  assert.notEqual(enterB.data.user.id, enterA.data.user.id);
});

test('AC-20: profile name updates successfully via both POST and PUT methods', async () => {
  const enter = await apiReq('/api/auth/enter', {
    method: 'POST',
    body: { name: 'Profile Tester' },
  });
  assert.equal(enter.status, 201);
  const token = enter.data.token as string;

  // Update via POST
  const postRes = await apiReq('/api/account/profile', {
    method: 'POST',
    token,
    body: { trackerOwnerName: 'Updated Name POST' },
  });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.data.user.trackerOwnerName, 'Updated Name POST');

  // Update via PUT
  const putRes = await apiReq('/api/account/profile', {
    method: 'PUT',
    token,
    body: { trackerOwnerName: 'Updated Name PUT' },
  });
  assert.equal(putRes.status, 200);
  assert.equal(putRes.data.user.trackerOwnerName, 'Updated Name PUT');
});


