import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBundleTotals,
  detectAmbiguousMigrationMatches,
  partitionPendingOpsByUser,
  verifyRelationshipIntegrity,
} from './conflictAndMigration.ts';
import {
  buildDefaultAccounts,
  buildDefaultCategories,
  buildDefaultLiabilities,
  buildDefaultPlatforms,
  centavosToInputString,
  computeBudgetAlert,
  computeFinancialSummary,
  computeMonthlyReport,
  computeNetFinancialPosition,
  computeOutstandingLiabilitiesSummary,
  computeTotalAvailableFundsCentavos,
  deliveriesToCsv,
  evaluateCalculatorExpression,
  formatCentavos,
  parseBackupJson,
  parsePesoToCentavos,
  transactionsToCsv,
} from './financeMath.ts';
import {
  normalizeUsername,
  validatePassword,
  validateTrackerOwnerName,
  validateUsername,
} from './validation.ts';
import type {
  DeliveryRecord,
  FinancialAccountRecord,
  FutureExpenseRecord,
  LiabilityAccountRecord,
  PendingSyncOperation,
  TransactionRecord,
} from '../types/finance.ts';

test('username normalization and validation rules', () => {
  assert.equal(normalizeUsername('  Maria_Clara.01  '), 'maria_clara.01');
  const valid = validateUsername('  Juan.Dela-Cruz_9  ');
  assert.equal(valid.valid, true);
  assert.equal(valid.trimmed, 'Juan.Dela-Cruz_9');
  assert.equal(valid.normalized, 'juan.dela-cruz_9');

  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('a'.repeat(25)).valid, false);
  assert.equal(validateUsername('juan cruz').valid, false);
  assert.equal(validateUsername('user@example.com').valid, false);
  assert.equal(validateUsername('').valid, false);
});

test('password and tracker owner validation rules', () => {
  assert.equal(validatePassword('short7').valid, false);
  assert.equal(validatePassword('onlyletters').valid, false);
  assert.equal(validatePassword('123456789').valid, false);
  assert.equal(validatePassword('Kwarta2026').valid, true);
  assert.equal(validatePassword('long pass phrase without numbers').valid, true);
  assert.equal(validatePassword('a'.repeat(129)).valid, false);

  assert.equal(validateTrackerOwnerName('   ').valid, false);
  assert.equal(validateTrackerOwnerName('  Juan Family Ledger  ').trimmed, 'Juan Family Ledger');
  assert.equal(validateTrackerOwnerName('x'.repeat(61)).valid, false);
});

test('centavo parsing and Philippine Peso formatting avoid floating-point drift', () => {
  assert.equal(parsePesoToCentavos('1,234.56'), 123456);
  assert.equal(parsePesoToCentavos('₱99.9'), 9990);
  assert.equal(parsePesoToCentavos('500'), 50000);
  assert.equal(parsePesoToCentavos('0'), null);
  assert.equal(parsePesoToCentavos('-10'), null);
  assert.equal(parsePesoToCentavos('12.345'), null);

  assert.equal(centavosToInputString(123456), '1234.56');
  assert.equal(formatCentavos(123456), '₱1,234.56');
  assert.equal(formatCentavos(-5000), '-₱50.00');
  assert.equal(formatCentavos(5000, { showSign: true }), '+₱50.00');
});

test('financial summary and monthly report preserve KwartaKo KPIs including unpaid future expenses', () => {
  const now = '2026-04-10T08:00:00.000Z';
  const transactions: TransactionRecord[] = [
    {
      id: 'inc-1',
      type: 'income',
      description: 'April Salary',
      amountCentavos: 3500000,
      date: '2026-04-01',
      category: 'Monthly Salary',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'exp-1',
      type: 'expense',
      description: 'Groceries',
      amountCentavos: 450050,
      date: '2026-04-05',
      category: 'Groceries',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'exp-prev',
      type: 'expense',
      description: 'March Rent',
      amountCentavos: 1000000,
      date: '2026-03-15',
      category: 'Bills & Utilities',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const futureExpenses: FutureExpenseRecord[] = [
    {
      id: 'fe-1',
      description: 'Meralco Bill',
      expectedAmountCentavos: 320000,
      expectedPaymentDate: '2026-04-20',
      category: 'Bills & Utilities',
      notes: '',
      status: 'Pending',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fe-paid',
      description: 'Already Paid Internet',
      expectedAmountCentavos: 150000,
      expectedPaymentDate: '2026-04-03',
      category: 'Bills & Utilities',
      notes: '',
      status: 'Paid',
      actualAmountCentavos: 150000,
      actualPaymentDate: '2026-04-03',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const summary = computeFinancialSummary(
    transactions,
    { start: '2026-04-01', end: '2026-04-30' },
    '2026-04-10',
    futureExpenses
  );

  assert.equal(summary.totalIncomeCentavos, 3500000);
  assert.equal(summary.totalExpenseCentavos, 450050);
  assert.equal(summary.remainingBalanceCentavos, 3049950);
  assert.equal(summary.unpaidFutureExpenseCentavos, 320000);
  assert.equal(summary.projectedRemainingBalanceCentavos, 2729950);

  const report = computeMonthlyReport(transactions, '2026-04', futureExpenses, '2026-04-10');
  assert.equal(report.previousMonthExpenseCentavos, 1000000);
  assert.equal(report.expenseChangePercent, -55);
  assert.equal(report.highestSpendingCategory?.category, 'Groceries');
});

test('accounts, liabilities, net position, loan proceeds exclusion, and repayment interest rules', () => {
  const now = '2026-04-10T08:00:00.000Z';
  const defaultAccounts = buildDefaultAccounts(now);
  assert.deepEqual(
    defaultAccounts.map((a) => a.name),
    ['Cash on Hand', 'BPI', 'GCash', 'GoTyme Bank', 'BDO', 'MariBank']
  );
  assert.deepEqual(
    buildDefaultLiabilities(now).map((l) => l.name),
    ['SPayLater', 'TikTok PayLater']
  );
  assert.ok(buildDefaultPlatforms(now).some((p) => p.name === 'TikTok Shop'));

  const accounts: FinancialAccountRecord[] = [
    { ...defaultAccounts[0], balanceCentavos: 200000 }, // ₱2,000
    { ...defaultAccounts[1], balanceCentavos: 1500000 }, // ₱15,000
    { ...defaultAccounts[2], balanceCentavos: 999999, archived: true }, // excluded from active total
  ];
  const liabilities: LiabilityAccountRecord[] = [
    {
      id: 'liab-spay',
      name: 'SPayLater',
      kind: 'paylater',
      institutionKey: 'shopee',
      originalPrincipalCentavos: 0,
      outstandingCentavos: 120000,
      repaidCentavos: 0,
      notes: '',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'liab-loan',
      name: 'BPI Personal Loan',
      kind: 'loan',
      institutionKey: 'bpi',
      originalPrincipalCentavos: 500000,
      outstandingCentavos: 400000,
      repaidCentavos: 100000,
      notes: '',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'liab-archived',
      name: 'Old Loan',
      kind: 'loan',
      institutionKey: 'loan',
      originalPrincipalCentavos: 100000,
      outstandingCentavos: 50000,
      repaidCentavos: 50000,
      notes: '',
      archived: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  assert.equal(computeTotalAvailableFundsCentavos(accounts), 1700000);
  assert.deepEqual(computeOutstandingLiabilitiesSummary(liabilities), {
    payLaterCentavos: 120000,
    loanCentavos: 400000,
    totalLiabilitiesCentavos: 520000,
  });
  assert.equal(computeNetFinancialPosition(accounts, liabilities), 1180000);

  const transactions: TransactionRecord[] = [
    {
      id: 'tx-salary',
      type: 'income',
      txSubtype: 'standard',
      description: 'Payday',
      amountCentavos: 2000000,
      date: '2026-04-05',
      category: 'Monthly Salary',
      paymentMethod: 'BPI',
      accountId: 'acc-bpi',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tx-loan-proceeds',
      type: 'income',
      txSubtype: 'loan_proceeds',
      description: 'Loan Proceeds: BPI Personal Loan',
      amountCentavos: 500000,
      date: '2026-04-06',
      category: 'Loan Proceeds',
      paymentMethod: 'BPI',
      accountId: 'acc-bpi',
      liabilityId: 'liab-loan',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tx-repay-interest',
      type: 'expense',
      txSubtype: 'repayment_interest',
      description: 'BPI Personal Loan Interest & Fees',
      amountCentavos: 25000,
      date: '2026-04-10',
      category: 'Interest & Fees',
      paymentMethod: 'BPI',
      accountId: 'acc-bpi',
      liabilityId: 'liab-loan',
      linkedRepaymentId: 'rep-1',
      notes: '',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const summary = computeFinancialSummary(
    transactions,
    { start: '2026-04-01', end: '2026-04-30' },
    '2026-04-10'
  );
  // Loan proceeds must be tracked separately and excluded from earned Total Income
  assert.equal(summary.totalIncomeCentavos, 2000000);
  assert.equal(summary.loanProceedsCentavos, 500000);
  // Interest & fees expense is included in expenses, while principal repayment is not duplicated
  assert.equal(summary.totalExpenseCentavos, 25000);
  assert.equal(summary.categoryBreakdown[0]?.category, 'Interest & Fees');

  const txCsv = transactionsToCsv(transactions);
  assert.ok(txCsv.includes('Subtype'));
  assert.ok(txCsv.includes('Payment Method'));
  assert.ok(txCsv.includes('Loan Proceeds'));
  assert.ok(txCsv.includes('Interest & Fees'));
  assert.ok(txCsv.includes('BPI'));

  const orders: DeliveryRecord[] = [
    {
      id: 'ord-1',
      itemName: 'USB Hub',
      amountCentavos: 49900,
      orderDate: '2026-04-08',
      expectedDeliveryDate: '2026-04-12',
      status: 'In Transit',
      platform: 'TikTok Shop',
      category: 'Shopping',
      paymentMethod: 'GCash',
      accountId: 'acc-gcash',
      orderPaymentStatus: 'Paid',
      notes: '',
      linkToExpense: true,
      expenseLinkMode: 'actual',
      linkedExpenseId: 'tx-exp-hub',
      provider: 'manual',
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const ordCsv = deliveriesToCsv(orders);
  assert.ok(ordCsv.includes('Platform'));
  assert.ok(ordCsv.includes('Order Payment Status'));
  assert.ok(ordCsv.includes('Expense Recorded'));
  assert.ok(ordCsv.includes('TikTok Shop'));
  assert.ok(ordCsv.includes('Recorded as Expense'));
});

test('budget alert thresholds behave accurately', () => {
  assert.equal(computeBudgetAlert(null, 50000), null);
  assert.equal(computeBudgetAlert(100000, 50000)?.level, 'healthy');
  assert.equal(computeBudgetAlert(100000, 80000)?.level, 'approaching');
  assert.equal(computeBudgetAlert(100000, 120000)?.level, 'exceeded');
});

test('exact BigInt calculator evaluates decimals, percentages, and errors cleanly', () => {
  assert.deepEqual(evaluateCalculatorExpression('0.1 + 0.2'), { ok: true, value: '0.3' });
  assert.deepEqual(evaluateCalculatorExpression('1500 * 12%'), { ok: true, value: '180' });
  assert.deepEqual(evaluateCalculatorExpression('2,500 ÷ 4 + 125.50'), { ok: true, value: '750.5' });
  assert.equal(evaluateCalculatorExpression('100 / 0').ok, false);
});

test('migration duplicate detection, user-scoped queue partitioning, and relationship verification', () => {
  const now = '2026-04-10T08:00:00.000Z';
  const txLocal: TransactionRecord = {
    id: 'local-tx-1',
    type: 'expense',
    description: 'Shopee Keyboard',
    amountCentavos: 129900,
    date: '2026-04-08',
    category: 'Shopping',
    notes: '',
    linkedDeliveryId: 'local-del-1',
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const txExactSameId: TransactionRecord = {
    ...txLocal,
    id: 'shared-tx-id',
    description: 'Water Refill',
    amountCentavos: 5000,
    linkedDeliveryId: undefined,
  };
  const delLocal: DeliveryRecord = {
    id: 'local-del-1',
    itemName: 'Shopee Keyboard',
    amountCentavos: 129900,
    orderDate: '2026-04-08',
    expectedDeliveryDate: '2026-04-12',
    status: 'In Transit',
    platform: 'Shopee',
    category: 'Shopping',
    orderPaymentStatus: 'Paid',
    notes: '',
    linkToExpense: true,
    expenseLinkMode: 'actual',
    linkedExpenseId: 'local-tx-1',
    provider: 'manual',
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  const bundle = parseBackupJson(
    JSON.stringify({
      version: 1,
      transactions: [txLocal, txExactSameId],
      deliveries: [delLocal],
      futureExpenses: [],
      categories: buildDefaultCategories(),
      preferences: { theme: 'light', monthlyBudgetCentavos: 500000 },
    })
  );

  assert.equal(bundle.transactions.length, 2);
  assert.equal(bundle.deliveries.length, 1);
  assert.equal(verifyRelationshipIntegrity(bundle), true);
  assert.deepEqual(computeBundleTotals(bundle), {
    incomeCentavos: 0,
    expenseCentavos: 134900,
    futureExpectedCentavos: 0,
    deliveryCentavos: 129900,
  });

  // Existing cloud has txExactSameId (same ID -> no ambiguous flag) and a different-ID tx with same details
  const ambiguous = detectAmbiguousMigrationMatches(bundle, {
    transactions: [
      txExactSameId,
      { ...txLocal, id: 'cloud-tx-99' },
    ],
    futureExpenses: [],
    deliveries: [],
  });
  assert.equal(ambiguous.length, 1);
  assert.equal(ambiguous[0].localKind, 'transaction');

  const broken = verifyRelationshipIntegrity({
    transactions: [txLocal],
    futureExpenses: [],
    deliveries: [],
  });
  assert.equal(broken, false);

  const ops: PendingSyncOperation[] = [
    {
      opId: 'op-1',
      userId: 'usr_a',
      clientId: 'c1',
      kind: 'transaction',
      action: 'upsert',
      recordId: 'tx-1',
      payload: {},
      createdAt: now,
    },
    {
      opId: 'op-2',
      userId: 'usr_b',
      clientId: 'c1',
      kind: 'transaction',
      action: 'upsert',
      recordId: 'tx-2',
      payload: {},
      createdAt: now,
    },
  ];
  const partitioned = partitionPendingOpsByUser(ops, 'usr_b');
  assert.equal(partitioned.activeUserOps.length, 1);
  assert.equal(partitioned.activeUserOps[0].opId, 'op-2');
  assert.equal(partitioned.otherUsersOpsCount, 1);
});
