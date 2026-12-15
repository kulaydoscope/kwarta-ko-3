export type TransactionType = 'income' | 'expense';

export type TransactionSubtype = 'standard' | 'loan_proceeds' | 'repayment_interest';

export type FutureExpenseStatus = 'Pending' | 'Paid' | 'Cancelled';

export type DeliveryStatus =
  | 'Ordered'
  | 'To Ship'
  | 'Shipped'
  | 'In Transit'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled';

export type OrderPaymentStatus = 'Unpaid' | 'Partially Paid' | 'Paid';

export type ExpenseLinkMode = 'none' | 'actual' | 'future';

export type ThemeMode = 'light' | 'dark' | 'black';

export type CalcMode = 'minimized' | 'expanded' | 'hidden';

export type DateRangePreset = 'today' | 'week' | 'month' | 'prev_month' | 'custom';

export type FinancialAccountKind = 'cash' | 'bank' | 'ewallet' | 'custom';

export type InstitutionKey =
  | 'cash'
  | 'bpi'
  | 'gcash'
  | 'gotyme'
  | 'bdo'
  | 'maribank'
  | 'shopee'
  | 'tiktok'
  | 'loan'
  | 'custom';

export type LiabilityKind = 'paylater' | 'loan';

export interface UserProfile {
  id: string;
  username: string;
  usernameNormalized: string;
  trackerOwnerName: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialAccountRecord {
  id: string;
  name: string;
  kind: FinancialAccountKind;
  institutionKey: InstitutionKey;
  balanceCentavos: number;
  iconKey?: string;
  color?: string;
  customImageDataUrl?: string;
  customImageUrl?: string;
  customImageStoragePath?: string;
  archived: boolean;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LiabilityAccountRecord {
  id: string;
  name: string;
  kind: LiabilityKind;
  institutionKey: InstitutionKey;
  creditLimitCentavos?: number | null;
  originalPrincipalCentavos: number;
  outstandingCentavos: number;
  repaidCentavos: number;
  dueDate?: string; // YYYY-MM-DD
  installmentSummary?: string;
  depositAccountId?: string;
  notes: string;
  archived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FundTransferRecord {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountCentavos: number;
  date: string; // YYYY-MM-DD
  notes: string;
  attachmentDataUrl?: string;
  attachmentUrl?: string;
  attachmentStoragePath?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BalanceAdjustmentRecord {
  id: string;
  accountId: string;
  previousBalanceCentavos: number;
  newBalanceCentavos: number;
  deltaCentavos: number;
  date: string; // YYYY-MM-DD
  reason: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RepaymentRecord {
  id: string;
  liabilityId: string;
  sourceAccountId: string;
  principalCentavos: number;
  interestFeeCentavos: number;
  totalCentavos: number;
  date: string; // YYYY-MM-DD
  referenceNumber?: string;
  notes: string;
  linkedInterestTxId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShoppingPlatformRecord {
  id: string;
  name: string;
  institutionKey?: InstitutionKey;
  isDefault: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionRecord {
  id: string;
  type: TransactionType;
  txSubtype?: TransactionSubtype;
  description: string;
  amountCentavos: number;
  date: string; // User-entered YYYY-MM-DD
  category: string;
  notes: string;
  paymentMethod?: string;
  accountId?: string;
  liabilityId?: string;
  linkedDeliveryId?: string;
  linkedFutureExpenseId?: string;
  linkedRepaymentId?: string;
  attachmentDataUrl?: string;
  attachmentUrl?: string;
  attachmentStoragePath?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FutureExpenseRecord {
  id: string;
  description: string;
  expectedAmountCentavos: number;
  expectedPaymentDate: string; // YYYY-MM-DD
  category: string;
  notes: string;
  paymentMethod?: string;
  accountId?: string;
  liabilityId?: string;
  status: FutureExpenseStatus;
  actualAmountCentavos?: number;
  actualPaymentDate?: string;
  linkedExpenseId?: string;
  linkedDeliveryId?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRecord {
  id: string;
  itemName: string;
  amountCentavos: number;
  orderDate: string;
  expectedDeliveryDate: string;
  actualDeliveryDate?: string;
  status: DeliveryStatus;
  platform: string;
  category: string;
  paymentMethod?: string;
  accountId?: string;
  liabilityId?: string;
  orderPaymentStatus: OrderPaymentStatus;
  trackingNumber?: string;
  notes: string;
  linkToExpense: boolean;
  expenseLinkMode: ExpenseLinkMode;
  linkedExpenseId?: string;
  linkedFutureExpenseId?: string;
  provider: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  name: string;
  type: TransactionType;
  isDefault: boolean;
  icon?: string;
  color?: string;
  archived?: boolean;
  version: number;
  createdAt?: string;
  updatedAt?: string;
}

export type DashboardWidgetId =
  | 'total_balance'
  | 'income_expense'
  | 'savings_rate'
  | 'account_balances'
  | 'recent_transactions'
  | 'spending_breakdown'
  | 'upcoming_bills'
  | 'monthly_summary'
  | 'deliveries_summary'
  | 'budget_progress';

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetId[] = [
  'total_balance',
  'income_expense',
  'savings_rate',
  'budget_progress',
  'account_balances',
  'spending_breakdown',
  'upcoming_bills',
  'deliveries_summary',
  'recent_transactions',
  'monthly_summary',
];

export interface TrackerPreferences {
  theme: ThemeMode;
  monthlyBudgetCentavos: number | null;
  hideAmounts?: boolean;
  sidebarCollapsed?: boolean;
  dashboardWidgets?: DashboardWidgetId[];
  notificationsEnabled?: boolean;
  version: number;
  updatedAt?: string;
}

export interface LedgerSnapshot {
  user: UserProfile;
  transactions: TransactionRecord[];
  futureExpenses: FutureExpenseRecord[];
  deliveries: DeliveryRecord[];
  categories: CategoryRecord[];
  accounts: FinancialAccountRecord[];
  liabilities: LiabilityAccountRecord[];
  transfers: FundTransferRecord[];
  adjustments: BalanceAdjustmentRecord[];
  repayments: RepaymentRecord[];
  platforms: ShoppingPlatformRecord[];
  preferences: TrackerPreferences;
  serverSeq: number;
}

export type SyncStatus =
  | 'loading'
  | 'saving'
  | 'saved'
  | 'offline_pending'
  | 'failed';

export type RecordKind =
  | 'transaction'
  | 'futureExpense'
  | 'delivery'
  | 'category'
  | 'preferences'
  | 'profile'
  | 'account'
  | 'liability'
  | 'transfer'
  | 'adjustment'
  | 'repayment'
  | 'platform';

export interface PendingSyncOperation {
  opId: string;
  userId: string;
  clientId: string;
  kind: RecordKind;
  action: 'upsert' | 'delete';
  recordId: string;
  payload: unknown;
  expectedVersion?: number;
  createdAt: string;
}

export interface ConflictRecordItem {
  id: string;
  opId: string;
  kind: RecordKind;
  recordId: string;
  action: 'upsert' | 'delete';
  clientDraft: Record<string, unknown>;
  serverRecord: Record<string, unknown> | null;
  serverDeleted?: boolean;
  detectedAt: string;
}

export interface LegacyLocalBundle {
  version: number;
  exportedAt: string;
  sourceName: 'indexeddb' | 'localstorage' | 'json';
  transactions: Omit<TransactionRecord, 'version'>[];
  deliveries: Omit<DeliveryRecord, 'version'>[];
  futureExpenses: Omit<FutureExpenseRecord, 'version'>[];
  categories: Omit<CategoryRecord, 'version'>[];
  preferences: {
    theme: ThemeMode;
    monthlyBudgetCentavos: number | null;
  };
}

export interface AmbiguousMatch {
  localKind: 'transaction' | 'futureExpense' | 'delivery';
  localRecord: Record<string, unknown>;
  cloudRecord: Record<string, unknown>;
  reason: string;
}

export interface MigrationVerificationReport {
  batchId: string;
  status: 'in_progress' | 'completed';
  sourceCounts: {
    transactions: number;
    futureExpenses: number;
    deliveries: number;
    categories: number;
  };
  cloudCounts: {
    transactions: number;
    futureExpenses: number;
    deliveries: number;
    categories: number;
  };
  sourceTotals: {
    incomeCentavos: number;
    expenseCentavos: number;
    futureExpectedCentavos: number;
    deliveryCentavos: number;
  };
  cloudTotalsForBatch: {
    incomeCentavos: number;
    expenseCentavos: number;
    futureExpectedCentavos: number;
    deliveryCentavos: number;
  };
  relationshipsIntact: boolean;
  verified: boolean;
  importedCounts: {
    transactions: number;
    futureExpenses: number;
    deliveries: number;
    categories: number;
  };
  skippedByIdCount: number;
  ambiguousSkippedCount: number;
}
