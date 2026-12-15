import type {
  CategoryRecord,
  DateRangePreset,
  DeliveryRecord,
  DeliveryStatus,
  FinancialAccountRecord,
  FutureExpenseRecord,
  LedgerSnapshot,
  LegacyLocalBundle,
  LiabilityAccountRecord,
  OrderPaymentStatus,
  ShoppingPlatformRecord,
  ThemeMode,
  TransactionRecord,
  UserProfile,
} from '../types/finance.ts';
import { DEFAULT_CATEGORY_STYLES } from './categoryIcons.ts';

export const MANILA_TIMEZONE = 'Asia/Manila';
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_EXPENSE_CATEGORY_NAMES = [
  'Food & Dining',
  'Transportation',
  'Shopping',
  'Bills & Utilities',
  'Entertainment',
  'Health & Wellness',
  'Subscriptions',
  'Groceries',
  'Interest & Fees',
  'Other',
] as const;

export const DEFAULT_INCOME_CATEGORY_NAMES = [
  'Monthly Salary',
  'Allowance',
  'Freelance Income',
  'Bonus',
  'Other Income',
] as const;

export const DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  'Ordered',
  'To Ship',
  'Shipped',
  'In Transit',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
] as const;

export const ORDER_PAYMENT_STATUSES: readonly OrderPaymentStatus[] = [
  'Unpaid',
  'Partially Paid',
  'Paid',
] as const;

export function buildDefaultCategories(): CategoryRecord[] {
  const now = new Date().toISOString();
  return [
    ...DEFAULT_EXPENSE_CATEGORY_NAMES.map((name, idx) => ({
      id: `default-exp-${idx}`,
      name,
      type: 'expense' as const,
      isDefault: true,
      icon: DEFAULT_CATEGORY_STYLES[name]?.icon ?? 'tag',
      color: DEFAULT_CATEGORY_STYLES[name]?.color ?? '#475569',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    })),
    ...DEFAULT_INCOME_CATEGORY_NAMES.map((name, idx) => ({
      id: `default-inc-${idx}`,
      name,
      type: 'income' as const,
      isDefault: true,
      icon: DEFAULT_CATEGORY_STYLES[name]?.icon ?? 'coins',
      color: DEFAULT_CATEGORY_STYLES[name]?.color ?? '#00A651',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    })),
  ];
}

export function buildDefaultAccounts(now = new Date().toISOString()): FinancialAccountRecord[] {
  return [
    {
      id: 'acc-cash',
      name: 'Cash on Hand',
      kind: 'cash',
      institutionKey: 'cash',
      balanceCentavos: 0,
      iconKey: 'banknote',
      color: '#00A651',
      archived: false,
      sortOrder: 0,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-bpi',
      name: 'BPI',
      kind: 'bank',
      institutionKey: 'bpi',
      balanceCentavos: 0,
      color: '#B11116',
      archived: false,
      sortOrder: 1,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-gcash',
      name: 'GCash',
      kind: 'ewallet',
      institutionKey: 'gcash',
      balanceCentavos: 0,
      color: '#007DFE',
      archived: false,
      sortOrder: 2,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-gotyme',
      name: 'GoTyme Bank',
      kind: 'bank',
      institutionKey: 'gotyme',
      balanceCentavos: 0,
      color: '#0891B2',
      archived: false,
      sortOrder: 3,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-bdo',
      name: 'BDO',
      kind: 'bank',
      institutionKey: 'bdo',
      balanceCentavos: 0,
      color: '#003D82',
      archived: false,
      sortOrder: 4,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc-maribank',
      name: 'MariBank',
      kind: 'bank',
      institutionKey: 'maribank',
      balanceCentavos: 0,
      color: '#EA580C',
      archived: false,
      sortOrder: 5,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildDefaultLiabilities(now = new Date().toISOString()): LiabilityAccountRecord[] {
  return [
    {
      id: 'liab-spaylater',
      name: 'SPayLater',
      kind: 'paylater',
      institutionKey: 'shopee',
      creditLimitCentavos: null,
      originalPrincipalCentavos: 0,
      outstandingCentavos: 0,
      repaidCentavos: 0,
      notes: 'Shopee PayLater credit facility',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'liab-tiktok-paylater',
      name: 'TikTok PayLater',
      kind: 'paylater',
      institutionKey: 'tiktok',
      creditLimitCentavos: null,
      originalPrincipalCentavos: 0,
      outstandingCentavos: 0,
      repaidCentavos: 0,
      notes: 'TikTok Shop PayLater credit facility',
      archived: false,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildDefaultPlatforms(now = new Date().toISOString()): ShoppingPlatformRecord[] {
  return [
    { id: 'plat-shopee', name: 'Shopee', institutionKey: 'shopee', isDefault: true, version: 1, createdAt: now, updatedAt: now },
    { id: 'plat-tiktok', name: 'TikTok Shop', institutionKey: 'tiktok', isDefault: true, version: 1, createdAt: now, updatedAt: now },
    { id: 'plat-lazada', name: 'Lazada', institutionKey: 'custom', isDefault: true, version: 1, createdAt: now, updatedAt: now },
    { id: 'plat-fb', name: 'Facebook Marketplace', institutionKey: 'custom', isDefault: true, version: 1, createdAt: now, updatedAt: now },
    { id: 'plat-direct', name: 'Direct Seller', institutionKey: 'custom', isDefault: true, version: 1, createdAt: now, updatedAt: now },
    { id: 'plat-others', name: 'Others', institutionKey: 'custom', isDefault: true, version: 1, createdAt: now, updatedAt: now },
  ];
}

export function computeTotalAvailableFundsCentavos(accounts: FinancialAccountRecord[]): number {
  let sum = 0;
  for (const acc of accounts) {
    if (!acc.archived) sum += acc.balanceCentavos;
  }
  return sum;
}

export function computeOutstandingLiabilitiesSummary(liabilities: LiabilityAccountRecord[]): {
  payLaterCentavos: number;
  loanCentavos: number;
  totalLiabilitiesCentavos: number;
} {
  let payLaterCentavos = 0;
  let loanCentavos = 0;
  for (const liab of liabilities) {
    if (liab.archived) continue;
    const outstanding = Math.max(0, liab.outstandingCentavos);
    if (liab.kind === 'paylater') payLaterCentavos += outstanding;
    else loanCentavos += outstanding;
  }
  return {
    payLaterCentavos,
    loanCentavos,
    totalLiabilitiesCentavos: payLaterCentavos + loanCentavos,
  };
}

export function computeNetFinancialPosition(
  accounts: FinancialAccountRecord[],
  liabilities: LiabilityAccountRecord[]
): number {
  const funds = computeTotalAvailableFundsCentavos(accounts);
  const { totalLiabilitiesCentavos } = computeOutstandingLiabilitiesSummary(liabilities);
  return funds - totalLiabilitiesCentavos;
}

export function getManilaTodayIso(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function formatDateDisplay(iso: string): string {
  if (!isValidIsoDate(iso)) return iso || '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateShort(iso: string): string {
  if (!isValidIsoDate(iso)) return iso || '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

export function formatMonthLabel(monthIso: string): string {
  const [y, m] = monthIso.split('-').map(Number);
  if (!y || !m) return monthIso;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function diffDaysIso(aIso: string, bIso: string): number {
  const [ay, am, ad] = aIso.split('-').map(Number);
  const [by, bm, bd] = bIso.split('-').map(Number);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86400000);
}

export function getWeekRange(iso: string): { start: string; end: string } {
  const [y, m, d] = iso.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const start = addDaysIso(iso, dayOfWeek === 0 ? -6 : 1 - dayOfWeek);
  return { start, end: addDaysIso(start, 6) };
}

export function getMonthRange(isoOrMonth: string): { start: string; end: string } {
  const [y, m] = isoOrMonth.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` };
}

export function getPreviousMonthRange(isoOrMonth: string): { start: string; end: string } {
  const [y, m] = isoOrMonth.split('-').map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, '0');
  return { start: `${py}-${mm}-01`, end: `${py}-${mm}-${String(lastDay).padStart(2, '0')}` };
}

export function getDateRangeForPreset(
  preset: DateRangePreset,
  todayIso: string,
  custom?: { start: string; end: string }
): { start: string; end: string } {
  switch (preset) {
    case 'today':
      return { start: todayIso, end: todayIso };
    case 'week':
      return getWeekRange(todayIso);
    case 'month':
      return getMonthRange(todayIso);
    case 'prev_month':
      return getPreviousMonthRange(todayIso);
    case 'custom': {
      const s = custom && isValidIsoDate(custom.start) ? custom.start : todayIso;
      const e = custom && isValidIsoDate(custom.end) ? custom.end : s;
      return s <= e ? { start: s, end: e } : { start: e, end: s };
    }
  }
}

export function isDateInRange(iso: string, range: { start: string; end: string }): boolean {
  return iso >= range.start && iso <= range.end;
}

export function enumerateDatesInRange(range: { start: string; end: string }): string[] {
  const diff = diffDaysIso(range.end, range.start);
  if (diff < 0) return [];
  const cap = Math.min(diff, 366);
  const out: string[] = [];
  for (let i = 0; i <= cap; i++) out.push(addDaysIso(range.start, i));
  return out;
}

export function formatCentavos(
  centavos: number,
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const isNegative = centavos < 0;
  const absPesos = Math.abs(centavos) / 100;
  if (options?.compact && absPesos >= 10000) {
    const label = absPesos >= 1e6 ? `${(absPesos / 1e6).toFixed(1)}M` : `${(absPesos / 1e3).toFixed(1)}k`;
    return `${isNegative ? '-' : options.showSign && centavos > 0 ? '+' : ''}₱${label}`;
  }
  const formatted = new Intl.NumberFormat('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absPesos);
  if (isNegative) return `-₱${formatted}`;
  if (options?.showSign && centavos > 0) return `+₱${formatted}`;
  return `₱${formatted}`;
}

export function centavosToInputString(centavos: number): string {
  return (Math.round(centavos) / 100).toFixed(2);
}

export function parsePesoToCentavos(raw: string): number | null {
  const cleaned = raw.replace(/[₱,\s]/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const centavos = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos) || centavos <= 0) return null;
  return centavos;
}

export function isFutureExpenseInPeriod(
  fe: FutureExpenseRecord,
  range: { start: string; end: string },
  todayIso: string
): boolean {
  if (fe.status !== 'Pending') return false;
  if (isDateInRange(fe.expectedPaymentDate, range)) return true;
  return range.start <= todayIso && todayIso <= range.end && fe.expectedPaymentDate < todayIso;
}

export function getFutureExpenseBucket(
  fe: FutureExpenseRecord,
  todayIso: string
): 'Paid' | 'Cancelled' | 'Overdue' | 'Due Today' | 'Upcoming' {
  if (fe.status === 'Paid') return 'Paid';
  if (fe.status === 'Cancelled') return 'Cancelled';
  const diff = diffDaysIso(fe.expectedPaymentDate, todayIso);
  if (diff < 0) return 'Overdue';
  if (diff === 0) return 'Due Today';
  return 'Upcoming';
}

export function getFutureExpenseBadgeLabel(fe: FutureExpenseRecord, todayIso: string): string {
  if (fe.status === 'Paid') return 'Paid';
  if (fe.status === 'Cancelled') return 'Cancelled';
  const diff = diffDaysIso(fe.expectedPaymentDate, todayIso);
  if (diff < 0) return 'Overdue';
  if (diff === 0) return 'Due Today';
  if (isDateInRange(fe.expectedPaymentDate, getWeekRange(todayIso))) return 'Due This Week';
  if (isDateInRange(fe.expectedPaymentDate, getMonthRange(todayIso))) return 'Due This Month';
  return 'Scheduled';
}

export function getDeliveryUrgency(
  d: DeliveryRecord,
  todayIso: string
): 'Delivered' | 'Cancelled' | 'Delayed' | 'Arriving Today' | 'Arriving Tomorrow' | 'Arriving Soon' | 'On Schedule' {
  if (d.status === 'Delivered') return 'Delivered';
  if (d.status === 'Cancelled') return 'Cancelled';
  const diff = diffDaysIso(d.expectedDeliveryDate, todayIso);
  if (diff < 0) return 'Delayed';
  if (diff === 0) return 'Arriving Today';
  if (diff === 1) return 'Arriving Tomorrow';
  if (diff <= 3) return 'Arriving Soon';
  return 'On Schedule';
}

export function isDeliveryDelayed(d: DeliveryRecord, todayIso: string): boolean {
  if (d.status === 'Delivered' || d.status === 'Cancelled') return false;
  return diffDaysIso(d.expectedDeliveryDate, todayIso) < 0;
}

export function isDeliveryActive(status: DeliveryStatus): boolean {
  return status !== 'Delivered' && status !== 'Cancelled';
}

export interface FinancialSummary {
  totalIncomeCentavos: number;
  loanProceedsCentavos: number;
  totalExpenseCentavos: number;
  remainingBalanceCentavos: number;
  unpaidFutureExpenseCentavos: number;
  unpaidFutureExpenseCount: number;
  projectedRemainingBalanceCentavos: number;
  projectedTotalExpenseCentavos: number;
  netSavingsCentavos: number;
  savingsRatePercent: number | null;
  transactionCount: number;
  incomeCount: number;
  expenseCount: number;
  dailyExpenseCentavos: number;
  weeklyExpenseCentavos: number;
  monthlyExpenseCentavos: number;
  categoryBreakdown: { category: string; amountCentavos: number; percentage: number; count: number }[];
  dailySeries: { date: string; incomeCentavos: number; expenseCentavos: number }[];
}

export function computeFinancialSummary(
  transactions: TransactionRecord[],
  range: { start: string; end: string },
  todayIso: string,
  futureExpenses: FutureExpenseRecord[] = []
): FinancialSummary {
  const weekRange = getWeekRange(todayIso);
  const monthRange = getMonthRange(todayIso);
  let totalIncomeCentavos = 0;
  let loanProceedsCentavos = 0;
  let totalExpenseCentavos = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  let dailyExpenseCentavos = 0;
  let weeklyExpenseCentavos = 0;
  let monthlyExpenseCentavos = 0;
  const catMap = new Map<string, { amountCentavos: number; count: number }>();
  const dayMap = new Map<string, { incomeCentavos: number; expenseCentavos: number }>();

  for (const tx of transactions) {
    const subtype = tx.txSubtype ?? 'standard';
    if (tx.type === 'expense') {
      if (tx.date === todayIso) dailyExpenseCentavos += tx.amountCentavos;
      if (isDateInRange(tx.date, weekRange)) weeklyExpenseCentavos += tx.amountCentavos;
      if (isDateInRange(tx.date, monthRange)) monthlyExpenseCentavos += tx.amountCentavos;
    }
    if (!isDateInRange(tx.date, range)) continue;
    const dayBucket = dayMap.get(tx.date) ?? { incomeCentavos: 0, expenseCentavos: 0 };
    if (tx.type === 'income') {
      if (subtype === 'loan_proceeds') {
        loanProceedsCentavos += tx.amountCentavos;
      } else {
        totalIncomeCentavos += tx.amountCentavos;
        incomeCount += 1;
        dayBucket.incomeCentavos += tx.amountCentavos;
      }
    } else {
      totalExpenseCentavos += tx.amountCentavos;
      expenseCount += 1;
      dayBucket.expenseCentavos += tx.amountCentavos;
      const catBucket = catMap.get(tx.category) ?? { amountCentavos: 0, count: 0 };
      catBucket.amountCentavos += tx.amountCentavos;
      catBucket.count += 1;
      catMap.set(tx.category, catBucket);
    }
    dayMap.set(tx.date, dayBucket);
  }

  let unpaidFutureExpenseCentavos = 0;
  let unpaidFutureExpenseCount = 0;
  for (const fe of futureExpenses) {
    if (isFutureExpenseInPeriod(fe, range, todayIso)) {
      unpaidFutureExpenseCentavos += fe.expectedAmountCentavos;
      unpaidFutureExpenseCount += 1;
    }
  }

  const remainingBalanceCentavos = totalIncomeCentavos - totalExpenseCentavos;
  const projectedRemainingBalanceCentavos = remainingBalanceCentavos - unpaidFutureExpenseCentavos;
  const projectedTotalExpenseCentavos = totalExpenseCentavos + unpaidFutureExpenseCentavos;
  const netSavingsCentavos = Math.max(0, remainingBalanceCentavos);
  const savingsRatePercent =
    totalIncomeCentavos > 0 ? Math.round((remainingBalanceCentavos / totalIncomeCentavos) * 1000) / 10 : null;

  const categoryBreakdown = Array.from(catMap.entries())
    .map(([category, info]) => ({
      category,
      amountCentavos: info.amountCentavos,
      percentage: totalExpenseCentavos > 0 ? Math.round((info.amountCentavos / totalExpenseCentavos) * 1000) / 10 : 0,
      count: info.count,
    }))
    .sort((a, b) => b.amountCentavos - a.amountCentavos);

  const dates = enumerateDatesInRange(range);
  const dailySeries =
    dates.length <= 62
      ? dates.map((date) => {
          const b = dayMap.get(date);
          return { date, incomeCentavos: b?.incomeCentavos ?? 0, expenseCentavos: b?.expenseCentavos ?? 0 };
        })
      : Array.from(dayMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, b]) => ({ date, incomeCentavos: b.incomeCentavos, expenseCentavos: b.expenseCentavos }));

  return {
    totalIncomeCentavos,
    loanProceedsCentavos,
    totalExpenseCentavos,
    remainingBalanceCentavos,
    unpaidFutureExpenseCentavos,
    unpaidFutureExpenseCount,
    projectedRemainingBalanceCentavos,
    projectedTotalExpenseCentavos,
    netSavingsCentavos,
    savingsRatePercent,
    transactionCount: incomeCount + expenseCount,
    incomeCount,
    expenseCount,
    dailyExpenseCentavos,
    weeklyExpenseCentavos,
    monthlyExpenseCentavos,
    categoryBreakdown,
    dailySeries,
  };
}

export function computeMonthlyReport(
  transactions: TransactionRecord[],
  monthIso: string,
  futureExpenses: FutureExpenseRecord[] = [],
  todayIso = monthIso
) {
  const monthRange = getMonthRange(monthIso);
  const previousMonthRange = getPreviousMonthRange(monthIso);
  const isHistoricalMonth = monthRange.end < todayIso;
  const cur = computeFinancialSummary(transactions, monthRange, todayIso, isHistoricalMonth ? [] : futureExpenses);
  const prev = computeFinancialSummary(transactions, previousMonthRange, previousMonthRange.end, []);
  const expenseChangePercent =
    prev.totalExpenseCentavos > 0
      ? Math.round(((cur.totalExpenseCentavos - prev.totalExpenseCentavos) / prev.totalExpenseCentavos) * 1000) / 10
      : null;
  const incomeChangePercent =
    prev.totalIncomeCentavos > 0
      ? Math.round(((cur.totalIncomeCentavos - prev.totalIncomeCentavos) / prev.totalIncomeCentavos) * 1000) / 10
      : null;

  return {
    monthRange,
    previousMonthRange,
    totalIncomeCentavos: cur.totalIncomeCentavos,
    loanProceedsCentavos: cur.loanProceedsCentavos,
    totalExpenseCentavos: cur.totalExpenseCentavos,
    remainingBalanceCentavos: cur.remainingBalanceCentavos,
    unpaidFutureExpenseCentavos: cur.unpaidFutureExpenseCentavos,
    projectedTotalExpenseCentavos: cur.projectedTotalExpenseCentavos,
    projectedRemainingBalanceCentavos: cur.projectedRemainingBalanceCentavos,
    isHistoricalMonth,
    highestSpendingCategory: cur.categoryBreakdown[0] ?? null,
    categoryBreakdown: cur.categoryBreakdown,
    dailyBreakdown: cur.dailySeries,
    previousMonthIncomeCentavos: prev.totalIncomeCentavos,
    previousMonthExpenseCentavos: prev.totalExpenseCentavos,
    expenseChangePercent,
    incomeChangePercent,
  };
}

export function computeBudgetAlert(budgetCentavos: number | null, spentCentavos: number) {
  if (budgetCentavos === null || budgetCentavos <= 0) return null;
  const remainingCentavos = budgetCentavos - spentCentavos;
  const percentConsumed = Math.round((spentCentavos / budgetCentavos) * 1000) / 10;
  let level: 'healthy' | 'approaching' | 'exceeded' = 'healthy';
  if (spentCentavos > budgetCentavos) level = 'exceeded';
  else if (percentConsumed >= 80) level = 'approaching';
  return { budgetCentavos, spentCentavos, remainingCentavos, percentConsumed, level };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function transactionsToCsv(transactions: TransactionRecord[]): string {
  const header = [
    'ID',
    'Date (DD/MM/YYYY)',
    'Type',
    'Subtype',
    'Description',
    'Category',
    'Payment Method',
    'Amount (PHP)',
    'Notes',
    'Linked Order ID',
  ];
  const rows = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .map((tx) => [
      escapeCsvCell(tx.id),
      escapeCsvCell(formatDateDisplay(tx.date)),
      escapeCsvCell(tx.type === 'income' ? 'Income' : 'Expense'),
      escapeCsvCell(
        tx.txSubtype === 'loan_proceeds'
          ? 'Loan Proceeds'
          : tx.txSubtype === 'repayment_interest'
            ? 'Interest & Fees'
            : 'Standard'
      ),
      escapeCsvCell(tx.description),
      escapeCsvCell(tx.category),
      escapeCsvCell(tx.paymentMethod || 'Not Specified'),
      escapeCsvCell(centavosToInputString(tx.amountCentavos)),
      escapeCsvCell(tx.notes),
      escapeCsvCell(tx.linkedDeliveryId ?? ''),
    ]);
  return [header.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function futureExpensesToCsv(items: FutureExpenseRecord[]): string {
  const header = [
    'ID',
    'Description',
    'Expected Amount (PHP)',
    'Expected Payment Date (DD/MM/YYYY)',
    'Category',
    'Payment Method',
    'Status',
    'Actual Amount (PHP)',
    'Actual Payment Date (DD/MM/YYYY)',
    'Linked Expense ID',
    'Linked Order ID',
    'Notes',
  ];
  const rows = [...items]
    .sort((a, b) => a.expectedPaymentDate.localeCompare(b.expectedPaymentDate))
    .map((fe) => [
      escapeCsvCell(fe.id),
      escapeCsvCell(fe.description),
      escapeCsvCell(centavosToInputString(fe.expectedAmountCentavos)),
      escapeCsvCell(formatDateDisplay(fe.expectedPaymentDate)),
      escapeCsvCell(fe.category),
      escapeCsvCell(fe.paymentMethod || 'Not Specified'),
      escapeCsvCell(fe.status),
      escapeCsvCell(fe.actualAmountCentavos ? centavosToInputString(fe.actualAmountCentavos) : ''),
      escapeCsvCell(fe.actualPaymentDate ? formatDateDisplay(fe.actualPaymentDate) : ''),
      escapeCsvCell(fe.linkedExpenseId ?? ''),
      escapeCsvCell(fe.linkedDeliveryId ?? ''),
      escapeCsvCell(fe.notes),
    ]);
  return [header.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function deliveriesToCsv(items: DeliveryRecord[]): string {
  const header = [
    'ID',
    'Item Name',
    'Platform',
    'Category',
    'Payment Method',
    'Order Payment Status',
    'Order Amount (PHP)',
    'Order Date (DD/MM/YYYY)',
    'Expected Delivery (DD/MM/YYYY)',
    'Actual Delivery (DD/MM/YYYY)',
    'Delivery Status',
    'Tracking Number',
    'Expense Recorded',
    'Linked Expense ID',
    'Notes',
  ];
  const rows = [...items]
    .sort((a, b) => a.expectedDeliveryDate.localeCompare(b.expectedDeliveryDate))
    .map((d) => [
      escapeCsvCell(d.id),
      escapeCsvCell(d.itemName),
      escapeCsvCell(d.platform || 'Shopee'),
      escapeCsvCell(d.category || 'Shopping'),
      escapeCsvCell(d.paymentMethod || 'Not Specified'),
      escapeCsvCell(d.orderPaymentStatus || (d.linkedExpenseId ? 'Paid' : 'Unpaid')),
      escapeCsvCell(centavosToInputString(d.amountCentavos)),
      escapeCsvCell(formatDateDisplay(d.orderDate)),
      escapeCsvCell(formatDateDisplay(d.expectedDeliveryDate)),
      escapeCsvCell(d.actualDeliveryDate ? formatDateDisplay(d.actualDeliveryDate) : ''),
      escapeCsvCell(d.status),
      escapeCsvCell(d.trackingNumber ?? ''),
      escapeCsvCell(d.linkedExpenseId ? 'Recorded as Expense' : 'Not Recorded'),
      escapeCsvCell(d.linkedExpenseId ?? ''),
      escapeCsvCell(d.notes),
    ]);
  return [header.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function parseBackupJson(rawText: string): LegacyLocalBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid KwartaKo / PesoLedger backup file.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is malformed.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error('Unsupported backup version.');
  }
  if (!Array.isArray(obj.transactions) || !Array.isArray(obj.deliveries)) {
    throw new Error('Backup is missing transactions or deliveries lists.');
  }

  const txIds = new Set<string>();
  const transactions: LegacyLocalBundle['transactions'] = [];
  for (const item of obj.transactions) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (
      typeof t.id !== 'string' ||
      !t.id ||
      txIds.has(t.id) ||
      (t.type !== 'income' && t.type !== 'expense') ||
      typeof t.description !== 'string' ||
      typeof t.amountCentavos !== 'number' ||
      !Number.isSafeInteger(t.amountCentavos) ||
      t.amountCentavos <= 0 ||
      typeof t.date !== 'string' ||
      !isValidIsoDate(t.date) ||
      typeof t.category !== 'string'
    ) {
      continue;
    }
    txIds.add(t.id);
    transactions.push({
      id: t.id,
      type: t.type,
      description: t.description.trim() || 'Untitled',
      amountCentavos: t.amountCentavos,
      date: t.date,
      category: t.category.trim() || 'Other',
      notes: typeof t.notes === 'string' ? t.notes : '',
      linkedDeliveryId: typeof t.linkedDeliveryId === 'string' && t.linkedDeliveryId ? t.linkedDeliveryId : undefined,
      linkedFutureExpenseId:
        typeof t.linkedFutureExpenseId === 'string' && t.linkedFutureExpenseId ? t.linkedFutureExpenseId : undefined,
      createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : new Date().toISOString(),
    });
  }

  const feIds = new Set<string>();
  const futureExpenses: LegacyLocalBundle['futureExpenses'] = [];
  if (Array.isArray(obj.futureExpenses)) {
    for (const item of obj.futureExpenses) {
      if (!item || typeof item !== 'object') continue;
      const f = item as Record<string, unknown>;
      const status = f.status === 'Pending' || f.status === 'Paid' || f.status === 'Cancelled' ? f.status : null;
      if (
        typeof f.id !== 'string' ||
        !f.id ||
        feIds.has(f.id) ||
        typeof f.description !== 'string' ||
        typeof f.expectedAmountCentavos !== 'number' ||
        !Number.isSafeInteger(f.expectedAmountCentavos) ||
        f.expectedAmountCentavos <= 0 ||
        typeof f.expectedPaymentDate !== 'string' ||
        !isValidIsoDate(f.expectedPaymentDate) ||
        typeof f.category !== 'string' ||
        !status
      ) {
        continue;
      }
      feIds.add(f.id);
      const linkedExpenseId =
        typeof f.linkedExpenseId === 'string' && txIds.has(f.linkedExpenseId) ? f.linkedExpenseId : undefined;
      futureExpenses.push({
        id: f.id,
        description: f.description.trim() || 'Upcoming Expense',
        expectedAmountCentavos: f.expectedAmountCentavos,
        expectedPaymentDate: f.expectedPaymentDate,
        category: f.category.trim() || 'Other',
        notes: typeof f.notes === 'string' ? f.notes : '',
        status,
        actualAmountCentavos:
          typeof f.actualAmountCentavos === 'number' &&
          Number.isSafeInteger(f.actualAmountCentavos) &&
          f.actualAmountCentavos > 0
            ? f.actualAmountCentavos
            : undefined,
        actualPaymentDate:
          typeof f.actualPaymentDate === 'string' && isValidIsoDate(f.actualPaymentDate)
            ? f.actualPaymentDate
            : undefined,
        linkedExpenseId,
        linkedDeliveryId:
          typeof f.linkedDeliveryId === 'string' && f.linkedDeliveryId ? f.linkedDeliveryId : undefined,
        createdAt: typeof f.createdAt === 'string' ? f.createdAt : new Date().toISOString(),
        updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
      });
    }
  }

  const delIds = new Set<string>();
  const deliveries: LegacyLocalBundle['deliveries'] = [];
  for (const item of obj.deliveries) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    if (
      typeof d.id !== 'string' ||
      !d.id ||
      delIds.has(d.id) ||
      typeof d.itemName !== 'string' ||
      typeof d.amountCentavos !== 'number' ||
      !Number.isSafeInteger(d.amountCentavos) ||
      d.amountCentavos <= 0 ||
      typeof d.orderDate !== 'string' ||
      !isValidIsoDate(d.orderDate) ||
      typeof d.expectedDeliveryDate !== 'string' ||
      !isValidIsoDate(d.expectedDeliveryDate) ||
      !DELIVERY_STATUSES.includes(d.status as DeliveryStatus)
    ) {
      continue;
    }
    delIds.add(d.id);
    const linkedExpenseId =
      typeof d.linkedExpenseId === 'string' && txIds.has(d.linkedExpenseId) ? d.linkedExpenseId : undefined;
    const linkedFutureExpenseId =
      typeof d.linkedFutureExpenseId === 'string' && feIds.has(d.linkedFutureExpenseId)
        ? d.linkedFutureExpenseId
        : undefined;
    const mode =
      d.expenseLinkMode === 'future' && linkedFutureExpenseId
        ? 'future'
        : (d.expenseLinkMode === 'actual' && linkedExpenseId) || linkedExpenseId
          ? 'actual'
          : 'none';
    deliveries.push({
      id: d.id,
      itemName: d.itemName.trim() || 'Online Order',
      amountCentavos: d.amountCentavos,
      orderDate: d.orderDate,
      expectedDeliveryDate: d.expectedDeliveryDate,
      actualDeliveryDate:
        typeof d.actualDeliveryDate === 'string' && isValidIsoDate(d.actualDeliveryDate)
          ? d.actualDeliveryDate
          : undefined,
      status: d.status as DeliveryStatus,
      platform: typeof d.platform === 'string' && d.platform.trim() ? d.platform.trim() : 'Shopee',
      category: typeof d.category === 'string' && d.category.trim() ? d.category.trim() : 'Shopping',
      paymentMethod: typeof d.paymentMethod === 'string' && d.paymentMethod.trim() ? d.paymentMethod.trim() : undefined,
      accountId: typeof d.accountId === 'string' && d.accountId ? d.accountId : undefined,
      liabilityId: typeof d.liabilityId === 'string' && d.liabilityId ? d.liabilityId : undefined,
      orderPaymentStatus:
        d.orderPaymentStatus === 'Paid' || d.orderPaymentStatus === 'Partially Paid' || d.orderPaymentStatus === 'Unpaid'
          ? d.orderPaymentStatus
          : linkedExpenseId
            ? 'Paid'
            : 'Unpaid',
      trackingNumber: typeof d.trackingNumber === 'string' ? d.trackingNumber : undefined,
      notes: typeof d.notes === 'string' ? d.notes : '',
      linkToExpense: !!linkedExpenseId,
      expenseLinkMode: mode,
      linkedExpenseId,
      linkedFutureExpenseId,
      provider: typeof d.provider === 'string' ? d.provider : 'manual',
      createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString(),
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
    });
  }

  const catKeys = new Set<string>();
  const categories: LegacyLocalBundle['categories'] = [];
  if (Array.isArray(obj.categories)) {
    for (const item of obj.categories) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      if (typeof c.id !== 'string' || typeof c.name !== 'string' || (c.type !== 'expense' && c.type !== 'income')) {
        continue;
      }
      const key = `${c.type}:${c.name.trim().toLowerCase()}`;
      if (!catKeys.has(key)) {
        catKeys.add(key);
        categories.push({
          id: c.id,
          name: c.name.trim(),
          type: c.type,
          isDefault: !!c.isDefault,
        });
      }
    }
  }

  const rawPrefs = obj.preferences && typeof obj.preferences === 'object' ? (obj.preferences as Record<string, unknown>) : {};
  const theme: ThemeMode = rawPrefs.theme === 'dark' ? 'dark' : rawPrefs.theme === 'black' ? 'black' : 'light';
  const monthlyBudgetCentavos =
    typeof rawPrefs.monthlyBudgetCentavos === 'number' &&
    Number.isSafeInteger(rawPrefs.monthlyBudgetCentavos) &&
    rawPrefs.monthlyBudgetCentavos > 0
      ? rawPrefs.monthlyBudgetCentavos
      : null;

  return {
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    sourceName: 'json',
    transactions,
    deliveries,
    futureExpenses,
    categories,
    preferences: { theme, monthlyBudgetCentavos },
  };
}

// Exact BigInt rational arithmetic evaluator for FloatingCalculator
interface Rational {
  num: bigint;
  den: bigint;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x === 0n ? 1n : x;
}

function makeRational(num: bigint, den: bigint): Rational {
  if (den === 0n) throw new Error('Cannot divide by zero');
  if (num === 0n) return { num: 0n, den: 1n };
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcdBigInt(n, d);
  return { num: n / g, den: d / g };
}

function parseDecimalToRational(raw: string): Rational {
  const trimmed = raw.trim();
  if (!/^-?\d*(\.\d+)?$|^-?\d+\.?$/.test(trimmed) || trimmed === '' || trimmed === '-' || trimmed === '.') {
    throw new Error('Invalid number');
  }
  const neg = trimmed.startsWith('-');
  const [intPart = '0', fracPart = ''] = (neg ? trimmed.slice(1) : trimmed).split('.');
  const digits = (intPart || '0') + fracPart;
  return makeRational(BigInt(digits) * (neg ? -1n : 1n), 10n ** BigInt(fracPart.length));
}

function formatRational(r: Rational, decimals = 8): string {
  const norm = makeRational(r.num, r.den);
  if (norm.num === 0n) return '0';
  const neg = norm.num < 0n;
  const absNum = neg ? -norm.num : norm.num;
  const scale = 10n ** BigInt(decimals);
  const rounded = (absNum * scale * 2n + norm.den) / (2n * norm.den);
  const whole = rounded / scale;
  const frac = rounded % scale;
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  const sign = neg && (whole > 0n || frac > 0n) ? '-' : '';
  return fracStr ? `${sign}${whole}.${fracStr}` : `${sign}${whole}`;
}

export function evaluateCalculatorExpression(expr: string): { ok: true; value: string } | { ok: false; error: string } {
  try {
    const cleaned = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '').trim();
    if (!cleaned) return { ok: true, value: '0' };
    type Tok = { kind: 'num'; value: string } | { kind: 'op'; value: '+' | '-' | '*' | '/' } | { kind: 'pct' };
    const tokens: Tok[] = [];
    let i = 0;
    while (i < cleaned.length) {
      const ch = cleaned[i];
      if (ch === ' ') {
        i += 1;
        continue;
      }
      const prev = tokens[tokens.length - 1];
      const unaryMinus = ch === '-' && (!prev || prev.kind === 'op');
      if ((ch >= '0' && ch <= '9') || ch === '.' || unaryMinus) {
        let numStr = ch;
        i += 1;
        while (i < cleaned.length && ((cleaned[i] >= '0' && cleaned[i] <= '9') || cleaned[i] === '.')) {
          numStr += cleaned[i];
          i += 1;
        }
        tokens.push({ kind: 'num', value: numStr });
      } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
        tokens.push({ kind: 'op', value: ch });
        i += 1;
      } else if (ch === '%') {
        tokens.push({ kind: 'pct' });
        i += 1;
      } else {
        throw new Error('Invalid expression');
      }
    }
    if (tokens.length === 0) return { ok: true, value: '0' };
    const flat: (Rational | '+' | '-' | '*' | '/')[] = [];
    for (const tok of tokens) {
      if (tok.kind === 'num') {
        flat.push(parseDecimalToRational(tok.value));
      } else if (tok.kind === 'pct') {
        const last = flat[flat.length - 1];
        if (!last || typeof last === 'string') throw new Error('Invalid expression');
        flat[flat.length - 1] = makeRational(last.num, last.den * 100n);
      } else {
        const last = flat[flat.length - 1];
        if (!last || typeof last === 'string') throw new Error('Invalid expression');
        flat.push(tok.value);
      }
    }
    if (typeof flat[flat.length - 1] === 'string') throw new Error('Incomplete expression');
    const multPass: (Rational | '+' | '-')[] = [];
    let idx = 0;
    while (idx < flat.length) {
      const item = flat[idx];
      if (item === '*' || item === '/') {
        const left = multPass.pop();
        const right = flat[idx + 1];
        if (!left || typeof left === 'string' || !right || typeof right === 'string') {
          throw new Error('Invalid expression');
        }
        multPass.push(
          item === '*'
            ? makeRational(left.num * right.num, left.den * right.den)
            : right.num === 0n
              ? (() => {
                  throw new Error('Cannot divide by zero');
                })()
              : makeRational(left.num * right.den, left.den * right.num)
        );
        idx += 2;
      } else {
        multPass.push(item as Rational | '+' | '-');
        idx += 1;
      }
    }
    let acc = multPass[0];
    if (!acc || typeof acc === 'string') throw new Error('Invalid expression');
    for (let k = 1; k < multPass.length; k += 2) {
      const op = multPass[k];
      const rhs = multPass[k + 1];
      if ((op !== '+' && op !== '-') || !rhs || typeof rhs === 'string') throw new Error('Invalid expression');
      acc =
        op === '+'
          ? makeRational(acc.num * rhs.den + rhs.num * acc.den, acc.den * rhs.den)
          : makeRational(acc.num * rhs.den - rhs.num * acc.den, acc.den * rhs.den);
    }
    return { ok: true, value: formatRational(acc) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid expression' };
  }
}

function asObjectArray<T>(val: unknown): T[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is T => Boolean(item) && typeof item === 'object');
}

export function normalizeLedgerSnapshot(
  raw: unknown,
  fallbackUser?: UserProfile | null
): LedgerSnapshot {
  const now = new Date().toISOString();
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawUser = obj.user && typeof obj.user === 'object' ? (obj.user as Record<string, unknown>) : null;
  const user: UserProfile =
    rawUser && typeof rawUser.id === 'string' && rawUser.id
      ? {
          id: rawUser.id,
          username: typeof rawUser.username === 'string' ? rawUser.username : 'KwartaKo User',
          usernameNormalized:
            typeof rawUser.usernameNormalized === 'string' ? rawUser.usernameNormalized : 'kwartako user',
          trackerOwnerName:
            typeof rawUser.trackerOwnerName === 'string' && rawUser.trackerOwnerName
              ? rawUser.trackerOwnerName
              : 'KwartaKo User',
          createdAt: typeof rawUser.createdAt === 'string' ? rawUser.createdAt : now,
          updatedAt: typeof rawUser.updatedAt === 'string' ? rawUser.updatedAt : now,
        }
      : fallbackUser || {
          id: 'usr_local_default',
          username: 'KwartaKo User',
          usernameNormalized: 'kwartako user',
          trackerOwnerName: 'KwartaKo User',
          createdAt: now,
          updatedAt: now,
        };

  const categories = asObjectArray<CategoryRecord>(obj.categories);
  const hasAccountsArray = Array.isArray(obj.accounts);
  const hasLiabilitiesArray = Array.isArray(obj.liabilities);
  const platforms = asObjectArray<ShoppingPlatformRecord>(obj.platforms);
  const rawPrefs =
    obj.preferences && typeof obj.preferences === 'object'
      ? (obj.preferences as Record<string, unknown>)
      : {};
  const theme: ThemeMode =
    rawPrefs.theme === 'dark' ? 'dark' : rawPrefs.theme === 'black' ? 'black' : 'light';
  const monthlyBudgetCentavos =
    typeof rawPrefs.monthlyBudgetCentavos === 'number' &&
    Number.isSafeInteger(rawPrefs.monthlyBudgetCentavos) &&
    rawPrefs.monthlyBudgetCentavos > 0
      ? rawPrefs.monthlyBudgetCentavos
      : null;

  return {
    user,
    transactions: asObjectArray<TransactionRecord>(obj.transactions),
    futureExpenses: asObjectArray<FutureExpenseRecord>(obj.futureExpenses),
    deliveries: asObjectArray<DeliveryRecord>(obj.deliveries),
    categories: categories.length > 0 ? categories : buildDefaultCategories(),
    accounts: hasAccountsArray ? asObjectArray<FinancialAccountRecord>(obj.accounts) : buildDefaultAccounts(now),
    liabilities: hasLiabilitiesArray
      ? asObjectArray<LiabilityAccountRecord>(obj.liabilities)
      : buildDefaultLiabilities(now),
    transfers: asObjectArray(obj.transfers),
    adjustments: asObjectArray(obj.adjustments),
    repayments: asObjectArray(obj.repayments),
    platforms: platforms.length > 0 ? platforms : buildDefaultPlatforms(now),
    preferences: {
      theme,
      monthlyBudgetCentavos,
      hideAmounts: typeof rawPrefs.hideAmounts === 'boolean' ? rawPrefs.hideAmounts : false,
      sidebarCollapsed: typeof rawPrefs.sidebarCollapsed === 'boolean' ? rawPrefs.sidebarCollapsed : false,
      dashboardWidgets: Array.isArray(rawPrefs.dashboardWidgets)
        ? (rawPrefs.dashboardWidgets.filter((w): w is string => typeof w === 'string').slice(0, 15) as LedgerSnapshot['preferences']['dashboardWidgets'])
        : undefined,
      notificationsEnabled: typeof rawPrefs.notificationsEnabled === 'boolean' ? rawPrefs.notificationsEnabled : false,
      version: typeof rawPrefs.version === 'number' && Number.isFinite(rawPrefs.version) ? rawPrefs.version : 1,
      updatedAt: typeof rawPrefs.updatedAt === 'string' ? rawPrefs.updatedAt : now,
    },
    serverSeq: typeof obj.serverSeq === 'number' && Number.isFinite(obj.serverSeq) ? obj.serverSeq : 0,
  };
}

